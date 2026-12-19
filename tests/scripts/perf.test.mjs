// @area tools @speed commit
// brook 2026-12-19 (perf-bench): scripts/perf.mjs --append writes one JSON line a night to the perf history (60 days kept)
// and prints the verdict lines; a fixture history of 4 nights turns a slower night red.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { record } from "../../scripts/perf.mjs";

test("record appends tonight, trims rows older than 60 days, and reports red against the fixture history", () => {
	const file = join(mkdtempSync(join(tmpdir(), "phi-perf-")), "perf.jsonl"), now = Date.parse("2026-12-19T04:00:00Z");
	const rows = [{ at: "2026-09-01T04:00:00Z", metrics: { "hub.startMs": 1 } }, ...[15, 16, 17, 18].map(d => ({ at: `2026-12-${d}T04:00:00Z`, metrics: { "hub.startMs": 40, "pi.phiStartMs": 6000 } }))];
	writeFileSync(file, rows.map(r => JSON.stringify(r) + "\n").join(""));
	const lines = record({ at: "2026-12-19T04:00:00Z", metrics: { "hub.startMs": 60, "pi.phiStartMs": 6100 }, notes: [] }, file, now);
	assert.deepEqual(lines, ["red: perf: hub.startMs 60 vs 7d median 40 (+50%)", "perf: 2/2 metrics measured, 1 red"]);
	const kept = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
	assert.deepEqual(kept.map(r => r.at.slice(5, 10)), ["12-15", "12-16", "12-17", "12-18", "12-19"]);
});
