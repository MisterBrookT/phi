#!/usr/bin/env python3
"""Hold the Mac awake while the Mac gateway has requests in flight (brook 12-19).

Every few seconds: any ESTABLISHED TCP connection to the gateway port (local listener side) means a request is
running -> hold `caffeinate -i -w <gateway pid>`; none -> release. Same hold phi's autoAwake uses (mac-controls.ts).
Usage: awake.py PORT
"""
import subprocess, sys, time


def busy(lsof_text, port):
    """True when lsof -nP -iTCP:PORT -sTCP:ESTABLISHED shows a connection whose local side is PORT."""
    for line in lsof_text.splitlines()[1:]:
        name = line.split()[8] if len(line.split()) > 8 else ""
        local = name.split("->")[0]
        if local.endswith(f":{port}"):
            return True
    return False


def listener_pid(port):
    out = subprocess.run(["lsof", "-nP", "-t", f"-iTCP:{port}", "-sTCP:LISTEN"], capture_output=True, text=True).stdout
    return int(out.split()[0]) if out.split() else None


def step(port, held, lsof=None, start=None):
    """One poll: returns the new hold (a Popen-like or None)."""
    text = lsof() if lsof else subprocess.run(["lsof", "-nP", f"-iTCP:{port}", "-sTCP:ESTABLISHED"],
                                              capture_output=True, text=True).stdout
    want = busy(text, port)
    if held is not None and held.poll() is not None:
        held = None
    if want and held is None:
        pid = listener_pid(port) if start is None else 0
        if start:
            return start()
        if pid:
            return subprocess.Popen(["caffeinate", "-i", "-w", str(pid)])
    if not want and held is not None:
        held.terminate(); held.wait()
        return None
    return held


if __name__ == "__main__":
    port, held = int(sys.argv[1]), None
    while True:
        held = step(port, held)
        time.sleep(3)
