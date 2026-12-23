// @area tools @speed commit
// brook 2026-12-09 (Goal 2, "commit -> deployed in under 3 min on a clean run"): "PR CI on GitHub-hosted ubuntu-latest ...
// Keep the self-hosted runner only as an optional fallback input. Parallel jobs: pr tests (shard further if one shard is
// over ~90 s), page tests, base check, smoke-session. Add one final aggregate job named exactly `test (locked)` (needs: all
// shards; fails if any failed). Cache: actions/cache/restore + actions/cache/save only when there's no cache hit."
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseArgs, shardOf } from "../../scripts/test-run.mjs";

test("--shard i/n splits the files into n disjoint parts that cover them all, slow files spread by measured seconds", () => {
	const files = ["a", "b", "c", "d", "e", "f", "g"], sec = { a: 60, b: 50, c: 10 };
	const parts = [1, 2, 3].map(i => shardOf(files, `${i}/3`, sec));
	assert.deepEqual(parts.flat().sort(), files);
	assert.ok(parts.every(p => p.length), "no empty shard");
	assert.ok(!parts.some(p => p.includes("a") && p.includes("b")), "the two slowest files run in different shards");
	assert.equal(parseArgs(["--tier", "pr", "--shard", "2/4"]).shard, "2/4");
	assert.throws(() => shardOf(files, "4/3", sec), /shard/);
});

test("pr.yml: hosted parallel jobs, one aggregate `test (locked)`, cache saved only on a miss", () => {
	const y = readFileSync(new URL("../../.github/workflows/pr.yml", import.meta.url), "utf8") + readFileSync(new URL("../../.github/actions/setup/action.yml", import.meta.url), "utf8");
	assert.match(y, /ubuntu-latest/);
	assert.match(y, /self-hosted/, "the DGX stays as a dispatch fallback");
	// brook 2026-12-09 (Goal 2 minutes: "pr tests go from 4 shards to 2 ... merge the separate `checks` job into one of the
	// shards so billed jobs per run are ~3-4 (plus page shards only on page changes, at most 2)").
	// 12-09 measured: 2 shards ran 2:45 each (CPU-bound, 2 cores) = 7 billed min, same as 3 shards of ~2 min; so 3.
	assert.match(y, /--shard 1\/3/, "the checks job also runs pr shard 1/3");
	assert.match(y, /shard: \[2\/3, 3\/3\]/);
	assert.doesNotMatch(y, /\/4\b/, "no fourth shard");
	assert.equal((y.match(/runs-on:/g) ?? []).length, 6, "jobs: checks (pr 1/3), pr (2/3, 3/3), page (matrix), pi-x (matrix), mac app, test (locked)");
	// brook 12-09: the Mac app job (macOS) starts only when apps/phi-mac changed.
	assert.match(y, /needs: checks\n\s+if: needs\.checks\.outputs\.mac != '0'/);
	// brook 12-09: page shards run the browser only when the PR has page tests (2026-12-16: they count their own files).
	assert.match(y, /if: steps\.n\.outputs\.files != '0'\n\s+uses: \.\/\.github\/actions\/setup/);
	assert.match(y, /name: test \(locked\)\n\s+if: always\(\)\n\s+needs: \[/);
	assert.doesNotMatch(y, /actions\/cache@v4/, "the combined action saves (2.5 min) on every run");
	assert.match(y, /actions\/cache\/restore@v4/);
	assert.match(y, /if: [^\n]*cache-hit != 'true'\n\s+uses: actions\/cache\/save@v4/);
	for (const job of ["checks:", "page:", "pr:"]) assert.ok(y.includes(`\n  ${job}`), job);
});

// brook 2026-12-09 (Goal 2): PR #198 went red on a hosted shard because two files ran 10-12 s against 6-7.5 s in
// tests/tiers.json (2-core shared runners; same files, same sha). On a sharded (hosted) run drift warns; the unsharded
// run (DGX dispatch, the nightly) still fails on it.
test("tier drift fails an unsharded pr run and only warns on a CI shard", async () => {
	const { driftFails } = await import("../../scripts/test-run.mjs");
	assert.equal(driftFails({ tier: "pr" }), true);
	assert.equal(driftFails({ tier: "pr", shard: "1/4" }), false);
});
