// phi-perf 12-20 (brook: "do all"): pi-agy-acp keeps its `antigravity acp` process (a parent and a --worker, ~150-230 MB
// together) up to 30 min after the last turn: its idle TTL is hard-coded (pi-agy-acp src/util.ts idleSessionTtlMs) and
// the package is not ours, so it is not patched. This ends a Pi's own idle agy process after AGY_IDLE_MS without a turn.
// pi-agy-acp handles the exit as a crash of an idle process: the next agy turn starts a fresh one and rebuilds its session
// from the history (checked 12-20: a reply after a kill came back normally). Only this Pi's children, only between turns.
//
// tools 12-20 (desk lost Neon turns): the first version kept its turn state in the plugin instance and its timer unnamed,
// so each /reload left an old timer whose state never saw a turn again: 5 min later it killed agy every minute, mid-turn
// included. Now: one timer per process (single-timer.ts, a reload replaces it), the turn state per process on globalThis
// (every loaded copy writes the same record), and no kill while a turn runs or within GRACE_MS after one ends.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { singleInterval } from "./single-timer.ts";
import { quiet, quietly } from "./stale.ts";

/** How long a Pi with no turn keeps its agy process. */
export const AGY_IDLE_MS = 5 * 60_000;
/** After a turn ends, no kill for this long (a follow-up turn, a queued message, a tool-result round trip). */
export const GRACE_MS = 60_000;
const TIMER = "agy-idle";

/** The pids of `antigravity acp` parents among `ps -A -o pid=,ppid=,args=` lines that are children of `parent`. */
export function agyChildren(ps: string, parent: number): number[] {
	return ps.split("\n").flatMap(line => {
		const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
		return m && Number(m[2]) === parent && /(^|\/)antigravity acp\b/.test(m[3]) && !/\s--worker\b/.test(m[3]) ? [Number(m[1])] : [];
	});
}

/** This process's turn state, shared by every loaded copy of this module (a reload loads a new copy). */
interface TurnState { turns: number; lastTurn: number }
const g = globalThis as typeof globalThis & { __phiAgyTurns?: TurnState };
export const turnState = (now = Date.now): TurnState => (g.__phiAgyTurns ??= { turns: 0, lastTurn: now() });

export interface AgyIdleDeps { now?: () => number; ps?: () => Promise<string>; kill?: (pid: number) => void; everyMs?: number; idleMs?: number; pid?: number; state?: TurnState }

/** May this Pi's agy go now? No turn running, and none ended or started within idleMs (and GRACE_MS). */
export const idleNow = (s: TurnState, t: number, idleMs: number) => s.turns <= 0 && t - s.lastTurn >= Math.max(idleMs, GRACE_MS);

/** Ends this Pi's agy processes once no turn ran for idleMs. One timer per process: a reload's call replaces it. */
export function watchAgyIdle(pi: Pick<ExtensionAPI, "on">, d: AgyIdleDeps = {}): void {
	const now = d.now ?? Date.now, idleMs = d.idleMs ?? AGY_IDLE_MS, pid = d.pid ?? process.pid, s = d.state ?? turnState(now);
	const ps = d.ps ?? (() => new Promise<string>(ok => execFile("ps", ["-A", "-o", "pid=,ppid=,args="], { encoding: "utf8", timeout: 5000 }, quietly((_e: unknown, out: string) => ok(out ?? "")))));
	const kill = d.kill ?? ((p: number) => { try { process.kill(p, "SIGTERM"); } catch { /* gone */ } });
	// A reload mid-turn: the old copy's agent_settled never comes, the new copy sees no agent_start. Start from "a turn
	// just ended": no kill for idleMs after any load.
	s.turns = 0; s.lastTurn = now();
	pi.on("agent_start", () => { s.turns = 1; s.lastTurn = now(); });
	pi.on("agent_settled", () => { s.turns = 0; s.lastTurn = now(); });
	singleInterval(TIMER, () => {
		if (!idleNow(s, now(), idleMs)) return;
		void quiet(async () => { const out = await ps(); if (idleNow(s, now(), idleMs)) for (const p of agyChildren(out, pid)) kill(p); });
	}, d.everyMs ?? 60_000);
}

export default function agyIdle(pi: ExtensionAPI) { watchAgyIdle(pi); }
