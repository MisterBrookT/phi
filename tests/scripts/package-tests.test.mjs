// @area tools @speed commit
// @passes-on-base 2026-12-26: names only the pi-x job in the required check's list; that every job is in it: flow-dev-loop
// brook 2026-12-24 (no-pin): "phi CI should run pi-x's tests that touch phi, so a break shows before merge." The package's
// tests a phi change reaches are picked through the folders linked to phi and the import graph; phi's docs and CI files
// reach none; phi's package files reach all.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { alwaysRun, packageTests, piVerdict, runnable, skipLines, usePi } from "../../scripts/package-tests.mjs";
import { runFiles } from "../../scripts/test-run.mjs";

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

// tools 2027-01-01: the package's 10 riskiest tests with the real phi ran only when the graph led to them; a wrong guess showed after the release.
test("a file marked @both on its first line runs on every PR that makes a release, also when nothing leads to it", t => {
	const d = mkdtempSync(join(tmpdir(), "pkg-both-")), sh = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.hooksPath=/dev/null", ...a], { encoding: "utf8" }).trim();
	t.after(() => rmSync(d, { recursive: true, force: true }));
	const pkg = join(d, "pkg"), phi = join(d, "phi"), put = (root, f, s) => { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), s); };
	put(pkg, "tests/a.test.mjs", "// @area x @speed pr @both\n"); put(pkg, "tests/b.test.mjs", "// @area x @speed pr\n// @both on another line\n");
	const tests = ["tests/a.test.mjs", "tests/b.test.mjs"];
	assert.deepEqual(alwaysRun(pkg, ["plugins/remote/web/a.ts"], tests), ["tests/a.test.mjs"]);
	assert.deepEqual(alwaysRun(pkg, ["docs/a.md", "tests/core/a.test.mjs", "tests/quarantine.json"], tests), [], "no release, so nothing to guard");
	assert.deepEqual(alwaysRun(pkg, ["docs/a.md", "tests/helpers/a.mjs"], tests), ["tests/a.test.mjs"]);
	for (const r of [pkg, phi]) { put(r, "docs/a.md", "a"); put(r, "plugins/z/a.ts", ""); sh("-C", r, "init", "-q"); sh("-C", r, "add", "-A"); sh("-C", r, "commit", "-qm", "base"); }
	const count = f => { put(phi, f, "// changed\n"); const out = execFileSync(process.execPath, [new URL("../../scripts/package-tests.mjs", import.meta.url).pathname, pkg, "--base", sh("-C", phi, "rev-parse", "HEAD"), "--count"], { cwd: phi, encoding: "utf8" }); return out.split("\n")[0]; };
	assert.equal(count("docs/a.md"), "files=0"); assert.equal(count("plugins/z/a.ts"), "files=1", "the CI count that decides whether to install and run");
});

test("pr.yml runs pi-x's main on the PR's phi, inside the required check", () => {
	const y = readFileSync(new URL("../../.github/workflows/pr.yml", import.meta.url), "utf8");
	assert.match(y, /repository: MisterBrookT\/pix\n\s+ref: main/);
	assert.match(y, /package-tests\.mjs \.packages\/pi-x --base \S.* --shard/);
	assert.match(y, /needs: \[[^\]]*\bpackage\b[^\]]*\]/);
});

// tools 2026-12-26: a Pi update's PR ran pi-x's tests on the Pi that pi-x pins, so a Pi that breaks pi-x passed.
const withPi = (dir, version) => { const at = join(dir, "node_modules/@earendil-works/pi-coding-agent"); mkdirSync(at, { recursive: true }); writeFileSync(join(at, "package.json"), '{"type":"module","exports":"./i.js"}'); writeFileSync(join(at, "i.js"), `export const VERSION = "${version}";`); return dir; };
test("--new-pi: the package's own use-pi installs the version; another one loaded, in the package or in phi, is an error", t => {
	const d = mkdtempSync(join(tmpdir(), "pkg-pi-")), pkg = join(d, "pkg"), phi = withPi(join(d, "phi"), "2.0.0"); withPi(pkg, "1.0.0");
	t.after(() => rmSync(d, { recursive: true, force: true }));
	assert.throws(() => usePi(pkg, phi, "2.0.0", () => {}), /would load Pi 1\.0\.0 from .*pkg, not 2\.0\.0/);
	const calls = [], install = (cmd, a, cwd) => { calls.push([cmd, ...a].join(" ")); withPi(cwd, a.at(-1)); };
	usePi(pkg, phi, "2.0.0", install);
	assert.deepEqual(calls, ["npm run use-pi -- 2.0.0"]);
	assert.throws(() => usePi(pkg, phi, "1.0.0", install), /would load Pi 2\.0\.0 from .*phi, not 1\.0\.0/);
});
test("--new-pi: the verdict says whether the new Pi broke a file or it is red on the current one too", () => {
	const v = o => piVerdict({ to: "2", from: "1", failed: ["a", "b"], ...o });
	assert.equal(v({ still: [] }), "broken by Pi 2: a, b");
	assert.equal(v({ still: ["a", "b"] }), "red on Pi 1 too, so not the update: a, b");
	assert.equal(v({ still: ["b"] }), "broken by Pi 2: a; red on Pi 1 too, so not the update: b");
	assert.match(v({}), /not known whether Pi 1/);
	assert.match(v({ failed: [] }), /did not finish/);
});
// tools 2026-12-26: two of pi-x's nightly files were red on Pi 1.12.0 and the update's PR could not see it.
test("--new-pi: the package's nightly files run too, on no other PR; its macOS files only in the macOS job", t => {
	const d = mkdtempSync(join(tmpdir(), "pkg-tier-")); t.after(() => rmSync(d, { recursive: true, force: true }));
	mkdirSync(join(d, "tests"));
	for (const [f, tag] of [["a", "@speed pr"], ["b", "@speed nightly @real"], ["c", "@speed pr @mac"]]) writeFileSync(join(d, `tests/${f}.test.mjs`), `// @area x ${tag}\n`);
	execFileSync("git", ["-C", d, "init", "-q"]); execFileSync("git", ["-C", d, "add", "-A"]);
	assert.deepEqual(runnable(d), ["tests/a.test.mjs"]);
	assert.deepEqual(runnable(d, { newPi: true }), ["tests/a.test.mjs", "tests/b.test.mjs"]);
	assert.deepEqual(runnable(d, { newPi: true, mac: true }), ["tests/c.test.mjs"]);
	const y = readFileSync(new URL("../../.github/workflows/pr.yml", import.meta.url), "utf8"), job = /\n  package-mac:\n[\s\S]*?\n\n/.exec(y)[0];
	assert.match(job, /if: .*startsWith\(github\.head_ref, 'nightly\/pi-'\)\n\s+runs-on: macos-latest/); assert.match(job, /--new-pi --mac\n/);
	assert.match(y, /needs: \[[^\]]*\bpackage-mac\b/);
});
// tools 2026-12-26: "a file that skips itself on that PR must be named in the log, so green never hides a file that did not run".
test("a test that skipped itself is named, and a file that ran nothing is said so", async t => {
	const d = mkdtempSync(join(tmpdir(), "pkg-skip-")), list = join(d, "seen"), was = process.env.PHI_SKIPS_FILE;
	t.after(() => { if (was === undefined) delete process.env.PHI_SKIPS_FILE; else process.env.PHI_SKIPS_FILE = was; rmSync(d, { recursive: true, force: true }); });
	const put = (f, s) => writeFileSync(join(d, f), `import test from "node:test"; import { describe } from "node:test";\n${s}`);
	put("none.test.mjs", 'test("n1", { skip: "needs java" }, () => {}); test("n2", { skip: true }, () => {});');
	put("some.test.mjs", 'test("s1", t => t.skip("no login")); describe("g", () => { test("s2", () => {}); });'); put("all.test.mjs", 'test("a", () => {});');
	process.env.PHI_SKIPS_FILE = list;
	const r = await runFiles(["none", "some", "all"].map(f => `${f}.test.mjs`), { cwd: d, log: join(d, "log"), print: () => {}, freeMb: () => Infinity });
	assert.equal(r.ok, true);
	assert.deepEqual(skipLines(readFileSync(list, "utf8"), realpathSync(d)).map(l => l.replace(/^(.*? )\S*\/(?=\w+\.test)/, "$1")), ["DID NOT RUN none.test.mjs: n1 (needs java); n2", "skipped in some.test.mjs: s1 (no login)"]);
	assert.deepEqual(skipLines(JSON.stringify({ file: "/elsewhere/tmp.test.mjs", name: "x", skip: true }), realpathSync(d)), [], "a file a test made in a temp folder is not the package's");
});
test("pr.yml: pi-x's tests run on the new Pi on a Pi update's PR only", () => {
	const y = readFileSync(new URL("../../.github/workflows/pr.yml", import.meta.url), "utf8");
	assert.equal(y.match(/--new-pi' /g)?.length, 2, "the count and the run pick the same files");
	assert.match(y, /package-tests\.mjs .* --shard \S+ \S+ \}\} \$\{\{ startsWith\(github\.head_ref, 'nightly\/pi-'\) && '--new-pi' \|\| '' \}\}/);
});
