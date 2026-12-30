// Stopped sessions (tools 2026-12-24): the tmux server died and 14 sessions left the sidebar, because a Pi ended by a signal
// unregisters just like one brook closes. Rule: only a close marked as on purpose removes a row; any other end keeps it here,
// as `stopped`, until it is brought back or removed. The hub owns this list and the one way to bring a session back.
import { execFile, execFileSync } from "node:child_process";
import { unlink } from "node:fs/promises";
import { quiet, quietly } from "../../core/stale.ts";
import { tmuxServer } from "../../core/tmux-server.ts";
import { deletableSessionFile, remoteSessionsDir, resumableSession } from "../mac/remote-mac.ts";
import { header } from "../../core/session-header.ts";
import { runFileIds, savedFile, sessionFile } from "../mac/reopen.ts";
import { autoLaunches, pidAlive, recordLaunch, runDir, STARTING_MS } from "../../core/launch-guard.ts";

export interface StoppedRow { id: string; name: string; named?: boolean; parent?: string; role?: string; run?: string; cwd: string; pid?: number; started?: string; createdAt: number; stopped: number; error?: string; /** Ended by brook: a Mac restart leaves it closed. */ quit?: boolean; /** It sleeps (sleep.ts): ended to save memory, not stopped. */ asleep?: true; /** When a sleeping one wakes by itself. */ due?: number }
type Ended = Omit<StoppedRow, "stopped">;
export type Launch = (row: { id: string; name?: string; parent?: string }) => Promise<void>;
export type Answer = { status: number; error?: string };

const LATE = "it did not come up in time";
const PS = ["-o", "lstart=", "-p"];
/** When a pid's process started, or undefined when it is gone. With the pid it names one process: pids are reused. */
export function startOf(pid: number | undefined): string | undefined {
	if (!pidAlive(pid)) return undefined;
	try { return execFileSync("ps", [...PS, String(pid)], { encoding: "utf8", timeout: 2000 }).trim() || undefined; } catch { return undefined; }
}
/** The same, without blocking the hub. */
const startLater = (pid: number) => new Promise<string | undefined>(ok => execFile("ps", [...PS, String(pid)], { timeout: 5000 }, quietly((e, out) => ok(e ? undefined : String(out).trim() || undefined))));

/** The start commands of every pane on Phi's tmux server; [] when no server runs or it has no session yet ("no current target"). Throws when tmux gives no clear answer. */
export const paneCommands = () => new Promise<string[]>((ok, bad) => execFile("tmux", ["-N", ...tmuxServer(), "list-panes", "-a", "-F", "#{pane_start_command}"], { timeout: 5000 }, quietly((e, out, err) => {
	if ((e as NodeJS.ErrnoException | null)?.code === "ENOENT") return ok([]); // no tmux on this machine, so no server
	if (!e) return ok(String(out).split("\n").filter(Boolean));
	if (/no server running|No such file or directory|Connection refused|no current target/.test(String(err))) return ok([]);
	bad(new Error("tmux did not answer"));
})));

export interface StoppedDeps {
	/** Is this id registered now? */
	live: (id: string) => boolean;
	launch: Launch;
	changed: () => void;
	panes?: () => Promise<string[]>;
	/** Ids with a Pi running anywhere on this Mac. */
	running?: () => Set<string>;
	/** When another starter (mac/reopen.ts) last began `id`, and the note of our own start for it. */
	launchedAt?: (id: string) => number; launching?: (id: string, at?: number) => void;
	startOf?: (pid: number | undefined) => string | undefined;
	/** How long a started session may take to register. */
	registerMs?: number;
}

export function stoppedSessions(d: StoppedDeps) {
	const rows = new Map<string, StoppedRow>(), leaving = new Map<string, Ended>(), starting = new Set<string>(), waiting = new Map<string, () => void>();
	/** When each session last registered: a start noted before that is over, also when the session was closed since. */
	const cameUp = new Map<string, number>();
	const start = d.startOf ?? startOf, panes = d.panes ?? paneCommands, anywhere = d.running ?? (() => runFileIds(runDir()));
	const launchedAt = d.launchedAt ?? (id => autoLaunches()[id] ?? 0), launching = d.launching ?? ((id, at) => recordLaunch(id, undefined, at));
	/** Its own process still runs. An unknown start time counts as the same process: refusing is safer than a second Pi. */
	const running = (r: Ended) => { const now = start(r.pid); return now !== undefined && (!r.started || r.started === now); };
	const add = (r: Ended) => { leaving.delete(r.id); rows.set(r.id, { ...r, stopped: Date.now() }); };

	/** Why `id` may not start now, or undefined. */
	const refusal = async (id: string): Promise<string | undefined> => {
		const known = rows.get(id) ?? leaving.get(id);
		if (d.live(id) || (known && running(known)) || anywhere().has(id)) return "this session is still running";
		const began = launchedAt(id); // one that ended or registered after that start did come up
		if (Date.now() - began < STARTING_MS && !((rows.get(id)?.stopped ?? 0) > began || (cameUp.get(id) ?? 0) >= began)) return "this session is already starting";
		let list: string[];
		try { list = await panes(); } catch { return "tmux did not answer, so a second Pi cannot be ruled out"; }
		return list.some(c => c.split(/[^\w-]+/).some(w => w === id || w.endsWith(`_${id}`))) ? "this session already runs in tmux" : undefined;
	};
	/** True once `id` registers, told by joined(): it may be gone again a moment later. False when its time is over. */
	const registered = (id: string) => new Promise<boolean>(ok => {
		const t = setTimeout(quietly(() => { waiting.delete(id); ok(d.live(id)); }), d.registerMs ?? 60_000);
		t.unref?.();
		waiting.set(id, () => { waiting.delete(id); clearTimeout(t); ok(true); });
	});
	/** Start `id` once. The claim is taken before anything slow, and held until the session registers or runs out of time. */
	const begin = async (row: { id: string; name?: string; parent?: string }, launch: Launch): Promise<Answer & { up?: Promise<boolean> }> => {
		if (starting.has(row.id)) return { status: 409, error: "this session is already starting" };
		starting.add(row.id);
		let up: Promise<boolean>;
		const release = (error?: string) => { starting.delete(row.id); const r = rows.get(row.id); if (r && error) r.error = error; d.changed(); };
		try {
			const no = await refusal(row.id);
			if (no) { release(no); return { status: 409, error: no }; }
			d.changed(); launching(row.id);
			up = registered(row.id); // before the start: it can register before launch() returns
			await launch(row);
		} catch (e) { const error = `Could not start Pi: ${(e as Error)?.message ?? e}`; waiting.get(row.id)?.(); release(error); launching(row.id, 0); return { status: (e as { status?: number })?.status ?? 500, error }; }
		return { status: 202, up: up.then(ok => { if (starting.has(row.id)) release(ok ? undefined : LATE); return ok; }) };
	};
	return {
		/** A row left the live list. A run's helper is done when it ends; a close on purpose is gone. A process still alive (it is
		 *  exiting, or moved on to another session) is decided by the next sweep. */
		ended(r: Ended, closed: boolean) {
			if (closed || r.run) { rows.delete(r.id); leaving.delete(r.id); return; }
			if (running(r)) leaving.set(r.id, r); else add(r);
		},
		/** `id` registered from `pid`: it is not stopped, and neither is a session that process has left (/new, resume). */
		joined(id: string, pid: number | undefined) {
			cameUp.set(id, Date.now()); rows.delete(id); leaving.delete(id); starting.delete(id); waiting.get(id)?.();
			for (const r of leaving.values()) if (pid && r.pid === pid) leaving.delete(r.id);
		},
		/** True when a leaving session's process is gone, so the list changed. */
		sweep() { let n = 0; for (const r of [...leaving.values()]) if (!running(r)) { add(r); n++; } return n > 0; },
		restore(saved: StoppedRow[]) { for (const r of saved) if (!d.live(r.id)) rows.set(r.id, r); },
		/** What to save: a leaving session too, or a hub that restarts right now would forget it. */
		saved: (): StoppedRow[] => [...rows.values(), ...[...leaving.values()].map(r => ({ ...r, stopped: Date.now() }))],
		list: () => [...rows.values(), ...[...leaving.values()].filter(r => r.asleep).map(r => ({ ...r, stopped: Date.now() }))].sort((a, b) => b.createdAt - a.createdAt).map(r => ({ ...r, ...(starting.has(r.id) ? { starting: true } : {}) })),
		has: (id: string) => rows.has(id),
		/** It could not wake: from now on it is an ordinary stopped session, with its reason. */
		awake(id: string) { const r = rows.get(id); if (r?.asleep) { delete r.asleep; delete r.due; d.changed(); } },
		/** What is known of an ended session, also before the next sweep lists it (#398: resumed then, it lost its name and lead). */
		last: (id: string): Ended | undefined => rows.get(id) ?? leaving.get(id),
		quitIds: () => [...rows.values(), ...leaving.values()].filter(r => r.quit || r.asleep).map(r => r.id),
		remove(id: string): Answer {
			if (starting.has(id)) return { status: 409, error: "this session is starting" };
			if (!rows.delete(id)) return { status: 404, error: "no such stopped session" };
			d.changed(); return { status: 200 };
		},
		/** Delete a stopped session's chat file for good, under the same claim as a start: never while a Pi has it or is opening it. */
		async erase(id: string, unlinkFile: (id: string) => Promise<boolean>): Promise<Answer> {
			if (starting.has(id)) return { status: 409, error: "this session is starting" };
			if (!rows.has(id)) return { status: 404, error: "no such stopped session" };
			starting.add(id);
			try {
				const no = await refusal(id);
				if (no) return { status: 409, error: no };
				if (!await unlinkFile(id)) return { status: 409, error: "its chat file was not found, so nothing was deleted" };
				rows.delete(id);
				return { status: 200 };
			} catch (e) { return { status: 500, error: `Could not delete: ${(e as Error)?.message ?? e}` }; } finally { starting.delete(id); d.changed(); }
		},
		begin,
		/** Every stopped session but the sleeping, one at a time; a failed one is named and the rest go on. */
		async all(): Promise<{ back: string[]; failed: { id: string; name: string; error: string }[] }> {
			const back: string[] = [], failed: { id: string; name: string; error: string }[] = [];
			for (const r of [...rows.values()].filter(r => !r.asleep).sort((a, b) => a.createdAt - b.createdAt)) {
				if (!rows.has(r.id)) continue; // removed or brought back meanwhile
				const a = await begin(r, d.launch), up = a.up && await a.up;
				if (up) back.push(r.id); else failed.push({ id: r.id, name: r.name, error: a.error ?? LATE });
			}
			return { back, failed };
		},
	};
}

/** When each live session's process began, so its pid still names it after a Mac restart. */
export function processStarts(changed: () => void) {
	const began = new Map<string, { pid: number; at?: string }>();
	return {
		at: (id: string) => began.get(id)?.at,
		delete: (id: string) => began.delete(id),
		note(id: string, pid: unknown) {
			if (!Number.isInteger(pid) || began.get(id)?.pid === pid) return;
			const b: { pid: number; at?: string } = { pid: pid as number };
			began.set(id, b);
			void quiet(async () => { b.at = await startLater(b.pid); if (began.get(id) === b) changed(); });
		},
	};
}

type LaunchPi = (cwd: string, file: string, kept?: { tmuxName?: string; env?: Record<string, string> }) => unknown;
/** Start Pi on a saved session, under its old name and parent when they are known. */
export const resumer = (o: { sessionsDir?: string; launch?: LaunchPi }) => async (row: { id: string; name?: string; parent?: string }, path?: string): Promise<void> => {
	const target = path ? await resumableSession(path, o.sessionsDir) : sessionFile(row.id, o.sessionsDir ?? remoteSessionsDir);
	if (!target) throw Object.assign(new Error("choose a saved session"), { status: 400 });
	const kept = { ...(row.name ? { tmuxName: row.name.replace(/[.:]/g, "_") } : {}), ...(row.parent !== undefined ? { env: { PI_SESSION_ID: row.parent } } : {}) };
	await (Object.keys(kept).length ? o.launch!(target.cwd, target.file, kept) : o.launch!(target.cwd, target.file));
};

/** POST /api/stopped/remove: { id } takes it off the list and keeps the chat; with { file: true } the chat file is deleted too. */
export async function removeRequest(b: Record<string, unknown> | undefined, stopped: ReturnType<typeof stoppedSessions>, sessionsDir = remoteSessionsDir): Promise<{ status: number; body: unknown }> {
	const id = String(b?.id ?? "");
	const r = b?.file !== true ? stopped.remove(id) : await stopped.erase(id, async id => {
		const file = await deletableSessionFile(savedFile(id, sessionsDir), id, sessionsDir);
		if (file) await unlink(file);
		return !!file;
	});
	return { status: r.status, body: r.error ? { error: r.error } : { ok: true } };
}

const text = (v: unknown, ok: RegExp) => typeof v === "string" && ok.test(v) ? v : undefined;
function resumeTarget(b: Record<string, unknown> | undefined): { id: string; path?: string } | undefined {
	const byId = text(b?.id, /^[\w-]{1,100}$/), path = text(b?.path, /\.jsonl$/);
	if (byId) return { id: byId };
	const id = path && text(header(path).id, /^[\w-]{1,100}$/); // the id inside: a file can be named after another session
	return id ? { id, path } : undefined;
}
/** POST /api/resume: { all: true }, or one session by { id, name?, parent? } or { path }. */
export async function resumeRequest(b: Record<string, unknown> | undefined, stopped: ReturnType<typeof stoppedSessions>, resume: ReturnType<typeof resumer>): Promise<{ status: number; body: unknown }> {
	if (b?.all === true) {
		const ids = stopped.list().filter(r => !r.asleep).map(r => r.id);
		void quiet(() => stopped.all());
		return { status: 202, body: { started: true, ids } };
	}
	const target = resumeTarget(b);
	if (!target) return { status: 400, body: { error: "choose a saved session" } };
	const { id, path } = target;
	const was = stopped.last(id);
	const row = { id, name: text(b?.name, /^[^\0\n]{1,80}$/) ?? was?.name, parent: text(b?.parent, /^[\w-]{1,100}$/) ?? (was && (was.parent ?? "")) };
	const a = await stopped.begin(row, r => resume(r, path));
	return a.error ? { status: a.status, body: { error: a.error } } : { status: 202, body: { started: true, id } };
}
