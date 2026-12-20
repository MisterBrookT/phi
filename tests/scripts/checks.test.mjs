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
import { readFileSync } from "node:fs";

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

// brook 2026-12-21 (via tools): "npm run check under the same bar (<= 10 s)": phi-personal's check took 19 s at load 11-18,
// 15 s of it the dead-code and type checks over the whole repo. Rule: --changed runs the per-file checks only; CI (no --changed) runs all four.
test("--changed runs eslint and file-size; the whole-repo checks stay CI's unless named", async () => {
	const { LOCAL } = await import("../../scripts/checks.mjs");
	assert.deepEqual(LOCAL, ["eslint", "file-size"]);
	assert.match(readFileSync(new URL("../../scripts/checks.mjs", import.meta.url), "utf8"), /names \?\?= changed \? LOCAL : \[/, "without --changed (CI) all four run");
});

// brook 2026-12-21 (via tools, check <= 10 s): file-size loaded a second ESLint (~3.5 s) for every change, though it only
// measures files in its baseline. Rule: no changed file in the baseline = nothing to load.
test("file-size measures only baselined changed files", async t => {
	const { baselined } = await import("../../scripts/checks.mjs");
	const d = mkdtempSync(join(tmpdir(), "checks-fs-")); t.after(() => rmSync(d, { recursive: true, force: true }));
	mkdirSync(join(d, "tests")); writeFileSync(join(d, "tests/file-size-baseline.json"), JSON.stringify({ "big.ts": 600 }));
	assert.deepEqual(baselined(d, ["big.ts", "small.ts"]), ["big.ts"]);
	assert.deepEqual(baselined(d, ["small.ts"]), []);
});
