// @area tools @speed commit
// brook 2026-12-09: "the nightly's full suite hangs under load ... Don't fix files one by one. Find the shared cause
// first ... fix it with one design ... with a lint/test that enforces using it, so the class of bug can't come back."
// Cause (12-09 repro): the night's worktree had no Playwright WebKit (the shared ~/Library/Caches/ms-playwright is
// pruned by any `playwright install`), so every webkit file failed at launch; its t.after then threw on the missing
// browser before hub.close(), the hub's listening socket kept node alive, and `node --test` waited on that file forever
// (0% CPU, only LISTEN sockets left). One rule: every `node --test` a script spawns takes TEST_FLAGS (force exit when
// the tests end + per-test timeout), and the night installs the browsers its worktree's Playwright needs.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { TEST_FLAGS, childEnv } from "../../scripts/test-run.mjs";

const root = new URL("../..", import.meta.url).pathname;

test("a failed test that leaves a server open still ends its file (TEST_FLAGS)", () => {
	const dir = mkdtempSync(join(tmpdir(), "phi-exit-"));
	writeFileSync(join(dir, "a.test.mjs"), `import test from "node:test"; import http from "node:http";
test("launch fails, teardown throws, server stays open", t => { const s = http.createServer().listen(0, "127.0.0.1"); let b; t.after(async () => { await b.close(); s.close(); }); throw new Error("no browser"); });`);
	const r = spawnSync(process.execPath, [...TEST_FLAGS, "--test", join(dir, "a.test.mjs")], { encoding: "utf8", env: childEnv(), timeout: 20_000 });
	assert.notEqual(r.signal, "SIGTERM", "the file hung");
	assert.equal(r.status, 1);
});

test("every `node --test` a script spawns passes TEST_FLAGS", () => {
	const bad = [];
	for (const f of readdirSync(join(root, "scripts")).filter(f => /\.m?[jt]s$/.test(f))) {
		readFileSync(join(root, "scripts", f), "utf8").split("\n").forEach((l, i) => {
			if (/["']--test["']/.test(l) && /spawn|execFile|args|node =/.test(l) && !/TEST_FLAGS/.test(l)) bad.push(`scripts/${f}:${i + 1}`);
		});
	}
	assert.deepEqual(bad, [], "spawn node --test with ...TEST_FLAGS");
});

test("the night installs its worktree's Playwright browsers after npm ci", async () => {
	const { nightlyPlan } = await import("../../scripts/nightly.mjs");
	const calls = [];
	nightlyPlan({ run: (cmd, a, o) => { calls.push([cmd, ...a].join(" ") + (o?.cwd ? ` @${o.cwd}` : "")); return a[0] === "rev-parse" ? "a".repeat(40) : ""; }, tmp: () => "/tmp/wt1" });
	const ci = calls.findIndex(c => c.startsWith("npm ci")), pw = calls.findIndex(c => /^npx playwright install chromium webkit @\/tmp\/wt1$/.test(c));
	assert.ok(ci >= 0 && pw > ci, calls.join("\n"));
});
