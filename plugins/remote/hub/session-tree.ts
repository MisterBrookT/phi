// brook 12-19 (hub-stability): "never drop live sessions; keep the parent tree and order across stalls, /reload and hub
// restarts". The hub's session list as a tree that outlives stalls and hub processes:
//   - a session is dropped only when its Pi pid is dead (or it unregisters); one quiet past staleMs with its pid alive stays,
//     `stale: true`, in place. A session that never sent a pid keeps the old rule (dropped after staleMs).
//   - the tree (id, name, parent, role, run, cwd, pid, createdAt) lives in phi.db kv "hub-sessions", written when it changes;
//     a restarted hub starts with the rows whose pid lives, stale until their Pi PUTs.
//   - a /reload under a new id in the same pid takes the old row's place and createdAt (the list's order).
// Tests: tests/remote/hub/flow-hub-churn.test.mjs.
import { kvGet, kvSet } from "../../core/phidb.ts";
import { sessionParents } from "./session-parents.ts";
import { quiet } from "../../core/stale.ts";
import { pidAlive, type OpenSession } from "../../core/launch-guard.ts";
import type { StoppedRow } from "./stopped.ts";

/** What the tree needs of a hub row. */
export interface TreeRow { id: string; name: string; named?: boolean; parent?: string; role?: string; run?: string; cwd: string; pid?: number; createdAt: number; seenAt: number; stale?: boolean; restored?: boolean; waiter?: unknown }
type Saved = { id: string; name: string; named?: boolean; parent?: string; role?: string; run?: string; cwd: string; pid: number; createdAt: number; started?: string; stopped?: number };
const KEY = "hub-sessions";
/** A restored row whose Pi never PUTs again within this long is dropped (after a reboot its pid may be another process). */
const RESTORE_GRACE_MS = 10 * 60_000;

const savedRow = (s: TreeRow): Saved => ({ id: s.id, name: s.name, ...(s.named ? { named: true } : {}), ...(s.parent ? { parent: s.parent } : {}), ...(s.role ? { role: s.role } : {}), ...(s.run ? { run: s.run } : {}), cwd: s.cwd, pid: s.pid!, createdAt: s.createdAt });

/** `stopped`: the hub's stopped sessions, saved with the tree; `started`: when a live row's process began (stopped.ts). */
export function sessionTree<R extends TreeRow>(sessions: Map<string, R>, phiHome: string | undefined, staleMs: number, more: { stopped?: () => StoppedRow[]; started?: (id: string) => string | undefined; startOf?: (pid: number) => string | undefined } = {}) {
	let saved = "";
	return {
		/** Save the tree when it changed (no phiHome: a test hub, memory only). */
		persist() {
			if (!phiHome) return;
			const rows = [...[...sessions.values()].filter(s => pidAlive(s.pid)).map(s => ({ ...savedRow(s), started: more.started?.(s.id) })), ...more.stopped?.() ?? []], json = JSON.stringify(rows);
			if (json !== saved) { saved = json; quiet(() => kvSet(KEY, rows, phiHome)); }
		},
		/** The rows an earlier hub saved whose process still lives, made into hub rows by `make`; -> the rest, which stopped. */
		restore(make: (r: Saved, now: number) => R): StoppedRow[] {
			const rows = phiHome ? quiet(() => kvGet<Saved[]>(KEY, [], phiHome)) ?? [] : [];
			const now = Date.now(), gone: StoppedRow[] = [];
			for (const r of Array.isArray(rows) ? rows : []) {
				if (!r || typeof r.id !== "string" || sessions.has(r.id)) continue;
				// A pid alone is not proof: after a Mac restart it can be another process.
				const same = !r.stopped && pidAlive(r.pid) && (!r.started || !more.startOf || more.startOf(r.pid) === r.started);
				if (same) sessions.set(r.id, { ...make(r, now), stale: true, restored: true }); else if (!r.run) gone.push({ ...r, stopped: r.stopped ?? now });
			}
			return gone;
		},
		/** One sweep: "drop" a gone session, "stale" a quiet live one (newly), else nothing. */
		check(s: R, now = Date.now()): "drop" | "stale" | undefined {
			const quietFor = now - s.seenAt;
			if (s.pid ? !pidAlive(s.pid) || (s.restored && quietFor > RESTORE_GRACE_MS) : quietFor > staleMs) return "drop";
			if (quietFor > staleMs && !s.stale) { s.stale = true; return "stale"; }
			return undefined;
		},
		/** The live row a new id in the same pid continues (a /reload of a Pi with no session file). */
		reloadOf(id: string, pid: unknown): R | undefined {
			const n = Number(pid);
			return Number.isInteger(n) && n > 0 && !sessions.has(id) ? [...sessions.values()].find(s => s.pid === n && s.id !== id) : undefined;
		},
		/** Put `next` where `was` sat (the Map's order is the board's order); the caller forgets `was` first. */
		replace(was: string, next: R) {
			const rows = [...sessions.entries()].map(([k, v]): [string, R] => k === was ? [next.id, next] : [k, v]);
			sessions.clear();
			for (const [k, v] of rows) sessions.set(k, v);
		},
	};
}

type OpenRow = Pick<TreeRow, "id" | "name" | "parent" | "role" | "run" | "cwd"> & { helpers?: { running: boolean; agent: string; task: string }[]; jobList?: { state: string; label: string; command: string }[] };
const ALIVE_MS = 60_000;
/** Tells `on` the open sessions when they changed, and once a minute as a sign of life: what a Mac restart reopens
 *  (mac/reopen.ts). A helper is not one of them: its lead is told that it was cut, like a job. */
export function openSessionsRecorder(sessions: Map<string, OpenRow>, phiHome: string | undefined, on?: (open: OpenSession[]) => void) {
	let last = "", at = 0;
	const cut = (s: OpenRow) => [...(s.jobList ?? []).filter(j => j.state === "running").map(j => j.command.replace(/\s+/g, " ").slice(0, 160)),
		...(s.helpers ?? []).filter(h => h.running).map(h => `subagent ${h.agent}: ${h.task.slice(0, 80)}`)];
	return () => {
		if (!on) return;
		const moved = (phiHome ? quiet(() => sessionParents(phiHome).parents) : undefined) ?? {}; // a lead changed on the board
		const open = [...sessions.values()].filter(s => !s.run).map((s): OpenSession => ({ id: s.id, name: s.name, parent: (moved[s.id] ?? s.parent) || undefined, role: s.role, cwd: s.cwd, jobs: cut(s) }));
		const key = JSON.stringify(open);
		if (key === last && Date.now() - at < ALIVE_MS) return;
		last = key; at = Date.now(); on(open);
	};
}
