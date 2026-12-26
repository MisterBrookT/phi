#!/usr/bin/env python3
"""install.py <new app> <installed app> <old app>: put a built, signed Phi.app in place. build.sh --install runs it.

1. The new app is copied beside the installed one and checked there.
2. An open Phi stays open: the swap waits until it quits. kqueue tells the moment, and renamex_np(RENAME_SWAP) exchanges the
   two folders in one step, so a reopen at any time finds a whole app (12-27: Phi was open again 2.8 s after a quit).
3. Every loaded LaunchAgent that runs the app is booted out and bootstrapped. launchd keeps the code requirement of the app it
   first started; after a swap it kills the new one ("Launch Constraint Violation"), and a kickstart does not help.
`install.py --agents <installed app>` does step 3 alone."""
import ctypes, glob, os, plistlib, re, select, shutil, subprocess, sys, time

EXE = "Contents/MacOS/phi-mac"
HERE = os.path.dirname(os.path.abspath(__file__))
AGENTS = os.environ.get("PHI_LAUNCH_AGENTS") or os.path.expanduser("~/Library/LaunchAgents")
SETTLE = float(os.environ.get("PHI_AGENT_SETTLE_S", "4"))

def log(*a): print(time.strftime("%H:%M:%S"), *a, flush=True)
def sh(*a): return subprocess.run(a, capture_output=True, text=True)

def windows(app):
    rows = (l.split(None, 1) for l in sh("ps", "-axo", "pid=,command=").stdout.splitlines())
    return [int(r[0]) for r in rows if len(r) == 2 and r[1].startswith(f"{app}/{EXE}") and " --run" not in r[1]]

def wait_quit(pid):
    kq = select.kqueue()
    try: kq.control([select.kevent(pid, select.KQ_FILTER_PROC, select.KQ_EV_ADD | select.KQ_EV_ONESHOT, select.KQ_NOTE_EXIT)], 0)
    except ProcessLookupError: return
    kq.control(None, 1)

def swap(a, b):
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.renamex_np(a.encode(), b.encode(), 2): raise OSError(ctypes.get_errno(), f"cannot swap {a} and {b}")

def good(app):
    ident, leaf = (re.search(rf"^{k}=(\S+)", open(f"{HERE}/build.sh").read(), re.M)[1] for k in ("IDENT", "LEAF"))
    s, r = sh("sh", f"{HERE}/check-sign.sh", app, ident, leaf), sh(f"{app}/{EXE}", "--run", "/bin/echo", "ok")
    if s.returncode == 0 and r.stdout.strip() == "ok": return True
    log("check failed:", app, s.stderr.strip(), r.stderr.strip()); return False

def agents(app):
    """(label, plist) of the loaded LaunchAgents that run the app; one that is not loaded stays off."""
    for p in sorted(glob.glob(f"{AGENTS}/*.plist")):
        try:
            with open(p, "rb") as f: d = plistlib.load(f)
        except Exception: continue
        run = d.get("Program") or (d.get("ProgramArguments") or [""])[0]
        if run.startswith(f"{app}/") and sh("launchctl", "print", f"gui/{os.getuid()}/{d['Label']}").returncode == 0: yield d["Label"], p

def runs(target):
    """'' if the agent runs, or ran and ended well; else launchd's own words. "spawn scheduled" is not running."""
    def state():
        out = sh("launchctl", "print", target).stdout
        return {k: m[1] for k in ("state", "pid", "last exit code", "last terminating signal") if (m := re.search(rf"^\t{k} = (.*)$", out, re.M))}
    a = state(); time.sleep(SETTLE); b = state()
    if b.get("pid") and a.get("pid") == b["pid"]: return ""
    if not b.get("pid") and b.get("last exit code") == "0" and "last terminating signal" not in b and b.get("state") == "not running": return ""
    return ", ".join(f"{k} {v}" for k, v in b.items()) or "not loaded"

def restart_agents(app):
    bad = 0
    for label, plist in list(agents(app)):
        domain = f"gui/{os.getuid()}"; target = f"{domain}/{label}"
        sh("launchctl", "bootout", target)
        for _ in range(40):  # bootout ends after the program does; until then bootstrap is refused
            r = sh("launchctl", "bootstrap", domain, plist)
            if r.returncode == 0: break
            time.sleep(0.5)
        sh("launchctl", "kickstart", target)
        why = r.stderr.strip() if r.returncode else runs(target)
        log(label, f"DOES NOT RUN: {why}" if why else "restarted, runs"); bad += bool(why)
    return bad

def main(new, app, old):
    stage = os.path.join(os.path.dirname(app), "." + os.path.basename(app)[:-4] + "-new.app")
    shutil.rmtree(stage, ignore_errors=True)
    if sh("cp", "-Rc", new, stage).returncode or not good(stage):
        shutil.rmtree(stage, ignore_errors=True); log("nothing changed"); return 1
    was = windows(app)
    if was: log("checked; it goes in when Phi quits (Cmd+Q)")
    while w := windows(app): wait_quit(w[0])
    if os.path.exists(app): swap(stage, app)
    else: os.rename(stage, app)
    log("swapped")
    if not good(app) and os.path.exists(stage): swap(stage, app); log("old app back"); return 1
    if was and not windows(app): sh("open", app)
    if os.path.exists(stage):
        shutil.rmtree(old, ignore_errors=True); shutil.move(stage, old); log("the old app is", old)
    return 1 if restart_agents(app) else 0

if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) == 2 and a[0] == "--agents": sys.exit(1 if restart_agents(a[1]) else 0)
    if len(a) != 3: sys.exit(__doc__)
    sys.exit(main(*map(os.path.abspath, a)))
