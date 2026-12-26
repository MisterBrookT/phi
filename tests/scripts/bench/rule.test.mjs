// @area tools @speed commit
// tools 2026-12-26: "Every PR shows what it costs in memory, CPU and time, and a PR that makes Phi clearly heavier cannot
// merge." The arithmetic behind it: the median of the runs against a fixed limit, CPU time scaled to one machine, and no number without a limit.
import assert from "node:assert/strict";
import test from "node:test";
import { overLimit, scaleCpu, summarize } from "../../../scripts/bench/rule.mjs";

test("a part's runs give the median and the spread; a missing number is an error, not a pass", () => {
	assert.deepEqual(summarize([{ a: 3 }, { a: 1 }, { a: 2 }]), { a: { value: 2, min: 1, max: 3 } });
	assert.throws(() => summarize([{ a: 1 }, {}]), /a: not a number/);
	assert.throws(() => summarize([{ a: NaN }]), /a: not a number/);
});

test("red only over the limit; a number without a limit is an error", () => {
	const limits = { a: { limit: 10, unit: "MB" } };
	assert.deepEqual(overLimit(summarize([{ a: 10 }]), limits), []);
	assert.deepEqual(overLimit(summarize([{ a: 10.5 }]), limits), ["a 10.50 MB, limit 10"]);
	assert.throws(() => overLimit(summarize([{ b: 1 }]), limits), /b has no limit/);
	assert.deepEqual(overLimit(summarize([{ c: 1e9 }]), { c: { limit: null, unit: "ms" } }), [], "null: shown, not judged");
});

test("only CPU time is scaled to the reference machine", () => {
	assert.deepEqual(scaleCpu([{ cpu: 10, wall: 10, mem: 10 }], { cpu: "ms CPU each", wall: "ms", mem: "MB" }, 0.5), [{ cpu: 5, wall: 10, mem: 10 }]);
});
