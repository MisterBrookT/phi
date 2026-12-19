// @area tools @speed commit
// brook 2026-12-19 (perf-bench): "a small phi performance benchmark, run nightly, numbers tracked over time, red when one
// regresses (+20% over its 7-day median)". Skip a metric when its run failed; no verdict before 3 nights of history.
import assert from "node:assert/strict";
import test from "node:test";
import { median, parseHistory, perfLines, trimHistory, verdict } from "../../scripts/perf-rule.mjs";

const day = n => new Date(Date.UTC(2026, 11, n, 4)).toISOString();

test("median of odd and even counts; non-numbers ignored", () => {
	assert.equal(median([3, 1, 2]), 2);
	assert.equal(median([4, 1, 3, 2]), 2.5);
	assert.equal(median([null, 5, NaN]), 5);
	assert.equal(median([]), undefined);
});

test("+20% over the 7-day median is red, just under is ok, fewer than 3 points is no verdict, a failed run is skipped", () => {
	assert.deepEqual(verdict(120, [100, 100, 100]), { verdict: "red", median: 100, pct: 20 });
	assert.equal(verdict(119, [100, 100, 100]).verdict, "ok");
	assert.equal(verdict(80, [100, 100, 100]).verdict, "ok");
	assert.equal(verdict(500, [100, 100]).verdict, "none");
	assert.equal(verdict(500, [100, null, 100, null]).verdict, "none", "failed nights do not count as points");
	assert.equal(verdict(null, [100, 100, 100]).verdict, "skip");
	assert.equal(verdict(0.5, [0.2, 0.2, 0.2]).verdict, "ok", "a sub-ms timing that more than doubles is noise (rise under MIN_RISE)");
	assert.equal(verdict(30, [20, 20, 20]).verdict, "red", "a real rise of 10 ms is red");
});

test("only the last 7 days count; the line names metric, now, median and percent", () => {
	const old = { at: day(1), metrics: { a: 1000 } };
	const week = [10, 11, 12].map(n => ({ at: day(n), metrics: { a: 100, b: 50, c: 7 } }));
	const tonight = { at: day(13), metrics: { a: 150, b: 51, c: null }, notes: ["c: crashed"] };
	const lines = perfLines([old, ...week, tonight], tonight);
	assert.deepEqual(lines, ["red: perf: a 150 vs 7d median 100 (+50%)", "perf: 2/3 metrics measured, 1 red; skipped (run failed): c (c: crashed)"]);
	assert.deepEqual(perfLines([tonight], tonight), ["perf: 2/3 metrics measured, 0 red, 2 without a 7d median yet; skipped (run failed): c (c: crashed)"]);
});

test("history keeps 60 days and drops unparseable lines", () => {
	const rows = parseHistory(`${JSON.stringify({ at: "2026-10-01T04:00:00Z", metrics: {} })}\nnot json\n${JSON.stringify({ at: "2026-12-18T04:00:00Z", metrics: {} })}\n`);
	assert.equal(rows.length, 2);
	assert.deepEqual(trimHistory(rows, Date.parse("2026-12-19T04:00:00Z")).map(r => r.at), ["2026-12-18T04:00:00Z"]);
});
