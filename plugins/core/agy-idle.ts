// phi-perf 12-20 (brook: "do all"): pi-agy-acp keeps its `antigravity acp` process (a parent and a --worker, ~150-230 MB
// together) up to 30 min after the last turn: its idle TTL is hard-coded (pi-agy-acp src/util.ts idleSessionTtlMs) and
// the package is not ours, so it is not patched. This ends a Pi's own idle agy process after AGY_IDLE_MS without a turn.
// pi-agy-acp handles the exit as a crash of an idle process: the next agy turn starts a fresh one and rebuilds its session
// from the history (checked 12-20: a reply after a kill came back normally). Only this Pi's children, only between turns.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { quiet, quietly } from "./stale.ts";

/** How long a Pi with no turn keeps its agy process. */
export const AGY_IDLE_MS = 5 * 60_000;

/** The pids of `antigravity acp` parents among `ps -A -o pid=,ppid=,args=` lines that are children of `parent`. */
export function agyChildren(ps: string, parent: number): number[] {
	return ps.split("\n").flatMap(line => {
		const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
		return m && Number(m[2]) === parent && /(^|\/)antigravity acp\b/.test(m[3]) && !/\s--worker\b/.test(m[3]) ? [Number(m[1])] : [];
	});
}

export interface AgyIdleDeps { now?: () => number; ps?: () => Promise<string>; kill?: (pid: number) => void; everyMs?: number; idleMs?: number; pid?: number }

/** Ends this Pi's agy processes once no turn ran for idleMs. Returns a stop function (tests). */
export function watchAgyIdle(pi: Pick<ExtensionAPI, "on">, d: AgyIdleDeps = {}): () => void {
	const now = d.now ?? Date.now, idleMs = d.idleMs ?? AGY_IDLE_MS, pid = d.pid ?? process.pid;
	const ps = d.ps ?? (() => new Promise<string>(ok => execFile("ps", ["-A", "-o", "pid=,ppid=,args="], { encoding: "utf8", timeout: 5000 }, quietly((_e: unknown, out: string) => ok(out ?? "")))));
	const kill = d.kill ?? ((p: number) => { try { process.kill(p, "SIGTERM"); } catch { /* gone */ } });
	let busy = false, lastTurn = now();
	pi.on("agent_start", () => { busy = true; lastTurn = now(); });
	pi.on("agent_settled", () => { busy = false; lastTurn = now(); });
	const timer = setInterval(quietly(() => {
		if (busy || now() - lastTurn < idleMs) return;
		void quiet(async () => { const out = await ps(); if (!busy && now() - lastTurn >= idleMs) for (const p of agyChildren(out, pid)) kill(p); });
	}), d.everyMs ?? 60_000);
	timer.unref?.();
	return () => clearInterval(timer);
}

// tools 12-20: off. Each /reload left the old watcher's timer running with stale state (its turn handlers gone), so it
// killed this Pi's agy mid-turn every minute. Back on only with one timer per process and a turn guard (follow-up).
export default function agyIdle(_pi: ExtensionAPI) { /* off */ }
