// brook 2026-12-18 (tmux-owner): macOS tears down every process an app is "responsible" for when it quits. These helpers read
// that (responsibility_get_pid_responsible_for_pid, the check the lead used) and start a process that is responsible for
// itself (posix_spawn with the disclaim attribute), as a launchd job like the hub is. Darwin only; python3 ctypes.
import { execFileSync } from "node:child_process";

const py = (code, args) => execFileSync("python3", ["-c", code, ...args.map(String)], { encoding: "utf8" }).trim();
export const darwin = process.platform === "darwin";
/** The pid macOS holds responsible for `pid`, or -1 when unknown. */
export const responsiblePid = pid => Number(py("import ctypes,sys;print(ctypes.CDLL(None).responsibility_get_pid_responsible_for_pid(int(sys.argv[1])))", [pid]));
/** Start `argv` detached and responsible for itself (not for this process's app), stdio on /dev/null; returns its pid. */
export function spawnDisclaimed(argv, env = process.env) {
  return Number(execFileSync("python3", ["-c", `
import ctypes, os, sys
c = ctypes.CDLL(None); attr = ctypes.c_void_p()
c.posix_spawnattr_init(ctypes.byref(attr)); c.responsibility_spawnattrs_setdisclaim(ctypes.byref(attr), 1)
a = sys.argv[1:]; arr = (ctypes.c_char_p * (len(a) + 1))(*[x.encode() for x in a], None)
e = [f"{k}={v}".encode() for k, v in os.environ.items()]; envp = (ctypes.c_char_p * (len(e) + 1))(*e, None)
pid = ctypes.c_int()
assert c.posix_spawnp(ctypes.byref(pid), a[0].encode(), None, ctypes.byref(attr), arr, envp) == 0
print(pid.value)`, "/bin/sh", "-c", 'exec "$@" </dev/null >/dev/null 2>&1', "sh", ...argv], { encoding: "utf8", env }).trim());
}
