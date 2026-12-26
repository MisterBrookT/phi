// After a Mac restart: open the sessions that were open before it (Settings > Mac > After a Mac restart), or none.
// The hub runs this at every start; `phi.mjs reopen` runs the same by hand. Progress is saved per session, so a hub that
// stops halfway goes on where it was. The Pis start in the hub's tmux server; an Otty tab is only a view of one, so Otty may
// be slow or closed. Leads start before the sessions they lead. A session with a running Pi is never started again.
import { quietly } from "../../core/stale.ts";
import { execFile } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { homedir, loadavg } from "node:os";
import { join } from "node:path";
import { userAgent, userPhi } from "../../core/phi-home.ts";
import { autoLaunches, bootId, bootTimeMs, pidAlive, recordLaunch, runDir, sessionsBeforeBoot, STARTING_MS, type OpenSession } from "../../core/launch-guard.ts";
import { launchPi, openTab } from "../../core/launch.ts";
import { tmuxServer } from "../../core/tmux-server.ts";
import { readControls } from "./mac-controls.ts";

type Reopened = OpenSession & { file: string; cwd: string };
export interface ReopenDeps {
	dir: string; boot: number;
	/** macOS's id of this boot. The boot time alone moves by seconds whenever the clock is set. */
	bootId?: string;
	mode: () => "reopen" | "empty";
	now: () => number; sleep: (ms: number) => Promise<void>; load: () => number;
	/** Ids of sessions with a running Pi. */
	live: () => Promise<Set<string>>;
	file: (id: string) => { file: string; cwd: string } | undefined;
	start: (s: Reopened) => Promise<void>;
	/** Show it in Otty; fails when Otty has no window. */
	tab: (s: Reopened) => Promise<void>;
	log: (line: string) => void;
	/** `phi.mjs reopen`: whatever the setting and the notes of this boot say. */
	byHand?: boolean;
}
const SAME_BOOT_MS = 60_000, GAP_MS = 5_000, MAX_LOAD = 20, LOAD_WAIT_MS = 5 * 60_000, TRIES = 3, TAB_TRIES = 20, TAB_WAIT_MS = 15_000;

/** Leads before the sessions they lead, else the order they had. */
function leadsFirst(rows: OpenSession[]): OpenSession[] {
	const by = new Map(rows.map(r => [r.id, r]));
	const depth = (r: OpenSession) => { let n = 0; for (let p = by.get(r.parent ?? ""); p && n < rows.length; p = by.get(p.parent ?? "")) n++; return n; };
	return rows.map((r, i) => ({ r, i, d: depth(r) })).sort((a, b) => a.d - b.d || a.i - b.i).map(x => x.r);
}

export async function reopenAfterBoot(d: ReopenDeps): Promise<string[]> {
	const notes = join(d.dir, "reopened.json"), log = (m: string) => d.log(`${new Date(d.now()).toISOString()} ${m}`);
	let was: { boot?: number; bootId?: string; done?: string[]; finished?: boolean; left?: OpenSession[]; tabs?: Reopened[] } = {};
	try { was = JSON.parse(readFileSync(notes, "utf8")); } catch { /* none yet */ }
	was.finished ??= !!was.boot; // the note of an older phi: written once per boot, with no list
	const same = was.bootId && d.bootId ? was.bootId === d.bootId : Math.abs((was.boot ?? 0) - d.boot) < SAME_BOOT_MS, done = new Set(same && !d.byHand ? was.done : []);
	const tabs = new Map((same && !d.byHand ? was.tabs ?? [] : []).map(s => [s.id, s]));
	if (!d.boot || (same && was.finished && !d.byHand && !tabs.size)) return [];
	// `left` also carries over a second restart that comes before all of them were opened.
	const before = sessionsBeforeBoot(d.dir, d.boot), rows = leadsFirst([...before, ...(was.finished ? [] : was.left ?? []).filter(l => !before.some(s => s.id === l.id))]);
	let finished = same && !d.byHand && !!was.finished;
	const save = () => { mkdirSync(d.dir, { recursive: true }); writeFileSync(notes, JSON.stringify({ boot: d.boot, bootId: d.bootId, done: [...done], finished, left: finished ? [] : rows.filter(s => !done.has(s.id)), tabs: [...tabs.values()] })); };
	if (finished) { await showTabs(d, tabs, save, log); return []; }
	if (!d.byHand && d.mode() === "empty") { log(`start empty: ${rows.length} sessions left closed`); finished = true; save(); return []; }

	save();
	const opened: Reopened[] = [];
	let loadWait = LOAD_WAIT_MS;
	const calm = async () => { for (; d.load() > MAX_LOAD && loadWait > 0; loadWait -= GAP_MS) await d.sleep(GAP_MS); };
	/** true = settled: opened, already running, or it cannot be opened. */
	const open = async (s: OpenSession): Promise<boolean> => {
		await calm();
		const since = d.now() - (autoLaunches(d.dir)[s.id] ?? 0); // another starter is opening it: look again after it had its time
		if (since < STARTING_MS && !(await d.live()).has(s.id)) await d.sleep(STARTING_MS - since);
		if ((await d.live()).has(s.id)) { log(`${s.name ?? s.id}: already running`); return true; }
		const f = d.file(s.id);
		if (!f) { log(`${s.name ?? s.id}: no session file or folder`); return true; }
		const row = { ...s, ...f };
		recordLaunch(s.id, d.dir, d.now()); tabs.set(s.id, row); save();
		try { await d.start(row); } catch (e) { recordLaunch(s.id, d.dir, 0); log(`${s.name ?? s.id}: failed, ${e instanceof Error ? e.message : e}`); return false; }
		opened.push(row); log(`${s.name ?? s.id}: opened in ${f.cwd}`);
		return true;
	};
	let left = rows.filter(s => !done.has(s.id));
	for (let n = 0; n < TRIES && left.length; n++) {
		const failed: OpenSession[] = [];
		for (const s of left) {
			if (await open(s)) { done.add(s.id); save(); } else failed.push(s);
			await d.sleep(GAP_MS);
		}
		left = failed;
	}
	finished = true; save();
	log(`done: ${opened.length} of ${rows.length} opened${left.length ? `, failed: ${left.map(s => s.name ?? s.id).join(", ")}` : ""}`);
	await showTabs(d, tabs, save, log);
	return opened.map(s => s.id);
}

/** The Otty tabs still to make. One whose session ended meanwhile gets none. */
async function showTabs(d: ReopenDeps, tabs: Map<string, Reopened>, save: () => void, log: (m: string) => void) {
	for (let n = 0; n < TAB_TRIES && tabs.size; n++) {
		if (n) await d.sleep(TAB_WAIT_MS);
		const live = await d.live();
		for (const [id, s] of tabs) {
			if (live.has(id)) try { await d.tab(s); } catch { continue; }
			tabs.delete(id); save();
		}
	}
	if (tabs.size) { log(`no Otty tab for ${tabs.size}: they run in tmux`); tabs.clear(); save(); }
}

/** What a session with cut jobs is told when it opens; one without gets no prompt, so no turn. */
const cutJobsNote = (jobs?: string[]) => jobs?.length ? `The Mac restarted. This background work of yours was running then and was cut:\n${jobs.map(j => `- ${j}`).join("\n")}\nCheck what each had done, then start again only what is still needed.` : undefined;
const tmuxNameOf = (s: OpenSession) => (s.name || s.id).replace(/[.:]/g, "_");

const out = (cmd: string, args: string[]) => new Promise<string>(ok => execFile(cmd, args, { timeout: 5_000 }, quietly((_e, o) => ok(String(o ?? "")))));
/** Ids with a running Pi, from the file each Pi keeps in ~/.phi/run: also one in a plain terminal, or with remote off. */
export function runFileIds(dir: string): Set<string> {
	const ids = new Set<string>(), boot = bootTimeMs();
	for (const n of existsSync(dir) ? readdirSync(dir) : []) {
		if (!/^\d+\.json$/.test(n)) continue;
		try { const j = JSON.parse(readFileSync(join(dir, n), "utf8")) as { sessionId?: string; loadedAt?: number }; if (j.sessionId && (j.loadedAt ?? 0) >= boot && pidAlive(Number(n.slice(0, -5)))) ids.add(j.sessionId); } catch { /* half written */ }
	}
	return ids;
}
/** The same, with the commands in the hub's tmux server: a Pi that is still starting has no file yet. */
async function liveIds(dir: string, socket?: string): Promise<Set<string>> {
	const ids = runFileIds(dir);
	for (const m of (await out("tmux", ["-N", ...tmuxServer(socket), "list-panes", "-a", "-F", "#{pane_start_command}"])).matchAll(/--session(?:-id)? ['"\\]*([^'"\\\s]+)/g)) ids.add((m[1].endsWith(".jsonl") && header(m[1]).id) || m[1].replace(/^.*_/, "").replace(/\.jsonl$/, ""));
	return ids;
}
/** The first line of a session file: its id and folder. */
export function header(file: string): { id?: string; cwd?: string } {
	try {
		const fd = openSync(file, "r"), head = Buffer.alloc(8192);
		try { return JSON.parse(head.subarray(0, readSync(fd, head, 0, head.length, 0)).toString("utf8").split("\n")[0]) ?? {}; } finally { closeSync(fd); }
	} catch { return {}; } // empty, broken or gone
}
const list = (dir: string) => { try { return readdirSync(dir); } catch { return []; } };
const changed = (file: string) => { try { return statSync(file).mtimeMs; } catch { return 0; } };
/** The session's file. A file keeps its name when its session gets a new id, so the id inside counts. */
export function savedFile(id: string, sessionsDir: string): string | undefined {
	const files = list(sessionsDir).flatMap(sub => list(join(sessionsDir, sub)).filter(f => f.endsWith(".jsonl")).map(f => join(sessionsDir, sub, f)));
	return files.find(f => f.endsWith(`_${id}.jsonl`) && header(f).id === id) ?? files.filter(f => header(f).id === id).sort((a, b) => changed(b) - changed(a))[0];
}
/** The same with its folder; none when that folder is gone. */
export function sessionFile(id: string, sessionsDir: string) {
	const file = savedFile(id, sessionsDir), cwd = file && header(file).cwd;
	return file && typeof cwd === "string" && existsSync(cwd) ? { file, cwd } : undefined;
}

/** `env`: what the hub gives every session it starts (the proxy). By hand it is the shell's own. */
export function defaultReopenDeps(o: { socket?: string; dir?: string; boot?: number; sessionsDir?: string; logFile?: string; env?: () => Record<string, string> } = {}): ReopenDeps {
	const dir = o.dir ?? runDir(), logFile = o.logFile ?? join(userPhi(), "logs", "reopen.log"), place = o.socket ? { socket: o.socket } : {};
	return {
		dir, boot: o.boot ?? bootTimeMs(), bootId: o.boot ? undefined : bootId(), mode: () => readControls().afterRestart, now: Date.now, sleep: ms => new Promise(r => setTimeout(r, ms)), load: () => loadavg()[0],
		live: () => liveIds(dir, o.socket), file: id => sessionFile(id, o.sessionsDir ?? join(userAgent(), "sessions")),
		start: async s => { await launchPi(s.cwd, "1", { hasOtty: false, session: s.file, prompt: cutJobsNote(s.jobs), tmuxName: tmuxNameOf(s), env: { ...o.env?.(), PHI_AGENT: "", PI_SESSION_ID: s.parent ?? "" }, ...place }); },
		tab: s => openTab(s.cwd, tmuxNameOf(s), o.socket),
		log: line => { try { mkdirSync(join(logFile, ".."), { recursive: true }); appendFileSync(logFile, line + "\n"); } catch { /* the log is not worth a stop */ } },
	};
}
