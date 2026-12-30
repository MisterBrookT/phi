#!/usr/bin/env python3
"""Does anything use the Mac gateway now? mackit asks this before it turns the gateway off (brook 2026-12-28).

Usage: in_use.py [--private FILE] [--second SSH_HOST CONFIG] [--not-while PATTERN]
Exit 0: nobody. 1: in use. 2: cannot tell, which also means "do not turn it off". One line says why. The looks:
- --not-while: a program whose command line matches runs. For jobs that must not be cut off halfway.
- a connection is open to the gateway in both of two looks. One look also meets mackit's health check, or a connection the hub
  keeps for a few seconds.
- a request in the last QUIET_MIN minutes: a job is often idle between two requests. The usage queue is drained first,
  because its records are up to 20 s late.
- --second: a client is connected to another machine's gateway that sends requests on to this one. The Mac does not see it
  until that gateway sends its request. CONFIG is that gateway's config file there; its port is read from it.
- --private: both of these from a file, {"second": [SSH_HOST, CONFIG], "not_while": PATTERN}, each may be left out. The service list
  is public and names no machine of brook's. A file that is named and cannot be read is "cannot tell", never "nobody".
"""
import argparse, datetime as dt, functools, json, re, subprocess, sys, time
from pathlib import Path

sys.dont_write_bytecode = True  # a release folder stays as it was made
sys.path.insert(0, str(Path(__file__).parent))
import usage

PORT, QUIET_MIN, APART = 8318, 15, 5
# "ok" ends a complete answer: a failure in the middle is not "0 clients".
SECOND = r"""set -e; P=$(sed -n '/^server:/,/^[a-z]/{s/^ *port: *\([0-9][0-9]*\).*/\1/p;}' "$1" | head -1); test -n "$P"
C=$(ss -Htn state established "sport = :$P"); printf '%s' "$C" | grep -c . || true; echo ok"""


class Unknown(Exception):
    pass


def run(cmd, timeout=10):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        raise Unknown(f"{cmd[0]} did not answer")


def job_runs(pattern, run=run):
    r = run(["ps", "-axo", "command="])
    lines = r.stdout.splitlines()
    if r.returncode or not lines:
        raise Unknown("the running programs could not be listed")
    try:  # this program, and the shell that started it, have the pattern on their own command line
        return any(re.search(pattern, line) for line in lines if "in_use" not in line)
    except re.error:
        raise Unknown("--not-while is not a pattern")


def connected(run=run):
    """Is a client connected? The gateway's own listening line must be there, else lsof saw nothing."""
    lines = run(["lsof", "-nP", f"-iTCP:{PORT}"]).stdout.splitlines()
    if not any(f":{PORT} (LISTEN)" in line for line in lines):
        raise Unknown("the gateway's connections could not be read")
    return any(re.search(rf":{PORT}->\S+ \(ESTABLISHED\)", line) for line in lines)


def last_request(dest=usage.HOME / ".cliproxy/usage", key=None, call=usage.call, sleep=time.sleep):
    """When the newest request ended (epoch seconds), or None when there is no record at all."""
    try:
        key = key or (usage.HOME / ".cliproxy/mgmt-key").read_text().strip()
        if call("usage-statistics-enabled", key).get("usage-statistics-enabled") is not True:
            raise Unknown("the gateway keeps no record of its requests")
        usage.collect(dest, key, call)
        sleep(1)  # usage.py's own collect may have taken records a moment ago and still be writing them
        ends = [end(json.loads(line)) for f in sorted(dest.glob("*.jsonl"))[-2:] for line in f.read_text().splitlines()]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        raise Unknown("the last requests could not be read")
    return max(ends, default=None)


def end(record):
    # nanoseconds and "Z" are more than Python 3.9 reads
    text = re.sub(r"\.\d+", "", record["timestamp"]).replace("Z", "+00:00")
    return dt.datetime.fromisoformat(text).timestamp() + (record.get("latency_ms") or 0) / 1000


def second_clients(host, config, run=run):
    # ssh gives the far shell one line: $1 goes in as an assignment, with ~ left for that shell
    r = run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "--", host, f"set -- {config}; {SECOND}"], 15)
    said = r.stdout.split()
    if r.returncode or len(said) != 2 or said[1] != "ok" or not said[0].isdigit():
        raise Unknown("the second gateway's machine did not answer")
    return int(said[0])


def private(file):
    """(second, not_while) from the private file"""
    try:
        d = json.loads(Path(file).expanduser().read_text())
        second, pattern = d.get("second"), d.get("not_while")
    except (OSError, ValueError, AttributeError):
        raise Unknown("the private file could not be read")
    pair = isinstance(second, list) and len(second) == 2 and all(isinstance(x, str) and x for x in second)
    if set(d) - {"second", "not_while"} or not (second is None or pair) or not (pattern is None or isinstance(pattern, str) and pattern):
        raise Unknown("the private file is not as expected")
    return second, pattern


def look(job=None, connected=connected, last=last_request, second=None, sleep=time.sleep, now=time.time):
    """(exit code, why)"""
    try:
        if job and job():
            return 1, "a job that uses it is running"
        if connected():
            sleep(APART)
            if connected():
                return 1, "a program is connected to it"
        at = last()  # after the connections: a request that just ended has its record by now
        if at is not None and now() - at < QUIET_MIN * 60:
            return 1, f"last request {max(0, int((now() - at) // 60))} min ago; it counts as unused after {QUIET_MIN} min"
        if second and second():
            return 1, "a program is connected to the second gateway"
    except Unknown as e:
        return 2, f"cannot tell whether it is in use: {e}"
    return 0, "not in use"


def main(argv=None, look=look):
    ap = argparse.ArgumentParser()
    ap.add_argument("--private", metavar="FILE")
    ap.add_argument("--second", nargs=2, metavar=("SSH_HOST", "CONFIG"))
    ap.add_argument("--not-while", metavar="PATTERN")
    a = ap.parse_args(argv)
    try:
        second, pattern = private(a.private) if a.private else (None, None)
    except Unknown as e:
        return 2, f"cannot tell whether it is in use: {e}"
    second, pattern = a.second or second, a.not_while or pattern
    return look(job=pattern and functools.partial(job_runs, pattern), second=second and functools.partial(second_clients, *second))


if __name__ == "__main__":
    code, why = main()
    print(why)
    sys.exit(code)
