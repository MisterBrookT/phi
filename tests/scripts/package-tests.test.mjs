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
import { packageTests, piVerdict, usePi } from "../../scripts/package-tests.mjs";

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

// tools 2026-12-26: a Pi update's PR ran pi-x's tests on the Pi that pi-x pins, so a Pi that breaks pi-x passed.
const PI = "node_modules/@earendil-works/pi-coding-agent";
const withPi = (dir, version, at = PI) => { mkdirSync(join(dir, at), { recursive: true }); writeFileSync(join(dir, at, "package.json"), JSON.stringify({ version, type: "module", exports: "./i.js" })); writeFileSync(join(dir, at, "i.js"), `export const VERSION = "${version}";`); return dir; };
const pair = () => [withPi(mkdtempSync(join(tmpdir(), "pkg-pi-")), "1.0.0"), withPi(mkdtempSync(join(tmpdir(), "phi-pi-")), "2.0.0")];
test("--new-pi: the package loads the checkout's Pi instead of its own; another copy or version is an error", () => {
	const [pkg, phi] = pair();
	assert.equal(usePi(pkg, phi), "2.0.0");
	const [pkg2, phi2] = pair(); withPi(pkg2, "1.0.0", `node_modules/dep/${PI}`);
	assert.throws(() => usePi(pkg2, phi2), /other copies: dep\/node_modules/);
	const [pkg3, phi3] = pair(); writeFileSync(join(phi3, PI, "i.js"), 'export const VERSION = "1.0.0";');
	assert.throws(() => usePi(pkg3, phi3), /loads Pi 1\.0\.0 .* not 2\.0\.0/);
});
test("--new-pi: the verdict says whether the new Pi broke a file or it is red on the current one too", () => {
	const v = o => piVerdict({ to: "2", from: "1", failed: ["a", "b"], ...o });
	assert.equal(v({ still: [] }), "broken by Pi 2: a, b");
	assert.equal(v({ still: ["a", "b"] }), "red on Pi 1 too, so not the update: a, b");
	assert.equal(v({ still: ["b"] }), "broken by Pi 2: a; red on Pi 1 too, so not the update: b");
	assert.match(v({}), /not known whether Pi 1/);
	assert.match(v({ failed: [] }), /did not finish/);
});
test("pr.yml: pi-x's tests run on the new Pi on a Pi update's PR only", () => {
	const y = readFileSync(new URL("../../.github/workflows/pr.yml", import.meta.url), "utf8");
	assert.equal(y.match(/--new-pi' /g)?.length, 1);
	assert.match(y, /package-tests\.mjs .* --shard \S+ \S+ \}\} \$\{\{ startsWith\(github\.head_ref, 'nightly\/pi-'\) && '--new-pi' \|\| '' \}\}/);
});
