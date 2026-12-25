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
