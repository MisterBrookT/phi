// @area tools @speed commit
// brook 2026-12-21 (dev-loop): phi-personal's pre-commit ran the four checks over the whole repo on every commit (~40 s).
// Rule: `checks.mjs --changed` (local) scopes the per-file checks to the files changed vs the merge base (this list), and
// the whole-repo checks reuse a cache; CI runs without --changed.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedFiles, runTool } from "../../scripts/checks.mjs";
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

// The local check stays under 10 s. knip (cached) and types (the native compiler) fit since 2026-12-25; before, they took 15 of
// 19 s and were left to CI, where repo rules then caused about half of the red PR runs. CI (no --changed) runs all five.
test("--changed runs eslint, file-size, knip and types; import boundaries stay CI's unless named", async () => {
	const { LOCAL } = await import("../../scripts/checks.mjs");
	assert.deepEqual(LOCAL, ["eslint", "file-size", "knip", "types"]);
	assert.match(readFileSync(new URL("../../scripts/checks.mjs", import.meta.url), "utf8"), /names \?\?= changed \? LOCAL : \[/, "without --changed (CI) all run");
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

// 2026-12-26: in the nightly the type-aware lint took 78 s, not 10: every tool a check starts recorded coverage of itself.
test("a check's tool records no coverage in the nightly, and keeps the caller's own settings", t => {
	const v8 = mkdtempSync(join(tmpdir(), "v8-")), old = process.env.NODE_V8_COVERAGE;
	t.after(() => { if (old === undefined) delete process.env.NODE_V8_COVERAGE; else process.env.NODE_V8_COVERAGE = old; rmSync(v8, { recursive: true, force: true }); });
	process.env.NODE_V8_COVERAGE = v8;
	const r = runTool(["-e", "console.log(process.env.MINE)"], { env: { MINE: "kept" } });
	assert.deepEqual([r.status, r.stdout.trim(), readdirSync(v8)], [0, "kept", []]);
});
