// Stopped sessions (tools 2026-12-24): the tmux server died and 14 sessions left the sidebar, because a Pi ended by a signal
// unregisters just like one brook closes. Rule: only a close marked as on purpose removes a row; any other end keeps it here,
// as `stopped`, until it is brought back or removed. The hub owns this list and the one way to bring a session back.
import { execFile, execFileSync } from "node:child_process";
import { quietly } from "../../core/stale.ts";
import { tmuxServer } from "../../core/tmux-server.ts";
import { pidAlive } from "./session-tree.ts";

export interface StoppedRow { id: string; name: string; named?: boolean; parent?: string; role?: string; run?: string; cwd: string; pid?: number; started?: string; createdAt: number; stopped: number }
type Ended = Omit<StoppedRow, "stopped">;
export type Launch = (row: { id: string; name?: string; parent?: string }) => Promise<void>;
export type Answer = { status: number; error?: string };

const PS = ["-o", "lstart=", "-p"];
/** When a pid's process started, or undefined when it is gone. With the pid it names one process: pids are reused. */
export function startOf(pid: number | undefined): string | undefined {
	if (!pidAlive(pid)) return undefined;
	try { return execFileSync("ps", [...PS, String(pid)], { encoding: "utf8", timeout: 2000 }).trim() || undefined; } catch { return undefined; }
}
/** The same, without blocking the hub. */
export const startLater = (pid: number) => new Promise<string | undefined>(ok => execFile("ps", [...PS, String(pid)], { timeout: 5000 }, quietly((e, out) => ok(e ? undefined : String(out).trim() || undefined))));

/** The start commands of every pane on Phi's tmux server; [] when no server runs. Throws when tmux gives no clear answer. */
export const paneCommands = () => new Promise<string[]>((ok, bad) => execFile("tmux", ["-N", ...tmuxServer(), "list-panes", "-a", "-F", "#{pane_start_command}"], { timeout: 5000 }, quietly((e, out, err) => {
	if (!e) return ok(String(out).split("\n").filter(Boolean));
	if (/no server running|No such file or directory|Connection refused/.test(String(err))) return ok([]);
	bad(new Error("tmux did not answer"));
})));

export interface StoppedDeps {
	/** Is this id registered now? */
	live: (id: string) => boolean;
	launch: Launch;
	changed: () => void;
	panes?: () => Promise<string[]>;
	startOf?: (pid: number | undefined) => string | undefined;
	/** How long a started session may take to register. */
	registerMs?: number; pollMs?: number;
}

export function stoppedSessions(d: StoppedDeps) {
	const rows = new Map<string, StoppedRow>(), leaving = new Map<string, Ended>(), starting = new Set<string>();
	const start = d.startOf ?? startOf, panes = d.panes ?? paneCommands;
	/** Its own process still runs. An unknown start time counts as the same process: refusing is safer than a second Pi. */
	const running = (r: Ended) => { const now = start(r.pid); return now !== undefined && (!r.started || r.started === now); };
	const add = (r: Ended) => { leaving.delete(r.id); rows.set(r.id, { ...r, stopped: Date.now() }); };

	/** Why `id` may not start now, or undefined. */
	const refusal = async (id: string): Promise<string | undefined> => {
		const known = rows.get(id) ?? leaving.get(id);
		if (d.live(id) || (known && running(known))) return "this session is still running";
		let list: string[];
		try { list = await panes(); } catch { return "tmux did not answer, so a second Pi cannot be ruled out"; }
		return list.some(c => c.split(/[^\w-]+/).some(w => w === id || w.endsWith(`_${id}`))) ? "this session already runs in tmux" : undefined;
	};
	const registered = async (id: string) => {
		for (const end = Date.now() + (d.registerMs ?? 60_000); Date.now() < end; await new Promise(r => setTimeout(r, d.pollMs ?? 250))) if (d.live(id)) return true;
		return d.live(id);
	};
	/** Start `id` once. The claim is taken before anything slow, and held until the session registers or runs out of time. */
	const begin = async (row: { id: string; name?: string; parent?: string }, launch: Launch): Promise<Answer & { up?: Promise<boolean> }> => {
		if (starting.has(row.id)) return { status: 409, error: "this session is already starting" };
		starting.add(row.id);
		const release = () => { starting.delete(row.id); d.changed(); };
		try {
			const no = await refusal(row.id);
			if (no) { release(); return { status: 409, error: no }; }
			d.changed();
			await launch(row);
		} catch (e) { release(); return { status: 500, error: `Could not start Pi: ${(e as Error)?.message ?? e}` }; }
		return { status: 202, up: registered(row.id).finally(release) };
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
			rows.delete(id); leaving.delete(id);
			for (const r of leaving.values()) if (pid && r.pid === pid) leaving.delete(r.id);
		},
		/** True when a leaving session's process is gone, so the list changed. */
		sweep() { let n = 0; for (const r of [...leaving.values()]) if (!running(r)) { add(r); n++; } return n > 0; },
		restore(saved: StoppedRow[]) { for (const r of saved) if (!d.live(r.id)) rows.set(r.id, r); },
		/** What to save: a leaving session too, or a hub that restarts right now would forget it. */
		saved: (): StoppedRow[] => [...rows.values(), ...[...leaving.values()].map(r => ({ ...r, stopped: Date.now() }))],
		list: () => [...rows.values()].sort((a, b) => b.createdAt - a.createdAt).map(r => ({ ...r, ...(starting.has(r.id) ? { starting: true } : {}) })),
		has: (id: string) => rows.has(id),
		remove(id: string): Answer {
			if (starting.has(id)) return { status: 409, error: "this session is starting" };
			if (!rows.delete(id)) return { status: 404, error: "no such stopped session" };
			d.changed(); return { status: 200 };
		},
		begin,
		/** Every stopped session, one at a time; a failed one is named and the rest go on. */
		async all(): Promise<{ back: string[]; failed: { id: string; name: string; error: string }[] }> {
			const back: string[] = [], failed: { id: string; name: string; error: string }[] = [];
			for (const r of [...rows.values()].sort((a, b) => a.createdAt - b.createdAt)) {
				if (!rows.has(r.id)) continue; // removed or brought back meanwhile
				const a = await begin(r, d.launch), up = a.up && await a.up;
				if (up) back.push(r.id); else failed.push({ id: r.id, name: r.name, error: a.error ?? "it did not come up in time" });
			}
			return { back, failed };
		},
	};
}
