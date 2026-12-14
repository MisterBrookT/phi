// @area tools @speed commit
// brook 2026-12-08: "Budget check in CI itself: time each run (commit 30 s, pr 5 min, nightly 60 min). Over budget = a
// warning listing the 10 slowest files; over 2x = fail. The PR run prints its total and the 10 slowest files every time."
// Resume: "Also fail when a file's time (min(wall, CPU)) and its tier in the tiers file are more than 1.5x apart.
// Refresh the tiers file from CI."
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drift, refresh, report, secondsOf } from "../../scripts/tiers.mjs";

const root = join(import.meta.dirname, "../..");

test("a file's time is min(wall, CPU): load stretches wall, not CPU", () => {
	assert.equal(secondsOf({ ms: 20_000, cpuMs: 8_000 }), 8);
	assert.equal(secondsOf({ ms: 3_000 }), 3);
});

test("drift: > 1.5x apart from tests/tiers.json fails, both sides floored at 5 s", () => {
	const seconds = { "tests/a.test.mjs": 10, "tests/b.test.mjs": 30 };
	assert.deepEqual(drift([{ name: "tests/a.test.mjs", ms: 14_000 }, { name: "tests/c.test.mjs", ms: 4_000 }, { name: "tests/d.test.mjs", ms: 7_000 }], seconds), []);
	const bad = drift([{ name: "tests/a.test.mjs", ms: 16_000 }, { name: "tests/b.test.mjs", ms: 60_000, cpuMs: 15_000 }, { name: "tests/c.test.mjs", ms: 9_000 }], seconds);
	assert.equal(bad.length, 3);
	assert.match(bad[2], /tests\/c\.test\.mjs: measured 9\.0 s, tests\/tiers\.json unlisted/);
});

test("every run prints its total and the 10 slowest files", () => {
	const rows = Array.from({ length: 12 }, (_, i) => ({ name: `tests/f${i}.test.mjs`, ms: i * 1000, cpuMs: i * 500, rssMb: 90 }));
	const lines = report("tier pr", 123_400, rows).split("\n");
	assert.match(lines[0], /tier pr: 123\.4 s total, 12 files/);
	assert.equal(lines.length, 11);
	assert.match(lines[1], /11\.0 s\s+5\.5 s\s+90 MB\s+tests\/f11\.test\.mjs/);
});

test("refresh rewrites tests/tiers.json from a CI timings log: files >= 5 s, slowest first", () => {
	const f = join(mkdtempSync(join(tmpdir(), "tiers-")), "tiers.json");
	writeFileSync(f, JSON.stringify({ _why: "x", seconds: { "tests/gone.test.mjs": 9 } }));
	refresh([{ name: "tests/a.test.mjs", ms: 6_000 }, { name: "tests/b.test.mjs", ms: 30_000, cpuMs: 12_340 }, { name: "tests/c.test.mjs", ms: 1_000 }, { name: "tier pr", ms: 99_000 }], f);
	const t = JSON.parse(readFileSync(f, "utf8"));
	assert.equal(t._why, "x");
	assert.deepEqual(Object.entries(t.seconds), [["tests/b.test.mjs", 12.3], ["tests/a.test.mjs", 6]]);
});

test("the pr run checks drift and prints the report; CI uploads the timings to refresh from", () => {
	const src = readFileSync(join(root, "scripts/test-run.mjs"), "utf8");
	assert.match(src, /tier === "pr"[^\n]*drift\(/);
	assert.match(src, /console\.log\(report\(/);
	const y = readFileSync(join(root, ".github/workflows/pr.yml"), "utf8");
	assert.match(y, /PHI_TIMINGS: \$\{\{ runner\.temp \}\}\/timings\.jsonl/);
	assert.match(y, /name: timings/);
});
