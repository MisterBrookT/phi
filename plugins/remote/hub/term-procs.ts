// What runs in a terminal tab (plugins/remote/hub/term-host.ts): the process tree under its shell, listening ports, git state,
// files, and which pi session lives there. Sessions come from the state event log (state/index.ts: started with pid, name,
// cwd, parent; busy/idle; ended). One async `ps` and one `lsof` per refresh, so a shell never waits on the sidebar.
import { execFile, execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { basename } from "node:path";
import { promisify } from "node:util";
import { pathOf, read, root, subjects } from "../../../state/index.ts";

export interface Proc { pid: number; ppid: number; etime: string; comm: string; args: string }
const runAsync = (cmd: string, args: string[], cwd?: string) => promisify(execFile)(cmd, args, { encoding: "utf8", timeout: 5000, cwd }).then(r => r.stdout, (e: { stdout?: string }) => String(e?.stdout ?? ""));
const run = (cmd: string, args: string[], cwd?: string) => { try { return execFileSync(cmd, args, { encoding: "utf8", cwd, stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }); } catch { return ""; } };

function parse(text: string): Map<number, Proc> {
	const out = new Map<number, Proc>();
	for (const line of text.split("\n")) {
		const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line);
		// ps cuts comm at 16 chars: take the name from the command line.
		if (m) out.set(+m[1], { pid: +m[1], ppid: +m[2], etime: m[3], comm: basename(m[5].split(" ")[0]), args: m[5] });
	}
	return out;
}
export const procTable = async () => parse(await runAsync("ps", ["-A", "-o", "pid=,ppid=,etime=,comm=,args="]));

/** The shell and everything under it, shell first. */
export function tree(pid: number, all: Map<number, Proc>): Proc[] {
	const kids = new Map<number, Proc[]>();
	for (const p of all.values()) { const k = kids.get(p.ppid); if (k) k.push(p); else kids.set(p.ppid, [p]); }
	const out: Proc[] = [], todo = [pid];
	while (todo.length) { const x = todo.shift()!; const p = all.get(x); if (p) out.push(p); for (const k of kids.get(x) ?? []) todo.push(k.pid); }
	return out;
}

/** cwd of many pids in one lsof call. */
export async function cwds(pids: number[]): Promise<Map<number, string>> {
	const out = new Map<number, string>();
	if (!pids.length) return out;
	let pid = 0;
	for (const l of (await runAsync("lsof", ["-a", "-d", "cwd", "-p", pids.join(","), "-Fpn"])).split("\n")) {
		if (l[0] === "p") pid = +l.slice(1); else if (l[0] === "n") out.set(pid, l.slice(1));
	}
	return out;
}
export const ports = async (pids: number[]) => pids.length ? [...new Set((await runAsync("lsof", ["-a", "-iTCP", "-sTCP:LISTEN", "-P", "-n", "-p", pids.join(","), "-Fn"])).split("\n").filter(l => l.startsWith("n")).map(l => l.slice(1)))] : [];
export const gitRoot = async (cwd: string) => (await runAsync("git", ["rev-parse", "--show-toplevel"], cwd)).trim() || null;

export function git(cwd: string) {
	const branch = run("git", ["branch", "--show-current"], cwd).trim();
	if (!branch && !run("git", ["rev-parse", "--show-toplevel"], cwd).trim()) return { repo: false };
	const files = run("git", ["status", "--porcelain"], cwd).split("\n").filter(Boolean).map(l => ({ status: l.slice(0, 2).trim(), path: l.slice(3) }));
	return { repo: true, branch: branch || "(detached)", files };
}

export function files(dir: string) {
	try {
		return readdirSync(dir, { withFileTypes: true }).filter(d => !d.name.startsWith(".") || d.name === ".github")
			.map(d => ({ name: d.name, dir: d.isDirectory() })).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)).slice(0, 500);
	} catch { return []; }
}

// ---- pi sessions from the state event log ----
export interface PiSession { id: string; name: string | null; cwd: string | null; parent: string | null; pid: number | null; busy: boolean; ended: boolean; lastTs: number }
const alive = (pid: number | null) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };
let cache = { at: 0, list: [] as PiSession[] };
const RECENT = 300;
// Folds kept per file and reused while its mtime is unchanged: a refresh re-reads only the files written since.
const folds = new Map<string, { at: number; s: PiSession }>();
const mtime = (id: string, r: string) => { try { return statSync(pathOf("session", id, r)).mtimeMs; } catch { return 0; } };
function fold(id: string, r: string, at = mtime(id, r)): PiSession {
	const key = `${r}\0${id}`, hit = folds.get(key);
	if (hit && hit.at === at) return hit.s;
	const s: PiSession = { id, name: null, cwd: null, parent: null, pid: null, busy: false, ended: false, lastTs: 0 };
	for (const e of read("session", id, r)) {
		s.lastTs = e.ts;
		if (e.event === "busy" || e.event === "idle") s.busy = e.event === "busy";
		else if (e.event === "ended") { s.ended = true; s.busy = false; }
		else if (e.event === "started") {
			s.ended = false;
			if (typeof e.pid === "number") s.pid = e.pid;
			for (const k of ["name", "cwd", "parent"] as const) if (typeof e[k] === "string") s[k] = e[k] as string;
		}
	}
	folds.set(key, { at, s });
	return s;
}
/** The RECENT most recently written sessions (file mtime: a long-lived session keeps an old id), plus the parents they
 * name, folded from their events, cached for SESSIONS_MS (default 3 s). One stat per file (~2000, a few ms). */
export function piSessions(r = root()): PiSession[] {
	if (Date.now() - cache.at < Number(process.env.PHI_TERM_SESSIONS_MS ?? 3000)) return cache.list;
	const recent = subjects("session", r).map(id => ({ id, at: mtime(id, r) })).sort((a, b) => b.at - a.at).slice(0, RECENT);
	const byId = new Map(recent.map(x => [x.id, { ...fold(x.id, r, x.at) }]));
	// A worker nests under its parent in the sidebar only when the parent is listed: add parents that fell outside the window.
	for (const s of [...byId.values()]) if (s.parent && !byId.has(s.parent)) { try { const p = { ...fold(s.parent, r) }; if (p.lastTs) byId.set(p.id, p); } catch { /* not a valid id */ } }
	const list = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
	if (folds.size > RECENT * 4) for (const k of [...folds.keys()].slice(0, folds.size - RECENT * 2)) folds.delete(k);
	cache = { at: Date.now(), list };
	return list;
}
/** Sessions still running: not ended and their process alive. */
export const liveSessions = (r = root()) => piSessions(r).filter(s => !s.ended && alive(s.pid));
