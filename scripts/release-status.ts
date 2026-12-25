// The follower records what it actually evaluated. A replacement of the live link, even
// back to the same release after rollback, invalidates old gate and watch evidence.
import { lstatSync, readlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { kvGet, kvSet } from "../plugins/core/phidb.ts";
import { phiHome } from "../plugins/core/phi-home.ts";

type Candidate = { flip: string; sha: string; reason: string };
type Stability = "awaiting stability" | "stable" | "failed" | "unknown";

function current(home: string) {
	const link = join(home, "live");
	try {
		const stat = lstatSync(link, { bigint: true });
		const live = basename(readlinkSync(link));
		return { live, flip: `${live}:${stat.ino}:${stat.ctimeNs}` };
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		return { live: "", flip: "" };
	}
}

export function recordCandidate(home: string, live: string, sha: string, reason: string) {
	const now = current(home);
	if (now.live !== live) return false;
	const last = kvGet<Candidate | null>("release-candidate", null, home);
	// Don't log every small load fluctuation. Keep times and target changes intact.
	const kind = (s: string) => s.replace(/^load [\d.]+ over /, "load over ");
	if (last?.flip === now.flip && last.sha === sha && kind(last.reason) === kind(reason)) return false;
	kvSet("release-candidate", { flip: now.flip, sha, reason }, home);
	return true;
}

/** The end of a --follow check that did not crash: pi-x's health tells phi when this is over 30 min old. `building`: the first
 *  start of that candidate's build, which may take longer; a build that crashes at each retry must not keep `at` fresh. */
export function recordChecked(home: string, repo: string, building?: string) {
	if (building && kvGet<{ building?: string } | null>("release-checked", null, home)?.building === building) return;
	kvSet("release-checked", { at: Date.now(), repo, ...(building ? { building } : {}) }, home);
}

export function watchResult(home: string, sha: string, stability: Stability, expectedFlip?: string) {
	const { live, flip } = current(home);
	if (live !== sha || (expectedFlip && expectedFlip !== flip)) return;
	kvSet("release-watch", { flip, stability }, home);
	return flip;
}

export function releaseStatus(home = phiHome()) {
	const { live, flip } = current(home);
	const row = kvGet<Candidate | null>("release-candidate", null, home);
	const watch = kvGet<{ flip: string; stability: Stability } | null>("release-watch", null, home);
	const pending = row?.flip === flip && row.sha !== live ? row : null;
	return {
		live, candidate: pending?.sha ?? "", reason: pending?.reason ?? "",
		stability: watch?.flip === flip ? watch.stability : "unknown",
		held: kvGet("release-held", "", home), failed: kvGet("release-failed", "", home),
	};
}

/** Median of allOn - merged over the last 20 rows of kv release-merge-to-sessions (null = over, counted as the slowest);
 *  red over 180 s (milestone 2: merge to live in 3 min). median null = the median row never had all sessions on it. */
/** key: phi's row, or pi-x's `pix-merge-to-sessions` (same fields, written by pi-x's update). */
export function mergeToSessionsMedian(home = phiHome(), limit = 20, key = "release-merge-to-sessions") {
	const rows = kvGet<{ merged: number; allOn: number | null }[]>(key, [], home).slice(-limit);
	const d = rows.map(r => (r.allOn === null ? Infinity : r.allOn - r.merged)).sort((a, b) => a - b);
	if (!d.length) return { n: 0, median: null as number | null, red: false };
	const mid = d.length / 2, m = d.length % 2 ? d[Math.floor(mid)] : (d[mid - 1] + d[mid]) / 2;
	return { n: d.length, median: Number.isFinite(m) ? m : null, red: m > 180_000 };
}
