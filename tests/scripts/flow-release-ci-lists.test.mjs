// @area relay/pins @speed commit
// brook 2026-12-26: a quarantine row (#355, #357) made a release, and every session reloaded for a list only CI reads. Rule: when
// all that moved since the live release are such lists, nothing is built; one other file, and it is released as before.
// The real `release.mjs --follow` runs on a scratch clone and release home; a made-up load of 999 stops it before a build.
import "../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NO_RELEASE, onlyCiLists } from "../../scripts/release.mjs";
import { liveVerdict } from "../../scripts/wait.mjs";

test("a commit of CI lists only is not released; with any other file it is", async () => {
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
	const code = commit("README.md", "changed"), b = follow();
	assert.equal(b.row?.sha, code, b.out); assert.match(b.row.reason, /^load .* over /, "it went on to the load guard, the step before the build");
});

test("nothing known to have moved, or a test itself, is no reason to skip a release", () => {
	assert.equal(onlyCiLists([]), false);
	assert.equal(onlyCiLists(["tests/quarantine.json", "tests/scripts/a.test.mjs"]), false);
});

test("waiting for main to be live ends when main only adds such lists", () => {
	const at = { live: "a", candidate: "b", stability: "stable" };
	assert.equal(liveVerdict("b", { ...at, reason: NO_RELEASE }), "ok");
	assert.equal(liveVerdict("b", { ...at, reason: "building and checking" }), "wait");
});
