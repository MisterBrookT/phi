// @area tools @speed commit
// brook 12-14 (hub skills/code/testing.md, the pr row): "a 10-line PR waited 2 h behind three flaky tests". The gate runs
// the pr files the diff can affect: the changed tests, tests that import a changed file through any chain (or name its
// path), tests next to it, and the smoke set; the whole tier when a shared foundation (helpers, the runner, the lockfile)
// changed.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { affected, importers, importsOf, META_ONLY, mirrorDir, REPO_WIDE, SMOKE, TEMP_REPO } from "../../scripts/test-select.mjs";
import { allTests } from "../../scripts/test-run.mjs";
import { readFileSync } from "node:fs";

const repo = files => {
	const root = mkdtempSync(join(tmpdir(), "sel-"));
	for (const [f, s] of Object.entries(files)) { mkdirSync(join(root, dirname(f)), { recursive: true }); writeFileSync(join(root, f), s); }
	execFileSync("git", ["init", "-q"], { cwd: root }); execFileSync("git", ["add", "-A"], { cwd: root });
	return root;
};

test("a source change selects the tests that import it through a chain, name it, or sit next to it; nothing else", () => {
	const root = repo({
		"package.json": JSON.stringify({ imports: { "#x": { default: "./plugins/a/x.ts" } } }),
		"plugins/a/x.ts": "export const x = 1;",
		"plugins/a/y.ts": "import { x } from './x.ts'; export const y = x;",
		"plugins/a/z.ts": "import '#x';",
		"plugins/b/w.ts": "export const w = 1;",
		"tests/a/y.test.mjs": "import '../../plugins/a/y.ts';",
		"tests/a/z.test.mjs": "import '../../plugins/a/z.ts';",
		"tests/a/near.test.mjs": "// nothing imported",
		"tests/b/w.test.mjs": "import '../../plugins/b/w.ts';",
		"tests/scripts/reads.test.mjs": "readFileSync('plugins/a/x.ts')",
		"tests/smoke.test.mjs": "",
	});
	const tests = ["tests/a/y.test.mjs", "tests/a/z.test.mjs", "tests/a/near.test.mjs", "tests/b/w.test.mjs", "tests/scripts/reads.test.mjs", "tests/smoke.test.mjs"];
	const r = affected(["plugins/a/x.ts"], tests, { root, smoke: ["tests/smoke.test.mjs"] });
	assert.equal(r.all, false);
	assert.deepEqual(r.files.sort(), ["tests/a/near.test.mjs", "tests/a/y.test.mjs", "tests/a/z.test.mjs", "tests/scripts/reads.test.mjs", "tests/smoke.test.mjs"]);
	// brook 2026-12-21 (desk: a 1-file local npm test ran 68 files, 39 of them only folder neighbours): local runs skip them.
	assert.deepEqual(affected(["plugins/a/x.ts"], tests, { root, smoke: ["tests/smoke.test.mjs"], near: false }).files.sort(), ["tests/a/y.test.mjs", "tests/a/z.test.mjs", "tests/scripts/reads.test.mjs", "tests/smoke.test.mjs"]);
	assert.match(r.why.get("tests/a/y.test.mjs"), /imports plugins\/a\/x\.ts/);
	assert.deepEqual(affected(["tests/b/w.test.mjs"], tests, { root, smoke: [] }).files, ["tests/b/w.test.mjs"], "a changed test runs itself");
	assert.deepEqual(affected(["docs/a.md"], tests, { root, smoke: [] }).files, [], "a docs change runs no tests but the smoke set");
});

// tools 2026-12-25 (nightly: the hub contract test was red since #253, unseen in CI): it lists plugins/remote/web/ from disk
// and names no file there. Rule: a test that names a folder by URL depends on every file under it; the repo root is no such folder.
test("a change under a folder that a test reads by URL selects that test", () => {
	const root = repo({
		"plugins/a/web/deep/x.ts": "", "plugins/b/y.ts": "",
		"tests/reads.test.mjs": "const root = new URL('../plugins/a/', import.meta.url); readdirSync(new URL('web/', root));",
		"tests/root.test.mjs": "const root = new URL('../', import.meta.url);",
	});
	const pick = p => affected([p], ["tests/reads.test.mjs", "tests/root.test.mjs"], { root, smoke: [], near: false, direct: true }).files;
	assert.deepEqual(pick("plugins/a/web/deep/x.ts"), ["tests/reads.test.mjs"]);
	assert.deepEqual(pick("plugins/b/y.ts"), []);
	assert.ok(affected(["plugins/remote/web/features/term-middle/js/44-term-middle.ts"], allTests(), { smoke: [] }).files.includes("tests/remote/flow-hub-page-api-contract.test.mjs"));
});

test("a shared foundation runs the whole tier", () => {
	for (const p of ["tests/helpers/hermetic.mjs", "scripts/test-run.mjs", "scripts/test-select.mjs", "package-lock.json", "package.json", ".github/workflows/pr.yml"])
		assert.equal(affected([p], ["tests/a.test.mjs"], { rev: new Map(), smoke: [] }).all, true, p);
	assert.equal(affected(["plugins/a/x.ts"], ["tests/a.test.mjs"], { rev: new Map(), smoke: [] }).all, false);
});

// brook 2026-12-16 ("a normal PR's required CI check finishes under 3 min"): phi-personal PR #60 changed
// tests/helpers/fy-db.mjs and ran all 291 files (run 49726073565, 7.4 min). Only the preloaded helper (hermetic.mjs) touches
// every test; any other helper reaches its tests through the import graph like any source file.
test("a plain test helper runs the tests that import it, not the whole tier", () => {
	const rev = new Map([["tests/helpers/db.mjs", new Set(["tests/a.test.mjs"])]]);
	const r = affected(["tests/helpers/db.mjs"], ["tests/a.test.mjs", "tests/b.test.mjs"], { rev, smoke: [] });
	assert.equal(r.all, false);
	assert.deepEqual(r.files, ["tests/a.test.mjs"]);
});

test("imports: relative, #package imports and new URL resolve to repo files; bare packages do not", () => {
	const root = repo({ "plugins/a/x.ts": "", "plugins/a/k.json": "{}", "scripts/s.mjs": "" });
	const got = importsOf("tests/a/t.test.mjs", "import a from '../../plugins/a/x.ts'; import b from 'ws'; import('#x'); new URL('../../scripts/s.mjs', import.meta.url); import c from '../../plugins/a/k.json' with { type: 'json' };", { root, imports: { "#x": "./plugins/a/x.ts" } });
	assert.deepEqual([...got].sort(), ["plugins/a/k.json", "plugins/a/x.ts", "scripts/s.mjs"]);
	assert.equal(mirrorDir("plugins/remote/hub/x.ts"), "tests/remote/hub/");
	assert.equal(mirrorDir("scripts/x.mjs"), undefined);
});

test("this repo: the graph sees real chains, and every repo-wide test is in the smoke set", () => {
	const rev = importers();
	assert.ok(rev.get("plugins/core/config.ts")?.size > 5);
	const tests = allTests();
	for (const f of SMOKE) assert.ok(tests.includes(f), `smoke file exists: ${f}`);
	const wide = tests.filter(f => REPO_WIDE.test(readFileSync(f, "utf8")) && f !== "tests/scripts/test-select.test.mjs" && !META_ONLY.includes(f) && !TEMP_REPO.includes(f) && !/^tests\/remote\//.test(f));
	for (const f of TEMP_REPO) assert.match(readFileSync(f, "utf8"), /mkdtempSync/, `${f} works in a temp repo`);
	assert.deepEqual(wide.filter(f => !SMOKE.includes(f)), [], "a test that walks the repo can break on any change: add it to SMOKE");
});
