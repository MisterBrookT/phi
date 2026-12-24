// @area tools @speed commit
// brook 2026-12-06: "Culprit: for failures that stay red when rerun alone, bisect ONLY those test files over the commits
// since the last green nightly ... Flake-aware: a file must fail twice in a row at a commit to count as bad. Bounded: at
// most ~10 steps / 20 min, else report 'culprit unknown'. The nightly record gets a short failure list: file, test name,
// first error line, culprit commit + PR number/title. The health item text names them." Correction (same day): no fix
// agent, no auto-revert; the item is self-contained: tests, first error, culprit/PR and the exact rerun command.
import test from "node:test";
import assert from "node:assert/strict";
import { bisect, failureList, failureText, prOf } from "../../scripts/culprit.mjs";
import { runNightly } from "../../scripts/nightly.mjs";

const C = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"];
test("bisect picks the first bad commit, each probe run twice", async () => {
	const runs = [];
	const r = await bisect({ commits: C, failsAt: sha => { runs.push(sha); return C.indexOf(sha) >= 4; } });
	assert.deepEqual(r, { sha: "c5" });
	assert.ok(runs.length <= 2 * 3, "log2(8) probes");
});
test("a flake (fails once, passes on the second try) is not blamed", async () => {
	const seen = new Set();
	const r = await bisect({ commits: C, failsAt: sha => { if (C.indexOf(sha) >= 6) return true; if (seen.has(sha)) return false; seen.add(sha); return true; } });
	assert.deepEqual(r, { sha: "c7" });
});
// tools 12-25: all seven issues of 12-24 blamed 10110be4, which only changed log text: every red file was bisected as one group.
test("a commit is named only when the file passes on the commit before it", async () => {
	assert.match((await bisect({ commits: C, good: "c0", failsAt: () => true })).unknown, /already fails/);
	assert.deepEqual(await bisect({ commits: C, good: "c0", failsAt: sha => sha !== "c0" }), { sha: "c1" });
});
test("bounded: over the steps or the time it says culprit unknown", async () => {
	assert.match((await bisect({ commits: C, failsAt: () => true, maxSteps: 1 })).unknown, /bound/);
	let t = 0;
	assert.match((await bisect({ commits: C, failsAt: () => true, now: () => (t += 30 * 60_000) })).unknown, /bound/);
	assert.ok((await bisect({ commits: [], failsAt: () => true })).unknown);
});
test("failure list and item text: real failures only, culprit PR, first error, rerun command", () => {
	assert.deepEqual(prOf("phone: inspector sections (#124)"), { pr: 124, title: "phone: inspector sections" });
	const res = [1, 2, 3].map(i => ({ file: "tests/core/screen-state.test.mjs", name: `s${i}`, status: "fail", error: "expected 3\nmore" }))
		.concat({ file: "tests/x/flaky.test.mjs", name: "f", status: "fail" }, { file: "tests/a.test.mjs", name: "ok", status: "pass" });
	const list = failureList(res, ["tests/x/flaky.test.mjs"], "abc");
	assert.deepEqual(list[0], { file: "tests/core/screen-state.test.mjs", name: "s1", error: "expected 3", culprit: "abc" });
	assert.equal(list.length, 3);
	assert.equal(failureText(list, { [list[0].file]: { sha: "abc", pr: 124, title: "inspector" } }),
		"main broke: screen-state x3 red since #124 (inspector); first: tests/core/screen-state.test.mjs > s1: expected 3; rerun: node --test tests/core/screen-state.test.mjs");
	assert.match(failureText(list, { [list[0].file]: { unknown: "x" } }), /screen-state x3 \(culprit unknown\)/);
});
test("dry run of the loop on a fake red: green night, then red -> culprit bisected since that green, item text, record", async () => {
	const kv = new Map(), calls = [];
	const d = (code, results, head) => ({ ratchet: async () => code, results: () => results, problems: () => [], flaky: () => ["tests/f.test.mjs"],
		head: () => head, commits: () => [], kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: () => {},
		culprit: async (files, from, to) => { calls.push([files, from, to]); return { sha: "bad1234", pr: 124, title: "inspector" }; } });
	await runNightly(d(0, [], "green1"));
	assert.equal(kv.get("nightly").lastGreen, "green1");
	await runNightly(d(1, [{ file: "tests/s.test.mjs", name: "t", status: "fail", error: "boom" }, { file: "tests/f.test.mjs", name: "u", status: "fail" }], "red2"));
	assert.deepEqual(calls, [["tests/s.test.mjs", "green1", "red2"]], "only the file red when rerun alone, from the head where it last passed");
	const n = kv.get("nightly");
	assert.equal(n.text, "main broke: s x1 red since #124 (inspector); first: tests/s.test.mjs > t: boom; rerun: node --test tests/s.test.mjs");
	assert.deepEqual(n.failures, [{ file: "tests/s.test.mjs", name: "t", error: "boom", culprit: "bad1234" }]);
	assert.equal(n.lastGreen, "green1", "kept until the next green night");
	await runNightly(d(1, [{ file: "tests/f.test.mjs", name: "u", status: "fail" }], "red3"));
	assert.equal(calls.length, 1, "flaky-only red: no bisect");
});
