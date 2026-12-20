// @area tools @speed commit
// brook 2026-12-21 (dev-loop): phi-personal's pre-commit ran the four checks over the whole repo on every commit (~40 s).
// Rule: `checks.mjs --changed` (local) scopes the per-file checks to the files changed vs the merge base (this list), and
// the whole-repo checks reuse a cache; CI runs without --changed.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedFiles } from "../../scripts/checks.mjs";

test("changedFiles: the repo's JS/TS files changed since the merge base, uncommitted and untracked included", t => {
	const d = mkdtempSync(join(tmpdir(), "checks-changed-")); t.after(() => rmSync(d, { recursive: true, force: true }));
	const git = (...a) => execFileSync("git", a, { cwd: d, stdio: "ignore", env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
	git("init", "-q", "-b", "main");
	for (const f of ["a.ts", "b.mjs", "c.ts"]) writeFileSync(join(d, f), "export {};\n");
	git("add", "."); git("commit", "-qm", "base"); git("update-ref", "refs/remotes/origin/main", "HEAD");
	writeFileSync(join(d, "a.ts"), "export const a = 1;\n"); git("commit", "-qam", "branch");
	writeFileSync(join(d, "b.mjs"), "export const b = 1;\n");
	mkdirSync(join(d, "p")); writeFileSync(join(d, "p/new.ts"), "export {};\n"); writeFileSync(join(d, "notes.md"), "x\n");
	assert.deepEqual(changedFiles(d).sort(), ["a.ts", "b.mjs", "p/new.ts"]);
});
