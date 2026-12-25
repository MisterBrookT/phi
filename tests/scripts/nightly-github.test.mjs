// @area tools @speed commit
// brook 2026-12-26 (via tools): the nightly suite runs on GitHub. Its artifact nightly.json has one shape for phi and pi-x;
// red = a new break, or a problem that names no file; a quarantined file that passes a rerun alone is known, not red.
import test from "node:test";
import assert from "node:assert/strict";
import { nightResult } from "../../scripts/nightly-github.mjs";

const f = n => `tests/${n}.test.mjs`, row = (n, status) => ({ file: f(n), name: "x", status });
const night = o => nightResult({ sha: "s", at: "t", quarantined: [{ file: f("q"), at: "2026-12-17", why: "w" }], failsAlone: file => file !== f("q"), ...o });

test("green: counts the files", async () => {
	assert.deepEqual(await night({ last: { ok: true, flaky: [], problems: [] }, tests: [row("a", "pass"), row("a", "skip"), row("b", "pass")] }),
		{ sha: "s", at: "t", ok: true, files: 2, breaks: [], flaky: [], known: [], problem: "" });
});

test("a new break is red; a quarantined file that passes alone and a flaky one are not", async () => {
	const red = await night({ last: { ok: false, flaky: [f("c")], problems: [`failed: ${f("a")}: x`, `failed: ${f("q")}: x`] }, tests: [row("a", "fail"), row("q", "fail"), row("c", "fail")] });
	assert.deepEqual([red.ok, red.breaks, red.flaky, red.known, red.problem], [false, [f("a")], [f("c")], [{ file: f("q"), at: "2026-12-17" }], ""]);
	const known = await night({ last: { ok: false, flaky: [], problems: [`failed: ${f("q")}: x`] }, tests: [row("q", "fail")] });
	assert.deepEqual([known.ok, known.breaks], [true, []]);
	const flakyInQuarantine = await night({ last: { ok: true, flaky: [f("q")], problems: [] }, tests: [row("q", "fail")] });
	assert.deepEqual([flakyInQuarantine.ok, flakyInQuarantine.known], [true, [{ file: f("q"), at: "2026-12-17" }]]);
});

test("a failure on the ratchet's known_failures list is not a break", async () => {
	const r = await night({ last: { ok: true, flaky: [], problems: [] }, tests: [row("a", "fail")], allowed: [{ test: "x", file: f("a"), reason: "r" }] });
	assert.deepEqual([r.ok, r.breaks], [true, []]);
});

test("red without a broken file says why: coverage, a killed suite, or no result at all", async () => {
	const cov = await night({ last: { ok: false, flaky: [], problems: ["coverage 60% is under the floor 70%"] }, tests: [row("a", "pass")] });
	assert.deepEqual([cov.ok, cov.problem], [false, "coverage 60% is under the floor 70%"]);
	const none = await night({ last: undefined, tests: undefined });
	assert.deepEqual([none.ok, none.files, none.problem], [false, 0, "the suite ended without a result"]);
	assert.equal((await night({ last: { ok: false, flaky: [], problems: [] }, tests: [row("a", "pass")] })).ok, false);
});
