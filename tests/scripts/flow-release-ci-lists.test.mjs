// @area relay/pins @speed commit
// brook 2026-12-26: a quarantine row (#355, #357) made a release, and every session reloaded for a list only CI reads. tools 12-26:
// tests and docs the same. Rule: when nothing that moved since the live release is read by it, nothing is built; one other file,
// and it is released as before.
// The real `release.mjs --follow` runs on a scratch clone and release home; a made-up load of 999 stops it before a build.
import "../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NO_RELEASE, notReadLive } from "../../scripts/release.mjs";
import { liveVerdict } from "../../scripts/wait.mjs";

test("a commit of CI lists, tests or docs only is not released; with any other file it is", async () => {
	const { kvGet } = await import("../../plugins/core/phidb.ts");
	const d = realpathSync(mkdtempSync(join(tmpdir(), "lists-"))), origin = join(d, "origin.git"), work = join(d, "work"), home = join(d, "home");
	const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
	mkdirSync(join(work, "tests"), { recursive: true }); mkdirSync(join(home, "releases"), { recursive: true });
	execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
	git("init", "-q", "-b", "main"); git("remote", "add", "origin", origin);
	mkdirSync(join(work, "scripts"));
	for (const f of readdirSync("scripts")) if (/\.(mjs|ts)$/.test(f)) copyFileSync(resolve("scripts", f), join(work, "scripts", f));
	for (const n of ["plugins", "node_modules"]) symlinkSync(realpathSync(n), join(work, n));
	const commit = (file, text) => { writeFileSync(join(work, file), text); git("add", "-A"); git("commit", "-qm", file); git("push", "-q", "origin", "main"); return git("rev-parse", "--short=12", "HEAD"); };
	const live = commit("tests/quarantine.json", "[]");
	mkdirSync(join(home, "releases", live)); symlinkSync(join(home, "releases", live), join(home, "live"));
	const busy = join(d, "busy.mjs"); writeFileSync(busy, 'import os from "node:os"; import { syncBuiltinESMExports } from "node:module"; os.loadavg = () => [999, 999, 999]; syncBuiltinESMExports();');
	const follow = () => { const r = spawnSync(process.execPath, [join(work, "scripts/release.mjs"), "--follow"], { encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: "", PHI_RELEASE_HOME: home, PHI_HOME: home, NODE_OPTIONS: `--import ${busy}` } }); return { row: kvGet("release-candidate", null, home), out: r.stdout + r.stderr }; };

	const listed = commit("tests/quarantine.json", '[{"file":"x"}]'), a = follow();
	assert.equal(a.row?.sha, listed, a.out); assert.equal(a.row.reason, NO_RELEASE);
	mkdirSync(join(work, "docs")); commit("docs/a.md", "a"); const tested = commit("tests/a.test.mjs", "1"), t = follow();
	assert.equal(t.row?.sha, tested, t.out); assert.equal(t.row.reason, NO_RELEASE);
	const code = commit("README.md", "changed"), b = follow();
	assert.equal(b.row?.sha, code, b.out); assert.match(b.row.reason, /^load .* over /, "it went on to the load guard, the step before the build");
});

test("what a live script reads is released, also from tests/; nothing known to have moved is no reason to skip", () => {
	for (const f of ["tests/quarantine.json", "tests/a.test.mjs", "tests/remote/web/a.test.mjs", "tests/account/scratch.mjs", "docs/a.md", "docs/method/a.md"]) assert.equal(notReadLive([f]), true, f);
	for (const f of ["tests/helpers/hermetic.mjs", "tests/fixtures/a.md", "tests/one-owner.json", "docs/a.json", "docs/shot.png", "plugins/a/docs/a.md", "plugins/a/tests/b.mjs", "README.md", "package.json", "scripts/release.mjs"]) {
		assert.equal(notReadLive([f]), false, f); assert.equal(notReadLive(["tests/a.test.mjs", f]), false, f);
	}
	assert.equal(notReadLive([]), false);
});

// The rule names what live scripts read; this fails when one starts to load other test code.
test("no plugin or script loads test code outside tests/helpers and tests/fixtures", () => {
	const loads = /(?:from|import\(|join\([^)]*|new URL\()\s*["'`][./]*tests\/(?!helpers\/|fixtures\/)[^"'`]+\.mjs/;
	assert.match('import x from "../tests/core/a.mjs"', loads); assert.doesNotMatch('import x from "../tests/helpers/a.mjs"', loads);
	const files = execFileSync("git", ["ls-files", "plugins", "scripts"], { encoding: "utf8" }).split("\n").filter(f => /\.(mjs|js|ts)$/.test(f));
	assert.ok(files.length > 50); assert.deepEqual(files.filter(f => loads.test(readFileSync(f, "utf8"))), []);
});

test("waiting for main to be live ends when main only adds such lists", () => {
	const at = { live: "a", candidate: "b", stability: "stable" };
	assert.equal(liveVerdict("b", { ...at, reason: NO_RELEASE }), "ok");
	assert.equal(liveVerdict("b", { ...at, reason: "building and checking" }), "wait");
});
