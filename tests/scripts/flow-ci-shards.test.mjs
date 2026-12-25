// @area tools @speed commit
// @passes-on-base over-tests 2026-12-25: cases removed only; the ones left are unchanged
// brook 2026-12-09 (Goal 2, "commit -> deployed in under 3 min on a clean run"): "PR CI on GitHub-hosted ubuntu-latest ...
// Keep the self-hosted runner only as an optional fallback input. Parallel jobs: pr tests (shard further if one shard is
// over ~90 s), page tests, base check, smoke-session. Add one final aggregate job named exactly `test (locked)` (needs: all
// shards; fails if any failed). Cache: actions/cache/restore + actions/cache/save only when there's no cache hit."
import test from "node:test";
import assert from "node:assert/strict";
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

// brook 2026-12-09 (Goal 2): PR #198 went red on a hosted shard because two files ran 10-12 s against 6-7.5 s in
// tests/tiers.json (2-core shared runners; same files, same sha). On a sharded (hosted) run drift warns; the unsharded
// run (DGX dispatch, the nightly) still fails on it.
test("tier drift fails an unsharded pr run and only warns on a CI shard", async () => {
	const { driftFails } = await import("../../scripts/test-run.mjs");
	assert.equal(driftFails({ tier: "pr" }), true);
	assert.equal(driftFails({ tier: "pr", shard: "1/4" }), false);
});
