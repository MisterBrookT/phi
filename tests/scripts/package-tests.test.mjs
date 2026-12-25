// @area tools @speed commit
// @passes-on-base 2026-12-26: names only the pi-x job in the required check's list; that every job is in it: flow-dev-loop
// brook 2026-12-24 (no-pin): "phi CI should run pi-x's tests that touch phi, so a break shows before merge." The package's
// tests a phi change reaches are picked through the folders linked to phi and the import graph; phi's docs and CI files
// reach none; phi's package files reach all.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { packageTests } from "../../scripts/package-tests.mjs";

test("a phi change picks the package tests it reaches", t => {
	const d = mkdtempSync(join(tmpdir(), "pkg-tests-")), phi = join(d, "phi"), pkg = join(d, "pkg");
	t.after(() => rmSync(d, { recursive: true, force: true }));
	const put = (root, files) => { for (const [f, s] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), s); } };
	put(phi, { "plugins/core/a.ts": 'import "./b.ts";', "plugins/core/b.ts": "", "plugins/core/c.ts": "" });
	put(pkg, {
		"plugins/own/x.ts": 'import "../core/a.ts";', "plugins/own/y.ts": "",
		"tests/own/x.test.mjs": 'import "../../plugins/own/x.ts";', "tests/own/y.test.mjs": 'import "../../plugins/own/y.ts";', "tests/lint.test.mjs": 'const f = ".base/eslint.config.mjs";',
	});
	execFileSync("git", ["-C", pkg, "init", "-q"]); execFileSync("git", ["-C", pkg, "add", "-A"]);
	symlinkSync(join(phi, "plugins/core"), join(pkg, "plugins/core"));
	const tests = ["tests/lint.test.mjs", "tests/own/x.test.mjs", "tests/own/y.test.mjs"], pick = (...paths) => packageTests(pkg, paths, tests);
	assert.deepEqual(pick("plugins/core/b.ts"), ["tests/own/x.test.mjs"], "through phi's own imports");
	assert.deepEqual(pick("plugins/core/c.ts"), []);
	assert.deepEqual(pick("eslint.config.mjs"), ["tests/lint.test.mjs"], "a config the test names");
	assert.deepEqual(pick("docs/releases.md", ".github/workflows/pr.yml"), []);
	assert.deepEqual(pick("package-lock.json"), tests);
});

test("pr.yml runs pi-x's main on the PR's phi, inside the required check", () => {
	const y = readFileSync(new URL("../../.github/workflows/pr.yml", import.meta.url), "utf8");
	assert.match(y, /repository: MisterBrookT\/pi-x\n\s+ref: main/);
	assert.match(y, /package-tests\.mjs \.packages\/pi-x --base \S.* --shard/);
	assert.match(y, /needs: \[[^\]]*\bpackage\b[^\]]*\]/);
});
