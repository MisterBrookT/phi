// @area tools @speed commit
// @passes-on-base 2027-01-01: an existing check of phi's own code, taken over from the add-on's tests; the code did not change
// brook 2026-11-20: "Hand-edited -> one config file. Everything code writes -> SQLite db." ~/.phi/phi.db: kv + log,
// log pruned after 90 days.
// brook 2026-12-09 (refactor phase 2b): "delete the old-file migrations". They ran on the Mac long ago; old files are
// neither read nor deleted now, and tests seed state through kvSet/logAdd.
import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
process.env.PHI_HOME = mkdtempSync("/tmp/phidb-home-");
const H = process.env.PHI_HOME;
writeFileSync(join(H, "model-pick.json"), JSON.stringify({ model: "a/b", modelAt: 1 }));
writeFileSync(join(H, "accounts-usage.json"), JSON.stringify({ a: { left: 1 } }));
const jiti = createJiti(import.meta.url);
const db = await jiti.import("../../plugins/core/phidb.ts");

test("kv set/get/patch round-trip", () => {
	db.kvSet("t", { a: 1 }); assert.deepEqual(db.kvGet("t"), { a: 1 });
	assert.equal(db.kvGet("missing", 7), 7);
});
test("log append, read since, prune > 90 days", () => {
	db.logAdd("k", { n: 1 }); db.logAdd("k", { n: 2 }, Date.now() - 91 * 86400_000);
	db.prune();
	assert.deepEqual(db.logRead("k").map(r => r.data.n), [1]);
});
test("old state files are not read or touched: no migration path", () => {
	assert.equal(db.kvGet("model-pick"), undefined);
	assert.equal(db.kvGet("accounts-usage"), undefined);
	for (const f of ["model-pick.json", "accounts-usage.json"]) assert.equal(existsSync(join(H, f)), true, f);
});

// brook 2026-12-09 (Goal 2: "fix tests/account/route-log 'three processes append' flaking with 'database is locked' on
// hosted runners: fix at the cause (busy_timeout / WAL / one writer), not by retrying"): WAL, no fsync per commit
// (synchronous=NORMAL, so the write lock is held for microseconds), and a writer waits up to 30 s for the lock.
test("many processes share phi.db: WAL, synchronous NORMAL, a 30 s busy wait", () => {
	assert.deepEqual(db.phiDbSettings(), { journal: "wal", synchronous: 1, busyMs: 30_000 });
});

test("processes writing at once all land, on a file none of them has made yet", async () => {
	const home = mkdtempSync("/tmp/phidb-home-"), N = 40, who = ["a", "b", "c", "d"], src = JSON.stringify(new URL("../../plugins/core/phidb.ts", import.meta.url).href);
	await Promise.all(who.map(w => promisify(execFile)(process.execPath, ["--input-type=module", "-e",
		`const d = await import(${src}); for (let i = 0; i < ${N}; i++) { d.logAdd("row", "${w}" + i); d.kvSet("${w}" + i, i); }`], { env: { ...process.env, PHI_HOME: home }, timeout: 60_000 })));
	assert.equal(new Set(db.logRead("row", 0, home).map(r => r.data)).size, who.length * N);
	for (const w of who) for (let i = 0; i < N; i++) assert.equal(db.kvGet(w + i, undefined, home), i, w + i);
});
