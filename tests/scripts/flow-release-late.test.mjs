// @area tools @speed pr
// @passes-on-base 2027-01-02 only its scratch release moved to tests/helpers/release-rig.mjs, shared with flow-release-refusal-told
// tools 2026-12-24: in one night three pairs were refused with "over 60 s" while every finished step was ok. A check that
// only runs out of time is no verdict: the same pair is retried later on a quiet machine, from the third time every hour; a step
// that failed refuses at once. The real release.mjs runs here in a scratch home; only the checks are stand-ins.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { kvGet, kvSet } from "../../plugins/core/phidb.ts";
import { isTimeout, LATE } from "../../scripts/release-check.mjs";
import { CHECK_TRIES, lateCheckStep, lateCheckWait, slowestStep } from "../../scripts/release.mjs";
import { releaseRig } from "../helpers/release-rig.mjs";

test("only a wait that ran out counts as a timeout", () => {
	for (const why of ["the phone page lists the session: page.waitForSelector: Timeout 15000ms exceeded.", "a phone prompt is answered: timed out: the answer on the hub", "pi starts on the live release: timed out after 60 s: session start (step took 60.0 s)"]) assert.ok(isTimeout(why), why);
	for (const why of ["the phone page lists the session: page error: x is not defined", "a phone prompt is answered: prompt HTTP 500", "every extension that loaded before is still loaded: tools gone after the upgrade: job"]) assert.ok(!isTimeout(why), why);
});

test("a late check waits 5 min, 10 min, then an hour each time, for a quiet machine; the third timeout is told once; a new pair starts over", () => {
	let row = null; const waits = [], told = [];
	for (let i = 1; i <= 5; i++) { const step = lateCheckStep(row, "pair", 1000); row = step.row; waits.push((row.next - 1000) / 60_000); told.push(step.tell); }
	assert.deepEqual(waits, [5, 10, 60, 60, 60]); assert.deepEqual(told, [false, false, true, false, false]);
	const quiet = { load: 1, cpus: 10 };
	assert.match(lateCheckWait(row, "pair", { now: row.next - 1, ...quiet }), /^waiting, next try at \d\d:\d\d /);
	assert.match(lateCheckWait(row, "pair", { now: row.next, load: 9, cpus: 10 }), /^waiting, next try on a quiet machine/);
	assert.equal(lateCheckWait(row, "pair", { now: row.next, ...quiet }), "");
	assert.equal(lateCheckWait(row, "other", { now: 0, load: 99, cpus: 1 }), "");
	assert.equal(lateCheckStep(row, "other", 0).row.tries, 1);
});

test("the slowest step is named, finished or not", () => {
	const out = "[release-check] ok   hub stays up (48.4 s)\n[release-check] ok   hub starts (0.6 s)\n";
	assert.equal(slowestStep(`${out}[release-check] FAIL: over 60 s: Pi session starts (14.4 s, not finished)`), "hub stays up (48.4 s)");
	assert.equal(slowestStep(`${out}[release-check] FAIL: over 60 s: Pi session starts (50.1 s, not finished), page (2.0 s, not finished)`), "Pi session starts (50.1 s)");
	assert.equal(slowestStep("[upgrade-check] FAIL pi starts: timed out after 60 s: session start (step took 60.0 s)"), "pi starts (60.0 s)");
	assert.equal(slowestStep("nothing"), "");
});

test("a timeout is retried with the same build, hourly after the third; a failed step is refused, also after timeouts; scratch runs touch nothing shared", t => {
	const r = releaseRig(t), first = r.id(), kv = k => kvGet(k, null, r.home);
	let o = r.run(0); assert.equal(r.live(), first, o.out);
	assert.ok(existsSync(join(r.bin, "phi-hub-0000000000000000")), "a scratch release never prunes the shared binaries");
	assert.ok(!existsSync(join(r.home, "../deployed")), "a scratch release never deploys the relay");
	r.commit(r.pkg, { a: "1" });
	o = r.run(LATE); assert.equal(o.code, 0, o.out); assert.match(o.out, /ran out of time \(try 1\)/); assert.match(r.status(), /waiting, next try at/);
	kvSet("release-checked", { at: 0 }, r.home);
	o = r.run(0); assert.doesNotMatch(o.out, /building/, "it waits before the retry"); assert.equal(r.live(), first);
	assert.ok(kv("release-checked").at > 0, "a waiting pair still counts as a finished check, so 'release checks stopped' stays quiet");
	const mark = join(r.home, "releases", r.id(), "mark"); writeFileSync(mark, "");
	for (let i = 2; i <= CHECK_TRIES + 1; i++) {
		r.due(); o = r.run(LATE); assert.equal(o.code, 0, o.out); assert.match(o.out, new RegExp(`reusing the finished build[\\s\\S]*try ${i}\\)`)); assert.ok(existsSync(mark), "not built again");
		if (i < CHECK_TRIES) assert.equal(kv("release-refusal"), null);
	}
	const told = kv("release-refusal"); assert.equal(told.late, true); assert.match(told.why, /ran out of time 3 times/, "said at the third timeout, not again at the fourth");
	assert.match(r.status(), /waiting, next try at/); assert.doesNotMatch(r.status(), /refused/);
	r.due(); o = r.run(1); assert.equal(o.code, 1); assert.match(o.out, /refused: .*step x: broken/, "a real failure after timeouts refuses");
	assert.equal(kv("release-refusal").late, undefined); assert.ok(!existsSync(mark));
	o = r.run(0); assert.doesNotMatch(o.out, /building/, "a refused pair is not retried"); assert.equal(r.live(), first);
	r.commit(r.pkg, { a: "2" }); r.run(LATE); const waiting = join(r.home, "releases", r.id()); assert.ok(existsSync(waiting));
	r.commit(r.pkg, { a: "3" }); o = r.run(LATE); assert.match(o.out, /try 1\)/); assert.ok(!existsSync(waiting), "a newer commit replaces the waiting pair and its build");
	r.due(); o = r.run(0); assert.equal(r.live(), r.id(), o.out); assert.equal(kv("release-check-late"), null);
});
