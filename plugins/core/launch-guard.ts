// Background services (the 4u daemon) may start Pi by themselves. After a reboot the hub is not up yet,
// so every round looked like "4u is not open" and started another tab: 50+ Pi sessions. This guard decides
// whether an automatic (not user-tapped) launch may happen.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { join } from "node:path";
import { userPhi } from "./phi-home.ts";

export const runDir = () => join(userPhi(), "run");
const liveFile = (dir: string) => join(dir, "registered.json");
const shutdownFile = (dir: string) => join(dir, "registered-at-shutdown.json");
const launchesFile = (dir: string) => join(dir, "auto-launches.json");

/** A session as it was open: enough to start it again under the same name and lead, and to say which jobs were cut. */
export interface OpenSession { id: string; name?: string; parent?: string; role?: string; cwd?: string; jobs?: string[] }
type Row = OpenSession & { ended?: { at: number; job: string }[] };
interface ListFile { at: number; ids: string[]; sessions?: Row[]; left?: { at: number; session: Row }[] }
/** On an orderly shutdown every Pi signs off first, and its jobs end before it. What ended this shortly before the hub's last sign of life was still open. */
const LEFT_MS = 2 * 60_000;
const rowsOf = (f?: ListFile): Row[] => f?.sessions ?? (f?.ids ?? []).map(id => ({ id }));
const olderThan = (file: string, t: number) => { try { return statSync(file).mtimeMs < t; } catch { return false; } };

/** The hub records its open sessions: on every change, and once a minute as a sign of life. The first write after a boot
 *  first keeps the old list as registered-at-shutdown.json. `quit`: ended by brook, so a restart does not bring them back. */
export function recordRegistered(list: (string | OpenSession)[], dir = runDir(), boot = bootTimeMs(), now = Date.now(), quit: string[] = []) {
  try {
    mkdirSync(dir, { recursive: true });
    const old = olderThan(liveFile(dir), boot);
    if (old) writeFileSync(shutdownFile(dir), readFileSync(liveFile(dir)));
    const prev: ListFile | undefined = old ? undefined : readJson(liveFile(dir));
    const before = new Map([...(prev?.left ?? []).map(l => l.session), ...rowsOf(prev)].map(s => [s.id, s]));
    const sessions = list.map((x): Row => {
      const s: OpenSession = typeof x === "string" ? { id: x } : x, was = before.get(s.id);
      const ended = [...was?.ended ?? [], ...(was?.jobs ?? []).map(job => ({ at: now, job }))].filter((e, i, all) => !s.jobs?.includes(e.job) && now - e.at < LEFT_MS && all.findIndex(o => o.job === e.job) === i);
      return ended.length ? { ...s, ended } : s;
    }), open = new Set(sessions.map(s => s.id));
    const left = [...prev?.left ?? [], ...rowsOf(prev).map(session => ({ at: now, session }))]
      .filter((l, i, all) => !open.has(l.session.id) && !quit.includes(l.session.id) && now - l.at < LEFT_MS && all.findIndex(x => x.session.id === l.session.id) === i);
    writeFileSync(liveFile(dir), JSON.stringify({ at: now, ids: sessions.map(s => s.id), sessions, left } satisfies ListFile));
  } catch {}
}
/** The sessions open when the Mac went down before `boot`. Before the hub's first write since then, registered.json is still that list. */
export function sessionsBeforeBoot(dir = runDir(), boot = bootTimeMs()): OpenSession[] {
  const kept = shutdownFile(dir), file = olderThan(liveFile(dir), boot) ? liveFile(dir) : olderThan(kept, boot) ? undefined : kept;
  const f: ListFile | undefined = file && readJson(file);
  return [...rowsOf(f), ...(f?.left ?? []).filter(l => f!.at - l.at < LEFT_MS).map(l => l.session)]
    .map(({ ended, ...s }) => ended ? { ...s, jobs: [...s.jobs ?? [], ...ended.filter(e => f!.at - e.at < LEFT_MS).map(e => e.job)] } : s);
}

/** macOS's id of this boot; undefined elsewhere. */
export function bootId(): string | undefined {
  try { return execFileSync("sysctl", ["-n", "kern.bootsessionuuid"], { encoding: "utf8", timeout: 1000 }).trim() || undefined; } catch { return undefined; }
}
/** To the second, without a process (the hub asks every minute); it follows the clock when macOS sets it. 0 = not a Mac. */
export function bootTimeMs(): number { return process.platform === "darwin" ? Date.now() - uptime() * 1000 : 0; }

const readJson = (f: string) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return undefined; } };

/**
 * May a background service start session `id` now?
 * - Never more than once per `cooldownMs` for the same id (a slow start must not be retried into a pile).
 * - Never a loop or history session (loop-*): those start only when brook taps.
 * - In the first `bootWindowMs` after a boot, only sessions that were registered on the hub before it.
 * Allowed launches are recorded, so the caller only has to ask.
 */
export function autoLaunchAllowed(id: string, opts: { dir?: string; now?: number; boot?: number; cooldownMs?: number; bootWindowMs?: number } = {}): boolean {
  const dir = opts.dir ?? runDir(), now = opts.now ?? Date.now(), boot = opts.boot ?? bootTimeMs();
  if (id.startsWith("loop-")) return false;
  const launches: Record<string, number> = readJson(launchesFile(dir)) ?? {};
  if (now - (launches[id] ?? 0) < (opts.cooldownMs ?? 15 * 60_000)) return false;
  if (boot && now - boot < (opts.bootWindowMs ?? 30 * 60_000)) {
    if (!sessionsBeforeBoot(dir, boot).some(s => s.id === id)) return false;
  }
  recordLaunch(id, dir, now);
  return true;
}

/** Last automatic launch time per session id (auto-launches.json; this file is its one writer). */
export const autoLaunches = (dir = runDir()): Record<string, number> => readJson(launchesFile(dir)) ?? {};
/** How long a started Pi may take before another starter may try the same session. */
export const STARTING_MS = 60_000;
/** Note that session `id` was started automatically at `now`. */
export function recordLaunch(id: string, dir = runDir(), now = Date.now()) {
  try { mkdirSync(dir, { recursive: true }); writeFileSync(launchesFile(dir), JSON.stringify({ ...autoLaunches(dir), [id]: now })); } catch {}
}

/** A Pi process still runs. EPERM is a live process of another user. */
export const pidAlive = (pid: unknown): boolean => {
	if (!Number.isInteger(pid) || (pid as number) <= 0) return false;
	try { process.kill(pid as number, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException)?.code === "EPERM"; }
};
