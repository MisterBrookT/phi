// @area relay/pins @speed commit
// brook 2026-12-09 (refactor phase 5): invariants of the blue/green release switch (docs/releases.md), model-based
// over the real decision (shouldSkip), the real flip and the real --rollback, on a scratch PHI_RELEASE_HOME:
//  S1 live always points at a release that passed its check (a failed check flips nothing);
//  S2 a red sha is checked once under --follow, never again until main moves;
//  S3 rollback sticks: after --rollback, --follow does not put the rolled-away sha back live (it waits for a new commit);
//  S4 live.previous is the last release whose 10-min watch passed, however many went live since (tools 2026-12-25: six flips in
//     33 min, most never finished their watch); the one live before while none has passed.
//  S6 a release that was rolled back is never a rollback target again, unless it went live again by hand and passed its watch;
//     a rollback with no other target is refused, and a rollback never marks its target as passed (tools 2026-12-25: a second
//     --rollback returned to the bad release and recorded it as good).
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
import { dropFailed, flip, previousFor, rollBackTo, setPrevious, shouldSkip } from "../../scripts/release.mjs";
import { kvGet, kvSet } from "../../plugins/core/phidb.ts";

const script = new URL("../../scripts/release.mjs", import.meta.url).pathname;

test("S3: after --rollback, --follow leaves the rolled-away sha alone", () => {
	const home = mkdtempSync(join(tmpdir(), "rel-rb-")), rel = join(home, "releases");
	for (const s of ["aaa", "bbb"]) mkdirSync(join(rel, s), { recursive: true });
	symlinkSync(join(rel, "bbb"), join(home, "live")); symlinkSync(join(rel, "aaa"), join(home, "live.previous"));
	const r = spawnSync(process.execPath, [script, "--rollback"], { env: { ...process.env, PHI_RELEASE_HOME: home }, encoding: "utf8" });
	assert.equal(r.status, 0, r.stderr);
	assert.equal(basename(readlinkSync(join(home, "live"))), "aaa");
	assert.throws(() => readlinkSync(join(home, "live.previous")), "bbb is no rollback target");
	// origin/main is still bbb on the next tick:
	assert.notEqual(shouldSkip({ sha: "bbb", live: "aaa", failed: kvGet("release-failed", "", home), follow: true, held: kvGet("release-held", "", home) }), "", "follow must not undo the rollback");
});

/** The --follow tick as release.mjs runs it, with the build+check replaced by the model's verdict for that sha. */
function tick(home, sha, green, stable = false) {
	const live = join(home, "live"), cur = (() => { try { return readlinkSync(live); } catch { return undefined; } })();
	if (shouldSkip({ sha, live: cur ? basename(cur) : "", failed: kvGet("release-failed", "", home), follow: true, held: kvGet("release-held", "", home) })) return "skip";
	if (!green) { kvSet("release-failed", sha, home); return "red"; }
	const dir = join(home, "releases", sha); mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, ".release-ok"), "ok");
	if (cur) setPrevious(home, previousFor({ home, cur, dir, stable }, { kvGet, kvSet }));
	flip(live, dir);
	return "live";
}

test("S1 S2 S4: any sequence of main commits and red/green checks", () => {
	check(fc.property(fc.array(fc.record({ sha: fc.constantFrom("c1", "c2", "c3", "c4"), green: fc.boolean(), passes: fc.boolean(), ticks: fc.integer({ min: 1, max: 3 }) }), { minLength: 1, maxLength: 8 }), commits => {
		const home = mkdtempSync(join(tmpdir(), "rel-m-")), verdict = new Map(), checked = new Map();
		let live, previous, good = [], passed = false; // passed: the live release finished its watch
		for (const c of commits) {
			if (!verdict.has(c.sha)) verdict.set(c.sha, c.green);
			for (let i = 0; i < c.ticks; i++) {
				const r = tick(home, c.sha, verdict.get(c.sha), passed);
				if (r !== "skip") checked.set(c.sha, (checked.get(c.sha) ?? 0) + 1);
				if (r === "live") { if (passed) good = [live, ...good.filter(g => g !== live)]; previous = good.find(g => g !== c.sha) ?? live; live = c.sha; passed = c.passes; }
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
		return rollBackTo(home, target(prev), { kvGet, kvSet }) ? "refused" : "rolled back";
	}
	const follow = step.kind === "follow";
	if (shouldSkip({ sha: step.sha, live: cur ? basename(cur) : "", failed: kvGet("release-failed", "", home), follow, held: kvGet("release-held", "", home) })) return;
	const dir = join(home, "releases", step.sha); mkdirSync(dir, { recursive: true });
	if (!step.green) { kvSet("release-failed", step.sha, home); dropFailed(dir, [live, prev]); return; }
	writeFileSync(join(dir, ".release-ok"), "ok");
	if (cur) setPrevious(home, previousFor({ home, cur, dir, stable: step.stable }, { kvGet, kvSet }));
	flip(live, dir);
	return "live";
}

const kv = { kvGet, kvSet }, at = (home, l) => { try { return basename(readlinkSync(join(home, l))); } catch { return ""; } };
const back = home => { let to; try { to = readlinkSync(join(home, "live.previous")); } catch {} return rollBackTo(home, to, kv); };
test("S6: rolling back twice never returns to the bad release, and a new release does not make it the target", () => {
	const home = mkdtempSync(join(tmpdir(), "rel-s6-"));
	tick(home, "a", true); tick(home, "b", true); // neither finished its watch
	assert.equal(back(home), ""); assert.equal(at(home, "live"), "a");
	assert.deepEqual(kvGet("release-good", [], home), [], "a rollback does not make its target known good");
	assert.match(back(home), /no previous release/, "the second one is refused");
	assert.equal(at(home, "live"), "a"); assert.equal(at(home, "live.previous"), "");
	tick(home, "c", true); assert.equal(at(home, "live.previous"), "a");
	assert.equal(back(home), ""); assert.equal(at(home, "live"), "a");
	assert.deepEqual([kvGet("release-good", [], home), kvGet("release-bad", [], home)], [[], ["c", "b"]]);
	assert.match(rollBackTo(home, join(home, "releases/b"), kv), /itself rolled back/, "nor when asked for by name");
});
test("S6: with two releases that passed, a second rollback goes to the older one", () => {
	const home = mkdtempSync(join(tmpdir(), "rel-s6b-"));
	tick(home, "a", true); tick(home, "b", true, true); tick(home, "c", true, true);
	assert.equal(back(home), ""); assert.equal(at(home, "live"), "b"); assert.equal(at(home, "live.previous"), "a");
	assert.equal(back(home), ""); assert.equal(at(home, "live"), "a"); assert.equal(at(home, "live.previous"), "");
});
test("S6: a release rolled back before 12-25 (only release-held says so) is no target either", () => {
	const home = mkdtempSync(join(tmpdir(), "rel-s6c-"));
	tick(home, "a", true); tick(home, "b", true); kvSet("release-held", "a", home);
	assert.match(back(home), /itself rolled back/); assert.equal(at(home, "live"), "b");
});

test("S5 S6: live and live.previous always point at checked dirs, never back at a bad one, whatever runs, failed checks and rollbacks", () => {
	const step = fc.oneof(
		fc.record({ kind: fc.constantFrom("follow", "manual"), sha: fc.constantFrom("c1", "c2", "c3"), green: fc.boolean(), stable: fc.boolean() }),
		fc.constant({ kind: "rollback" }));
	check(fc.property(fc.array(step, { minLength: 1, maxLength: 12 }), steps => {
		const home = mkdtempSync(join(tmpdir(), "rel-s5-"));
		const bad = new Set(), good = new Set();
		for (const s of steps) {
			const was = at(home, "live"), r = run(home, s);
			if (r === "live" && was && s.stable) { good.add(was); bad.delete(was); }
			if (r === "rolled back") { assert.ok(!bad.has(at(home, "live")), `S6 back to a bad one after ${JSON.stringify(s)}`); bad.add(was); }
			assert.ok(!bad.has(at(home, "live.previous")), `S6 the target is a bad one after ${JSON.stringify(s)}`);
			for (const n of kvGet("release-good", [], home)) assert.ok(good.has(n), `S6 ${n} never passed its watch`);
			for (const l of ["live", "live.previous"]) {
				let t; try { t = readlinkSync(join(home, l)); } catch { continue; }
				assert.ok(existsSync(join(t, ".release-ok")), `S5 ${l} -> ${basename(t)} has no .release-ok after ${JSON.stringify(s)}`);
			}
		}
	}), 200);
});
