#!/usr/bin/env node
// brook 2026-12-29: all of phi, the agents included, under 1 GB. `npm run memory` says which part holds how much now (Mac only).
// The number is macOS's footprint (what Activity Monitor calls Memory): it counts compressed and swapped pages, which RSS does not.
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { tmuxServer } from "../plugins/core/tmux-server.ts";

export const GOAL_MB = 1000;
/** `ps -axo pid=,ppid=,command=` -> rows. A process that has ended but is not collected yet (<defunct>) holds no memory. */
export const processes = text => text.split("\n").map(l => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(m => m && m[3] !== "<defunct>").map(m => ({ pid: +m[1], ppid: +m[2], command: m[3] }));
/** `footprint <pid> ...` -> pid -> MB. */
export function footprints(text) {
	const mb = { B: 1 / 1048576, KB: 1 / 1024, MB: 1, GB: 1024 };
	return new Map([...text.matchAll(/\[(\d+)\][^\n]*?Footprint: ([\d.]+) (B|KB|MB|GB)/g)].map(m => [+m[1], +m[2] * mb[m[3]]]));
}
/**
 * phi's processes by part. `sessions`: pid of each session's Pi -> its name. `page`: does this WebKit process belong to Phi.app?
 * A session's jobs and subagents are its children and are listed beside it: they end by themselves.
 */
export function parts(rows, sessions, page = () => false) {
	const kids = new Map(), out = [];
	for (const r of rows) kids.set(r.ppid, [...(kids.get(r.ppid) ?? []), r]);
	const seen = new Set(), take = (part, name, pid) => { if (!seen.has(pid)) { seen.add(pid); out.push({ part, name, pid }); } };
	const below = (pid, f) => { for (const k of kids.get(pid) ?? []) { f(k); below(k.pid, f); } };
	for (const [pid, name] of sessions) take("sessions", name, pid);
	for (const [pid, name] of sessions) below(pid, k => take("jobs and subagents", name, k.pid));
	for (const r of rows) if (/\/bin\/phi-hub-[0-9a-f]+ /.test(`${r.command} `)) {
		take("phi server", "supervisor", r.pid);
		below(r.pid, k => take("phi server", /phi-cover/.test(k.command) ? "privacy cover" : /hub-service/.test(k.command) ? "server" : "helper", k.pid));
	}
	for (const r of rows) {
		if (/\/Phi\.app\/Contents\/MacOS\//.test(r.command)) take("Phi.app", "app", r.pid);
		else if (/com\.apple\.WebKit/.test(r.command) && page(r.pid)) take("Phi.app", "page", r.pid);
	}
	return out;
}
/** The table. Under each part the largest first; `all` lists every process. */
export function report(list, mb, all = false) {
	const by = new Map();
	for (const p of list) by.set(p.part, [...(by.get(p.part) ?? []), { ...p, mb: mb.get(p.pid) ?? 0 }]);
	const sum = ps => ps.reduce((n, p) => n + p.mb, 0), row = (n, a, b = "") => `${String(Math.round(n)).padStart(6)} MB  ${a}${b}`, lines = [];
	for (const [part, ps] of [...by].sort((a, b) => sum(b[1]) - sum(a[1]))) {
		lines.push(row(sum(ps), part, ` (${ps.length})`));
		ps.sort((a, b) => b.mb - a.mb);
		for (const p of all ? ps : ps.slice(0, 5)) lines.push(`${row(p.mb, `  ${p.name}`)} ${p.pid}`);
		if (!all && ps.length > 5) lines.push(`${row(sum(ps.slice(5)), `  ${ps.length - 5} more`)}`);
	}
	const total = sum([...by.values()].flat());
	return { total, text: [...lines, row(total, "all of phi", total > GOAL_MB ? `, over the goal of ${GOAL_MB} MB` : `, under the goal of ${GOAL_MB} MB`)].join("\n") };
}

const run = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }); } catch (e) { return String(e.stdout ?? ""); } };
/** WebKit's processes are children of launchd; macOS knows the app each one works for. */
const OWNER = "import ctypes,sys\nf=ctypes.CDLL(None).responsibility_get_pid_responsible_for_pid\nfor p in sys.argv[1:]: print(p,f(int(p)))";
function main() {
	if (process.platform !== "darwin") throw new Error("npm run memory reads macOS's footprint; there is none here");
	const rows = processes(run("ps", ["-axo", "pid=,ppid=,command="]));
	const panes = run("tmux", ["-N", ...tmuxServer(), "list-panes", "-a", "-F", "#{pane_pid} #{session_name}"]);
	const sessions = new Map(panes.split("\n").filter(Boolean).map(l => [Number(l.split(" ")[0]), l.slice(l.indexOf(" ") + 1)]));
	const app = new Set(rows.filter(r => r.command.includes("/Phi.app/Contents/MacOS/")).map(r => r.pid));
	const web = rows.filter(r => r.command.includes("com.apple.WebKit")).map(r => String(r.pid));
	const owner = new Map(run("/usr/bin/python3", ["-c", OWNER, ...web]).split("\n").filter(Boolean).map(l => l.split(" ").map(Number)));
	const list = parts(rows, sessions, pid => app.has(owner.get(pid)));
	const mb = footprints(run("footprint", list.map(p => String(p.pid))));
	const missing = list.filter(p => !mb.has(p.pid)).length, { text } = report(list, mb, process.argv.includes("--all"));
	console.log(text.replaceAll(homedir(), "~") + (missing ? `\n${missing} processes ended while it looked` : ""));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main();
