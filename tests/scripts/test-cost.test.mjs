// @area tools @speed commit
// @passes-on-base only a test removed (the fixed Mac cap it checked is gone)
// brook 2026-12-02 (test cost redesign, approved): "a test should be cheap; a test that truly needs many cores for long
// belongs in CI, not on the Mac." Groups say when a file runs (commit | pr | nightly); each file is measured alone (wall,
// CPU, peak RSS, processes) and a fixed rule assigns the group; a tag that disagrees with the measurement fails the check.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { groupOf, checkRows, measure, BAND } from "../../scripts/test-cost.mjs";

const row = (o = {}) => ({ file: "tests/x.test.mjs", ok: true, wall_s: 0.5, cpu_s: 0.5, peak_rss_mb: 80, procs: 1, ...o });

test("the rule: commit < 2 s, 1 process, < 500 MB; else pr; over 60 s nightly", () => {
	assert.equal(groupOf(row()), "commit");
	assert.equal(groupOf(row({ wall_s: 2.5 })), "pr");
	assert.equal(groupOf(row({ procs: 2 })), "pr");
	assert.equal(groupOf(row({ peak_rss_mb: 600 })), "pr");
	assert.equal(groupOf(row({ wall_s: 61 })), "nightly");
});

test("the check fails a tag that disagrees beyond the noise band, both ways", () => {
	assert.equal(BAND, 1.5);
	assert.deepEqual(checkRows([row({ group: "commit" })]), []);
	assert.deepEqual(checkRows([row({ group: "commit", wall_s: 2.5 })]), [], "inside the 1.5x band");
	assert.match(checkRows([row({ group: "commit", wall_s: 4 })])[0], /tagged commit, measured pr/);
	assert.match(checkRows([row({ group: "commit", procs: 3 })])[0], /tagged commit, measured pr/);
	assert.match(checkRows([row({ group: "pr", wall_s: 0.2 })])[0], /tagged pr, measured commit/);
	assert.match(checkRows([row({ group: "pr", wall_s: 120 })])[0], /tagged pr, measured nightly/);
	assert.deepEqual(checkRows([row({ group: "nightly", wall_s: 0.2, realWorld: true })]), [], "real programs / network stay nightly");
	assert.match(checkRows([row({ group: "nightly", wall_s: 5 })])[0], /tagged nightly/);
});

test("measure: one file alone, wall/CPU/RSS, and node processes it starts", async () => {
	const dir = mkdtempSync(join(tmpdir(), "tc-"));
	writeFileSync(join(dir, "one.test.mjs"), "import test from 'node:test'; test('t', () => {});");
	writeFileSync(join(dir, "two.test.mjs"), "import test from 'node:test'; import { execFileSync } from 'node:child_process';\ntest('t', () => { execFileSync(process.execPath, ['-e', '1']); execFileSync('true'); });");
	const one = await measure("one.test.mjs", { cwd: dir }), two = await measure("two.test.mjs", { cwd: dir });
	assert.equal(one.ok, true);
	assert.equal(one.procs, 1);
	assert.ok(one.wall_s > 0 && one.peak_rss_mb > 10 && one.cpu_s >= 0, JSON.stringify(one));
	assert.equal(two.procs, 2, "a node child counts; `true` does not");
	assert.equal(two.spawned, 2);
});
