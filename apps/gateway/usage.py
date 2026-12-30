#!/usr/bin/env python3
"""Real token use of the Mac model gateway, kept on disk (brook 12-21: "the real token use of everything that goes
through the model gateway, so he can decide how to spend quota").

CLIProxyAPI (8.1) has no usage store of its own: with observability.usage.usage-statistics-enabled it puts one record
per upstream request on an in-memory queue, GET /v0/management/usage-queue hands the records out ONCE and drops them,
and an unread record is dropped after 60 s. So this runs from mackit every 20 s, drains the queue and appends one line
per request to ~/.cliproxy/usage/<day>.jsonl (0600). It also switches the setting back on when it finds it off (the
gateway then writes it into its own config.yaml, so it survives a restart). mackit down for over a minute = a gap.

Kept per request: time, model, provider, login (email), endpoint, status, tokens (input, output, reasoning, cache read,
cache write), latency, client user agent, and the login's quota use as the provider reported it on that reply (Claude:
5 h and 7 d). Never kept: the client key, token hashes, other headers, any request or reply text.

Usage: usage.py            one collect pass (mackit)
       usage.py report [--since 2026-12-21] [--by model|login|day|agent]   totals from the files
"""
import argparse, collections, json, os, sys, time, urllib.request
from pathlib import Path

HOME = Path.home()
BASE = "http://127.0.0.1:8318/v0/management"
KEEP = ("timestamp", "model", "provider", "source", "endpoint", "failed", "stream", "latency_ms", "ttft_ms",
        "request_id", "session_id", "user_agent", "reasoning_effort", "service_tier")
TOKENS = ("input_tokens", "output_tokens", "reasoning_tokens", "cache_read_tokens", "cache_creation_tokens")
QUOTA = {"Anthropic-Ratelimit-Unified-5h-Utilization": "quota_5h", "Anthropic-Ratelimit-Unified-7d-Utilization": "quota_7d",
         "Anthropic-Ratelimit-Unified-Overage-Status": "overage"}


def slim(rec):
    """One gateway usage record -> the line we keep (no key, no token hash, no headers but the quota ones)."""
    if isinstance(rec, str):
        rec = json.loads(rec)
    out = {k: rec[k] for k in KEEP if rec.get(k) not in (None, "")}
    t = rec.get("tokens") or {}
    out.update({k: int(t.get(k) or 0) for k in TOKENS})
    out["status"] = (rec.get("fail") or {}).get("status_code")
    h = {k.lower(): v for k, v in (rec.get("response_headers") or {}).items()}
    for name, key in QUOTA.items():
        v = h.get(name.lower())
        if v:
            out[key] = v[0] if isinstance(v, list) else v
    return out


def call(path, key, body=None, opener=urllib.request.urlopen):
    req = urllib.request.Request(f"{BASE}/{path}", method="PUT" if body is not None else "GET",
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    with opener(req, timeout=10) as r:
        return json.loads(r.read() or b"null")


def collect(dest=HOME / ".cliproxy/usage", key=None, call=call):
    """One pass: make sure the setting is on, drain the queue, append. Returns the number of records kept."""
    key = key or (HOME / ".cliproxy/mgmt-key").read_text().strip()
    if call("usage-statistics-enabled", key).get("usage-statistics-enabled") is not True:
        call("usage-statistics-enabled", key, {"value": True})
        print(time.strftime("%F %T"), "usage statistics were off: switched on")
    n = 0
    while True:
        recs = call("usage-queue?count=500", key) or []
        if not recs:
            return n
        append(dest, [slim(r) for r in recs])  # written before the next drain: a crash loses at most this batch
        n += len(recs)
        if len(recs) < 500:
            return n


def append(dest, lines):
    dest.mkdir(parents=True, exist_ok=True)
    os.chmod(dest, 0o700)
    by_day = collections.defaultdict(list)
    for x in lines:
        by_day[str(x.get("timestamp") or time.strftime("%F"))[:10]].append(x)
    for day, rows in by_day.items():
        fd = os.open(dest / f"{day}.jsonl", os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
        with os.fdopen(fd, "a") as f:
            f.write("".join(json.dumps(r, separators=(",", ":")) + "\n" for r in rows))


def agent(ua):
    return (ua or "?").split("/")[0].split(" ")[0][:24]


def report(dest=HOME / ".cliproxy/usage", since="", by="model"):
    """Totals per (by) from the files: calls, failed, input, output, cache read, cache write. Returns table lines."""
    key = {"model": lambda r: r.get("model", "?"), "login": lambda r: r.get("source", "?"),
           "day": lambda r: str(r.get("timestamp", "?"))[:10], "agent": lambda r: agent(r.get("user_agent"))}[by]
    tot, last = collections.defaultdict(lambda: collections.Counter()), {}
    for f in sorted(dest.glob("*.jsonl")):
        if f.stem < since[:10]:
            continue
        for line in f.read_text().splitlines():
            r = json.loads(line)
            if str(r.get("timestamp", "")) < since:
                continue
            c = tot[key(r)]
            c["calls"] += 1
            c["failed"] += bool(r.get("failed"))
            for k in TOKENS:
                c[k] += r.get(k, 0)
            if r.get("quota_7d"):
                last[r.get("source", "?")] = (r["timestamp"][:16], r.get("quota_5h", "?"), r["quota_7d"])
    cols = ("calls", "failed", "input_tokens", "output_tokens", "cache_read_tokens", "cache_creation_tokens")
    out = [f"| {by} | calls | failed | input | output | cache read | cache write |", "|---|--:|--:|--:|--:|--:|--:|"]
    for name, c in sorted(tot.items(), key=lambda kv: -kv[1]["output_tokens"]):
        out.append(f"| {name} | " + " | ".join(f"{c[k]:,}" for k in cols) + " |")
    if last:
        out += ["", "| login | last seen | 5 h quota used | 7 d quota used |", "|---|---|--:|--:|"]
        out += [f"| {s} | {t} | {float(a):.0%} | {float(b):.0%} |" for s, (t, a, b) in sorted(last.items())]
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", nargs="?", default="collect", choices=["collect", "report"])
    ap.add_argument("--since", default="")
    ap.add_argument("--by", default="model", choices=["model", "login", "day", "agent"])
    a = ap.parse_args()
    if a.cmd == "report":
        print("\n".join(report(since=a.since, by=a.by)))
    else:
        try:
            collect()
        except OSError as e:  # gateway down or restarting: nothing to drain
            print(time.strftime("%F %T"), f"gateway not reachable: {e}")
    sys.exit(0)
