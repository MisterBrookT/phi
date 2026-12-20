// @area tools @speed commit
// brook 2026-12-21 (via tools): "the explicit slow/browser test command takes one machine-wide lock on the Mac (waits its
// turn, prints who holds it, stale lock of a dead pid is taken over), shared by phi and phi-personal." Three workers ran
// browser tests at once and overloaded the Mac. The lock is a slot file beside the job plugin's heavy slots (~/.phi/slots).
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { heavyLock, tryLock } from "../../scripts/heavy-lock.mjs";

const tmp = t => { const d = mkdtempSync(join(tmpdir(), "heavy-lock-")); t.after(() => rmSync(d, { recursive: true, force: true })); return join(d, "slots/test-heavy"); };

test("one holder at a time; a live holder blocks, a dead pid's lock is taken over", t => {
	const path = tmp(t);
	assert.equal(tryLock("first", { path }), true);
	assert.equal(JSON.parse(readFileSync(path, "utf8")).cmd, "first");
	assert.equal(tryLock("second", { path, pid: process.ppid }), false, "held by a live pid");
	writeFileSync(path, JSON.stringify({ pid: 999_999_999, cmd: "gone" }));
	assert.equal(tryLock("third", { path }), true, "a dead pid's lock is taken over");
	assert.equal(JSON.parse(readFileSync(path, "utf8")).cmd, "third");
});

test("a waiter prints who holds the lock, then runs when it is released", async t => {
	const path = tmp(t);
	mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify({ pid: process.ppid, cmd: "npm run test:page", session: "w1", at: Date.now() }));
	const said = [];
	const p = heavyLock("me", { path, every: 20, log: m => said.push(m) });
	await new Promise(r => setTimeout(r, 60)); // the waiter's poll is the subject here
	assert.match(said[0], /held by pid \d+ \(npm run test:page, w1\)/);
	rmSync(path, { force: true });
	const release = await p;
	assert.equal(JSON.parse(readFileSync(path, "utf8")).cmd, "me");
	release();
	assert.equal(existsSync(path), false);
});

test("the CLI runs a command under the lock and passes its exit code through; test:slow and test:page take it", () => {
	const path = join(mkdtempSync(join(tmpdir(), "heavy-lock-")), "test-heavy");
	const r = spawnSync(process.execPath, [new URL("../../scripts/heavy-lock.mjs", import.meta.url).pathname, "--", "sh", "-c", `test -f ${path} || exit 9; exit 3`], { env: { ...process.env, PHI_HEAVY_LOCK: path } });
	assert.equal(r.status, 3, "held while the command ran; its exit code passed through");
	assert.equal(existsSync(path), false, "released after");
	assert.match(readFileSync(new URL("../../scripts/test-run.mjs", import.meta.url), "utf8"), /if \(!ci && \(o\.slow \|\| o\.page\)\) \{ const \{ heavyLock \}/);
});
