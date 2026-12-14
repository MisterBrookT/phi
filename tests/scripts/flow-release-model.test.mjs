// @area relay/pins @speed commit
// brook 2026-12-09 (refactor phase 5): invariants of the blue/green release switch (docs/releases.md), model-based
// over the real decision (shouldSkip), the real flip and the real --rollback, on a scratch PHI_RELEASE_HOME:
//  S1 live always points at a release that passed its check (a failed check flips nothing);
//  S2 a red sha is checked once under --follow, never again until main moves;
//  S3 rollback sticks: after --rollback, --follow does not put the rolled-away sha back live (it waits for a new commit);
//  S4 live.previous is the release that was live before the last flip.
// Counterexample found by this test (S3): --rollback did not remember the sha it left, so the next --follow tick (2 min)
// saw origin/main != live, rebuilt from the kept folder and flipped it straight back. Fixed: kv release-held.
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readlinkSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { check, fc } from "../helpers/props.mjs";
import { flip, shouldSkip } from "../../scripts/release.mjs";
import { kvGet, kvSet } from "../../plugins/core/phidb.ts";

const script = new URL("../../scripts/release.mjs", import.meta.url).pathname;

test("S3: after --rollback, --follow leaves the rolled-away sha alone", () => {
	const home = mkdtempSync(join(tmpdir(), "rel-rb-")), rel = join(home, "releases");
	for (const s of ["aaa", "bbb"]) mkdirSync(join(rel, s), { recursive: true });
	symlinkSync(join(rel, "bbb"), join(home, "live")); symlinkSync(join(rel, "aaa"), join(home, "live.previous"));
	const r = spawnSync(process.execPath, [script, "--rollback"], { env: { ...process.env, PHI_RELEASE_HOME: home }, encoding: "utf8" });
	assert.equal(r.status, 0, r.stderr);
	assert.equal(basename(readlinkSync(join(home, "live"))), "aaa");
	assert.equal(basename(readlinkSync(join(home, "live.previous"))), "bbb");
	// origin/main is still bbb on the next tick:
	assert.notEqual(shouldSkip({ sha: "bbb", live: "aaa", failed: kvGet("release-failed", "", home), follow: true, held: kvGet("release-held", "", home) }), "", "follow must not undo the rollback");
});

/** The --follow tick as release.mjs runs it, with the build+check replaced by the model's verdict for that sha. */
function tick(home, sha, green) {
	const live = join(home, "live"), prev = join(home, "live.previous"), cur = (() => { try { return readlinkSync(live); } catch { return undefined; } })();
	if (shouldSkip({ sha, live: cur ? basename(cur) : "", failed: kvGet("release-failed", "", home), follow: true, held: kvGet("release-held", "", home) })) return "skip";
	if (!green) { kvSet("release-failed", sha, home); return "red"; }
	const dir = join(home, "releases", sha); mkdirSync(dir, { recursive: true });
	if (cur) flip(prev, cur);
	flip(live, dir);
	return "live";
}

test("S1 S2 S4: any sequence of main commits and red/green checks", () => {
	check(fc.property(fc.array(fc.record({ sha: fc.constantFrom("c1", "c2", "c3", "c4"), green: fc.boolean(), ticks: fc.integer({ min: 1, max: 3 }) }), { minLength: 1, maxLength: 8 }), commits => {
		const home = mkdtempSync(join(tmpdir(), "rel-m-")), verdict = new Map(), checked = new Map();
		let live, previous;
		for (const c of commits) {
			if (!verdict.has(c.sha)) verdict.set(c.sha, c.green);
			for (let i = 0; i < c.ticks; i++) {
				const r = tick(home, c.sha, verdict.get(c.sha));
				if (r !== "skip") checked.set(c.sha, (checked.get(c.sha) ?? 0) + 1);
				if (r === "live") { previous = live; live = c.sha; }
			}
			if (live) assert.equal(basename(readlinkSync(join(home, "live"))), live);
			if (live) assert.ok(verdict.get(live), "S1 live passed its check");
			if (previous) assert.equal(basename(readlinkSync(join(home, "live.previous"))), previous, "S4");
		}
		// S2: a red sha is checked once per stretch of main sitting on it (main moving away and back may check it again).
		for (const [sha, n] of checked) if (!verdict.get(sha)) assert.ok(n <= commits.filter((c, i) => c.sha === sha && commits[i - 1]?.sha !== sha).length, `S2 ${sha} checked ${n}x`);
	}), 120);
});
