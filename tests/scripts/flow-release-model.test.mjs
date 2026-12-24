// @area relay/pins @speed commit
// brook 2026-12-09 (refactor phase 5): invariants of the blue/green release switch (docs/releases.md), model-based
// over the real decision (shouldSkip), the real flip and the real --rollback, on a scratch PHI_RELEASE_HOME:
//  S1 live always points at a release that passed its check (a failed check flips nothing);
//  S2 a red sha is checked once under --follow, never again until main moves;
//  S3 rollback sticks: after --rollback, --follow does not put the rolled-away sha back live (it waits for a new commit);
//  S4 live.previous is the last release whose 10-min watch passed, however many went live since (tools 2026-12-25: six flips in
//     33 min, most never finished their watch); the one live before while none has passed.
// brook 2026-12-15 (code audit item 12): "could rmSync of releases/<sha> after a failed check delete the dir live.previous
// points to, breaking rollback?"
//  S5 live and live.previous always point at existing dirs with .release-ok, whatever sequence of follow/manual runs,
//     failed checks and rollbacks.
// Counterexample found by this test (S5): follow c1, follow c3, then main reverted to c1 (or a manual `release.mjs c1`) reuses the kept folder; when its check failed
// (a flaky check, a broken machine) the folder was removed, so live.previous dangled and --rollback had nowhere to go.
// Fixed: dropFailed keeps a folder live or live.previous points at.
// Counterexample found by this test (S3): --rollback did not remember the sha it left, so the next --follow tick (2 min)
// saw origin/main != live, rebuilt from the kept folder and flipped it straight back. Fixed: kv release-held.
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, readlinkSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { check, fc } from "../helpers/props.mjs";
import { dropFailed, flip, previousFor, rollBackTo, shouldSkip } from "../../scripts/release.mjs";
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
function tick(home, sha, green, stable = false) {
	const live = join(home, "live"), prev = join(home, "live.previous"), cur = (() => { try { return readlinkSync(live); } catch { return undefined; } })();
	if (shouldSkip({ sha, live: cur ? basename(cur) : "", failed: kvGet("release-failed", "", home), follow: true, held: kvGet("release-held", "", home) })) return "skip";
	if (!green) { kvSet("release-failed", sha, home); return "red"; }
	const dir = join(home, "releases", sha); mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, ".release-ok"), "ok");
	if (cur) flip(prev, previousFor({ home, cur, dir, stable }, { kvGet, kvSet }));
	flip(live, dir);
	return "live";
}

test("S1 S2 S4: any sequence of main commits and red/green checks", () => {
	check(fc.property(fc.array(fc.record({ sha: fc.constantFrom("c1", "c2", "c3", "c4"), green: fc.boolean(), passes: fc.boolean(), ticks: fc.integer({ min: 1, max: 3 }) }), { minLength: 1, maxLength: 8 }), commits => {
		const home = mkdtempSync(join(tmpdir(), "rel-m-")), verdict = new Map(), checked = new Map();
		let live, previous, good, passed = false; // passed: the live release finished its watch
		for (const c of commits) {
			if (!verdict.has(c.sha)) verdict.set(c.sha, c.green);
			for (let i = 0; i < c.ticks; i++) {
				const r = tick(home, c.sha, verdict.get(c.sha), passed);
				if (r !== "skip") checked.set(c.sha, (checked.get(c.sha) ?? 0) + 1);
				if (r === "live") { if (passed) good = live; previous = good && good !== c.sha ? good : live; live = c.sha; passed = c.passes; }
			}
			if (live) assert.equal(basename(readlinkSync(join(home, "live"))), live);
			if (live) assert.ok(verdict.get(live), "S1 live passed its check");
			if (previous) assert.equal(basename(readlinkSync(join(home, "live.previous"))), previous, "S4");
		}
		// S2: a red sha is checked once per stretch of main sitting on it (main moving away and back may check it again).
		for (const [sha, n] of checked) if (!verdict.get(sha)) assert.ok(n <= commits.filter((c, i) => c.sha === sha && commits[i - 1]?.sha !== sha).length, `S2 ${sha} checked ${n}x`);
	}), 120);
});

/** One release.mjs run (follow or manual) as main() does it: skip, build (a folder with .release-ok is reused), check, and on
 *  a failed check the real dropFailed; or a --rollback. */
function run(home, step) {
	const live = join(home, "live"), prev = join(home, "live.previous"), target = l => { try { return readlinkSync(l); } catch { return undefined; } };
	const cur = target(live);
	if (step.kind === "rollback") {
		const p = target(prev);
		if (!p || !existsSync(p)) return;
		rollBackTo(home, p, { kvSet }); return;
	}
	const follow = step.kind === "follow";
	if (shouldSkip({ sha: step.sha, live: cur ? basename(cur) : "", failed: kvGet("release-failed", "", home), follow, held: kvGet("release-held", "", home) })) return;
	const dir = join(home, "releases", step.sha); mkdirSync(dir, { recursive: true });
	if (!step.green) { kvSet("release-failed", step.sha, home); dropFailed(dir, [live, prev]); return; }
	writeFileSync(join(dir, ".release-ok"), "ok");
	if (cur) flip(prev, previousFor({ home, cur, dir, stable: step.stable }, { kvGet, kvSet }));
	flip(live, dir);
}

test("S4: a release that was rolled back is never the next rollback target", () => {
	const home = mkdtempSync(join(tmpdir(), "rel-s4-")), prev = () => basename(readlinkSync(join(home, "live.previous")));
	tick(home, "a", true); tick(home, "b", true, true); assert.equal(prev(), "a");
	tick(home, "c", true); assert.equal(prev(), "a", "b never finished its watch");
	rollBackTo(home, readlinkSync(join(home, "live.previous")), { kvSet }); assert.equal(basename(readlinkSync(join(home, "live"))), "a");
	tick(home, "d", true); assert.equal(prev(), "a", "not c, which was rolled back");
	// d passes its watch and is then rolled back by hand: a again.
	kvSet("release-good", "d", home); rollBackTo(home, join(home, "releases/a"), { kvSet });
	tick(home, "e", true); assert.equal(prev(), "a", "not d");
});

test("S5: live and live.previous always point at checked dirs, whatever runs, failed checks and rollbacks", () => {
	const step = fc.oneof(
		fc.record({ kind: fc.constantFrom("follow", "manual"), sha: fc.constantFrom("c1", "c2", "c3"), green: fc.boolean(), stable: fc.boolean() }),
		fc.constant({ kind: "rollback" }));
	check(fc.property(fc.array(step, { minLength: 1, maxLength: 12 }), steps => {
		const home = mkdtempSync(join(tmpdir(), "rel-s5-"));
		for (const s of steps) {
			run(home, s);
			for (const l of ["live", "live.previous"]) {
				let t; try { t = readlinkSync(join(home, l)); } catch { continue; }
				assert.ok(existsSync(join(t, ".release-ok")), `S5 ${l} -> ${basename(t)} has no .release-ok after ${JSON.stringify(s)}`);
			}
		}
	}), 200);
});
