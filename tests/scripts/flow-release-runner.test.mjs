// @area relay/pins @speed commit
// brook 2026-12-12: "the release job must always use main's own release code, never whatever the checkout has. On 12-12 the
// checkout was 2 commits behind main, so #271's upgrade check and watchdog never ran on the release that went live."
// A stale checkout runs `release.mjs --follow`; the release.mjs that actually runs is origin/main's (here it prints a marker).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { realpathSync, copyFileSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("a stale checkout's --follow runs origin/main's release.mjs, not its own", () => {
	const d = realpathSync(mkdtempSync(join(tmpdir(), "runner-"))), origin = join(d, "origin.git"), work = join(d, "work"), stale = join(d, "stale");
	const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
	git(d, "init", "-q", "--bare", "-b", "main", origin);
	git(d, "clone", "-q", origin, work);
	mkdirSync(join(work, "scripts"));
	copyFileSync(resolve("scripts/release.mjs"), join(work, "scripts/release.mjs"));
	symlinkSync(resolve("plugins"), join(work, "plugins"));
	git(work, "add", "-A"); git(work, "commit", "-qm", "old"); git(work, "push", "-q", "origin", "HEAD:main");
	git(d, "clone", "-q", origin, stale);
	writeFileSync(join(work, "scripts/release.mjs"), 'console.log("NEWEST-RELEASE-MJS ran from " + process.argv[1] + " repo=" + process.env.PHI_RELEASE_REPO);\n');
	git(work, "commit", "-qam", "new"); git(work, "push", "-q", "origin", "HEAD:main");
	const home = join(d, "home");
	const r = spawnSync(process.execPath, [join(stale, "scripts/release.mjs"), "--follow"], { encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: "", PHI_RELEASE_HOME: home } });
	assert.match(r.stdout, /NEWEST-RELEASE-MJS ran from .*release-runner.*repo=.*stale/, r.stdout + r.stderr);
});
