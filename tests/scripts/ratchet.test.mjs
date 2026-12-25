// @area tools @speed pr
// @passes-on-base the post-commit deploy hook is deleted (2026-12-26) and only its cases went; the other cases are unchanged
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base the hook list drops pre-push (deleted); the rule itself is unchanged.
// @passes-on-base 12-21: an example path changed to one no file has (naming plugins/remote/index.ts made this test run on every remote change); the rule is unchanged.
// brook 11-13: "i remembered we have some tests on doctor? like some test coverage... i mean this" and "yes, pls do it
// parallely": Phi is measured like mlkit (`make doctor` = tests + coverage, fails under the floors in
// tests/ratchet.json, fails on skipped tests, the floor only goes up). Agreed 11-11: "phi doctor shows two numbers,
// hotspots and coverage, with a ratchet on coverage".
// `npm run ratchet` (scripts/ratchet.mjs) runs the full suite under coverage and checks tests/ratchet.json; these cases
// are its rules, on the pure functions (no suite run here).
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { basename, join } from "node:path";
import { check, coverageFromV8, errorHead, coverageOf, isSource, isTestPath, lastRunLine, lowered, measure, parseJunit, pathMatches, raised, sourceLines, TEST_GLOBS } from "../../scripts/ratchet.mjs";
import { tests as doctorTests } from "../../scripts/doctor.mjs";

const root = new URL("../..", import.meta.url).pathname;
const cfg = JSON.parse(readFileSync(join(root, "tests/ratchet.json"), "utf8"));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const T = (name, status = "pass", file = "tests/a.test.mjs") => ({ name, file, status });
const base = () => ({ coverage: 80, tests: 100, areas: { routing: { coverage: 90, paths: ["plugins/model-chain/", "plugins/core/route-*.ts"] } }, skips: [{ test: "old", file: "tests/a.test.mjs", reason: "superseded" }], known_failures: [{ test: "bug", file: "tests/a.test.mjs", reason: "product bug: x" }] });
const green = { coverage: 80, tests: 100, areas: { routing: { pct: 90 } } };
const run = () => [T("ok"), T("old", "skip"), T("bug", "fail")];

// Floors: a number under its floor is a problem; at the floor is fine.
test("floors: coverage, each area and the test count fail under their floor, pass at it", () => {
	assert.deepEqual(check(green, run(), base()).problems, []);
	assert.match(check({ ...green, coverage: 79.7 }, run(), base()).problems[0], /coverage 79\.7% is under the floor 80%/);
	assert.match(check({ ...green, areas: { routing: { pct: 89.7 } } }, run(), base()).problems[0], /area routing: coverage 89\.7% is under the floor 90%/);
	assert.match(check({ ...green, tests: 99 }, run(), base()).problems[0], /99 tests is under the floor 100/);
	assert.match(check({ ...green, areas: { routing: { pct: null } } }, run(), base()).problems[0], /area routing: no file matches/, "an area that matches nothing is not silently green");
	assert.match(check({ ...green, coverage: null }, run(), base()).problems[0], /no coverage was measured/);
});

// brook 2026-12-02 (lead): "make the ratchet tolerate a drop of <=0.2 points as a warning, not a failure (measurement
// noise), one constant." Full runs on a loaded Mac moved coverage by 0.1-0.2 with no code change.
test("coverage noise: up to COVERAGE_NOISE under a floor is a note, more is a problem", async () => {
	const { COVERAGE_NOISE } = await import("../../scripts/ratchet.mjs");
	assert.equal(COVERAGE_NOISE, 0.2);
	const near = check({ ...green, coverage: 79.8, areas: { routing: { pct: 89.85 } } }, run(), base());
	assert.deepEqual(near.problems, []);
	assert.ok(near.notes.some(n => /coverage 79\.8% is 0\.2 under the floor 80% \(within noise\)/.test(n)), near.notes.join("; "));
	assert.ok(near.notes.some(n => /area routing/.test(n)));
	assert.match(check({ ...green, coverage: 79.7 }, run(), base()).problems[0], /under the floor 80%/);
});

// Skips: a skipped test must be on the allow-list, with a reason.
// brook 12-01: "nightly ratchet reported line coverage 37.5% vs floor 81.5% ... find the real cause". Cause: packages/
// (vendored pi-subagents + pi-computer-use, ~110k lines, owned 11-22) was counted as source; it is upstream code, not ours.
test("coverage counts our source only: vendored packages/<name>/ code is left out", () => {
	assert.ok(!isSource("plugins/subagents/backend/src/runs/foreground/subagent-executor.js"), "a package's vendored backend, run from a release");
	assert.ok(isSource("plugins/remote/not-a-file.ts"), "Phi's own code counts (a path no file has: naming a real one makes this test depend on it)");
});

test("skips: a skipped test off the allow-list fails by name; a list entry without a reason fails", () => {
	const r = check(green, [...run(), T("new skip", "skip", "tests/b.test.mjs")], base());
	assert.deepEqual(r.problems, ["skipped test not on the allow-list: tests/b.test.mjs: new skip"]);
	assert.match(check(green, [T("ok"), T("old", "skip", "tests/other.test.mjs"), T("bug", "fail")], base()).problems[0], /not on the allow-list: tests\/other\.test\.mjs: old/, "the entry names its file");
	const noReason = base(); noReason.skips[0].reason = " ";
	assert.match(check(green, run(), noReason).problems[0], /list entry "old" has no reason/);
});

// Known failures: a named list of product bugs keeps the ratchet usable; any other failure is red.
test("known failures: a listed failure is not a problem, any other failure is; one that passes again is noted", () => {
	assert.deepEqual(check(green, [...run(), T("surprise", "fail")], base()).problems, ["failed: tests/a.test.mjs: surprise"]);
	const fixed = check(green, [T("ok"), T("old", "skip"), T("bug", "pass")], base());
	assert.deepEqual(fixed.problems, []);
	assert.match(fixed.notes[0], /known failure now passes, remove it.*bug/);
});

// The floor only goes up (brook: "floor only goes up").
test("never lower: a lower floor, a removed area or a new known failure is refused; raising and shrinking are fine", () => {
	const b = base(), next = (f) => { const n = base(); f(n); return n; };
	assert.deepEqual(lowered(b, b), []);
	assert.deepEqual(lowered(undefined, b), [], "no earlier file: nothing to compare");
	assert.deepEqual(lowered(b, next(n => { n.coverage = 81; n.tests = 120; n.areas.routing.coverage = 95; n.known_failures = []; n.skips = []; })), []);
	assert.match(lowered(b, next(n => { n.coverage = 79.9; }))[0], /coverage floor lowered: 80 -> 79\.9/);
	assert.match(lowered(b, next(n => { n.tests = 99; }))[0], /tests floor lowered: 100 -> 99/);
	assert.match(lowered(b, next(n => { n.areas.routing.coverage = 89; }))[0], /area routing floor lowered: 90 -> 89/);
	assert.match(lowered(b, next(n => { delete n.areas.routing; }))[0], /area routing was removed/);
	assert.match(lowered(b, next(n => { delete n.coverage; }))[0], /coverage floor lowered/, "a deleted floor is a lowered floor");
	assert.match(lowered(b, next(n => { n.known_failures.push({ test: "another", reason: "x" }); }))[0], /known failure added: another/);
	// An area measured over a different path list is a new number: its floor may be set again.
	assert.deepEqual(lowered(b, next(n => { n.areas.routing = { coverage: 70, paths: ["plugins/core/route-*.ts"] }; })), []);
	// The one way down: a new dated `resets` entry in the same change.
	assert.deepEqual(lowered(b, next(n => { n.coverage = 70; n.resets = [{ date: "2026-11-14", who: "brook", why: "routing moved to core, measured again" }]; })), []);
	assert.match(lowered(b, next(n => { n.coverage = 70; n.resets = [{ date: "2026-11-14" }]; }))[0], /reset entry needs date, who and why/);
	assert.match(lowered({ ...b, resets: [{ date: "d", who: "brook", why: "w" }] }, b)[0], /resets entry was removed/);
});

test("never lower: tests/ratchet.json is not below git HEAD's or main's", () => {
	const at = ref => { try { return JSON.parse(execFileSync("git", ["show", `${ref}:tests/ratchet.json`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch { return undefined; } };
	for (const ref of ["HEAD", "main", "origin/main"]) assert.deepEqual(lowered(at(ref), cfg), [], `tests/ratchet.json against ${ref}`);
});

test("--raise: floors move up to what was measured, never down; fixed known failures and gone skips drop off", () => {
	const up = raised(base(), { coverage: 82.4, tests: 130, areas: { routing: { pct: 88 } } }, [T("ok"), T("bug", "pass")]);
	assert.equal(up.coverage, 82.4); assert.equal(up.tests, 130);
	assert.equal(up.areas.routing.coverage, 90, "a lower measure leaves the floor");
	assert.deepEqual(up.areas.routing.paths, base().areas.routing.paths);
	assert.deepEqual(up.known_failures, []); assert.deepEqual(up.skips, []);
	assert.deepEqual(lowered(base(), up), []);
	const same = raised(base(), { coverage: 10, tests: 1, areas: { routing: { pct: null } } }, run());
	assert.deepEqual(same, base());
});

test("the file: floors are numbers, an area is stricter, every list entry has a reason", () => {
	assert.ok(cfg.coverage > 0 && cfg.tests > 0);
	// brook 2026-12-11: the routing code (core/route-outcome.ts) moved to phi-personal with the plugins that use it; an area, when set, is stricter.
	for (const a of Object.values(cfg.areas)) assert.ok(a.paths.length && a.coverage > cfg.coverage, "an area floor is the stricter one");
	for (const e of [...cfg.skips, ...cfg.known_failures]) assert.ok(e.test && e.file && String(e.reason).trim().length > 10, JSON.stringify(e));
});

test("paths and coverage: dir/, name-*.ts and exact files; tests are not source; % is rounded down", () => {
	assert.ok(pathMatches("plugins/model-chain/router.ts", "plugins/model-chain/"));
	assert.ok(pathMatches("plugins/core/route-decide.ts", "plugins/core/route-*.ts"));
	assert.ok(!pathMatches("plugins/core/route-x/a.ts", "plugins/core/route-*.ts"));
	assert.ok(!pathMatches("plugins/core/router.ts", "plugins/core/route-*.ts"));
	assert.ok(pathMatches("plugins/core/route-outcome.ts", "plugins/core/route-outcome.ts") && !pathMatches("plugins/core/route-outcome.tsx", "plugins/core/route-outcome.ts"));
	assert.ok(isTestPath("tests/a.test.mjs") && isTestPath("packages/mackit/cli.test.mjs") && isTestPath("tests/helpers/x.mjs") && !isTestPath("plugins/core/knobs.ts"));
	assert.ok(isSource("plugins/core/knobs.ts") && isSource("scripts/doctor.mjs") && !isSource("packages/mackit/cli.test.mjs") && !isSource("README.md") && !isSource("patches/x.js"));
	const files = { "plugins/a.ts": { found: 3, hit: 2 }, "plugins/b/c.ts": { found: 7, hit: 7 }, "tests/x.test.mjs": { found: 100, hit: 0 } };
	assert.deepEqual(coverageOf(files), { pct: 90, found: 10, hit: 9, files: 2 });
	assert.equal(coverageOf({ "a.ts": { found: 3, hit: 2 } }).pct, 66.6, "66.67 rounds down: a floor is never above the measure");
	assert.equal(coverageOf(files, ["plugins/b/"]).pct, 100);
	assert.equal(coverageOf(files, ["nope/"]).pct, null);
	const m = measure(files, run(), { areas: { b: { paths: ["plugins/b/", "plugins/z-*.ts"] } } });
	assert.deepEqual(m, { coverage: 90, areas: { b: { pct: 100, files: 1, by_path: { "plugins/b/": 100, "plugins/z-*.ts": null } } }, tests: 3, pass: 1, fail: 1, skip: 1 });
});

// brook 12-01: "use the mature tool": line coverage comes from c8 over the NODE_V8_COVERAGE dir, not our own V8 parsing.
test("coverage via c8: run lines hit, an unrun function missed, a never-loaded file counted at 0", () => {
	const d = mkdtempSync(join(tmpdir(), "ratchet-c8-")), v8 = join(d, "v8");
	writeFileSync(join(d, "a.mjs"), "export function used(a) {\n\treturn a + 1;\n}\nexport function unused(a) {\n\treturn a * 2;\n}\nused(1);\n");
	writeFileSync(join(d, "b.mjs"), "export const x = 1;\n");
	execFileSync(process.execPath, [join(d, "a.mjs")], { env: { ...process.env, NODE_V8_COVERAGE: v8 } });
	const cov = coverageFromV8(v8, ["a.mjs", "b.mjs"], d);
	assert.equal(cov["a.mjs"].found, 7); assert.ok(cov["a.mjs"].hit < 7 && cov["a.mjs"].hit >= 4, JSON.stringify(cov));
	assert.deepEqual(cov["b.mjs"], { found: 1, hit: 0 });
});

// brook 2026-12-01: "Coverage 73.7% < floor 74.1%: check whether that's from the deleted code/new code". It was not:
// a process that loads a .ts file through jiti (a babel transform, no source map) reports V8 ranges over the transformed
// code under the same file URL; c8 merged them with the native run's and a file covered 202/205 alone read 115/205 in
// the full run. Those results are left out; the native type-stripped runs measure the file.
test("coverage via c8: a jiti-transformed copy of a .ts file does not pull its measured coverage down", async () => {
	const d = mkdtempSync(join(tmpdir(), "ratchet-jiti-")), v8 = join(d, "v8");
	writeFileSync(join(d, "m.ts"), "import crypto from 'node:crypto';\nexport const id = () => crypto.randomUUID();\nexport function a(x: number): number {\n\treturn x + 1;\n}\nexport function b(x: number): number {\n\treturn x * 2;\n}\n" + Array.from({ length: 30 }, (_, i) => `export function f${i}(x: number): number {\n\tconst y: number = x + ${i};\n\treturn y * 2;\n}\n`).join(""));
	writeFileSync(join(d, "native.mjs"), "import * as M from './m.ts'; import { a, b, id } from './m.ts'; a(1); b(2); id(); for (const k of Object.keys(M)) M[k](1);\n");
	writeFileSync(join(d, "viajiti.mjs"), `import { createJiti } from ${JSON.stringify(join(root, "node_modules/jiti/lib/jiti.mjs"))}; const m = await createJiti(import.meta.url, { moduleCache: false }).import('./m.ts'); m.a(1);\n`);
	for (const f of ["native.mjs", "viajiti.mjs"]) execFileSync(process.execPath, [join(d, f)], { env: { ...process.env, NODE_V8_COVERAGE: v8 } });
	const cov = coverageFromV8(v8, ["m.ts"], d);
	assert.equal(cov["m.ts"].hit, cov["m.ts"].found, JSON.stringify(cov));
});

test("junit: pass, fail and skip per test case; a name holding > and quotes; describe() names join; paths are repo-relative", () => {
	const xml = `<?xml version="1.0" encoding="utf-8"?>
<testsuites>
	<testcase name="a -> b: it&apos;s &quot;fine&quot; &amp; x > y" time="0.1" classname="test" file="/repo/tests/a.test.mjs"/>
	<testcase name="broken" time="0.1" classname="test" file="/repo/tests/a.test.mjs">
		<failure type="testCodeFailure" message="1 !== 2">
trace with <testcase name="fake"/> inside
		</failure>
	</testcase>
	<testcase name="later" time="0" classname="test" file="/repo/tests/b.test.mjs">
		<skipped type="skipped" message="needs X=1"/>
	</testcase>
	<testsuite name="group" time="1" tests="1">
		<testcase name="inner" time="0.1" classname="test" file="/repo/tests/b.test.mjs"/>
	</testsuite>
	<testcase name="after" time="0.1" classname="test" file="/repo/tests/b.test.mjs"/>
</testsuites>`;
	assert.deepEqual(parseJunit(xml, "/repo"), [
		{ name: `a -> b: it's "fine" & x > y`, file: "tests/a.test.mjs", status: "pass" },
		{ name: "broken", file: "tests/a.test.mjs", status: "fail", error: "1 !== 2" },
		{ name: "later", file: "tests/b.test.mjs", status: "skip", reason: "needs X=1" },
		{ name: "group > inner", file: "tests/b.test.mjs", status: "pass" },
		{ name: "after", file: "tests/b.test.mjs", status: "pass" },
	]);
});

// Doctor stays runtime health; it gains one line read from the last ratchet result.
test("doctor: one `tests` line from the last ratchet run: when, pass/fail, coverage; 'never run' without a result", () => {
	const d = mkdtempSync(join(tmpdir(), "phi-ratchet-")), f = join(d, "last.json");
	assert.equal(lastRunLine(f), "never run (npm run ratchet)");
	assert.deepEqual(doctorTests({ ratchetFile: f }), { part: "tests", ok: true, msg: "never run (npm run ratchet)" });
	const at = new Date(2026, 10, 13, 14, 5).toISOString();
	writeFileSync(f, JSON.stringify({ at, ok: true, pass: 2075, fail: 3, known_fail: 3, coverage: 81.6 }));
	assert.equal(lastRunLine(f), "last ratchet run 2026-11-13 14:05, 2075 pass / 3 fail (3 known), coverage 81.6%");
	writeFileSync(f, JSON.stringify({ at, ok: false, pass: 10, fail: 1, known_fail: 0, coverage: 50 }));
	const red = doctorTests({ ratchetFile: f });
	assert.match(red.msg, /10 pass \/ 1 fail, coverage 50%, RED/);
	assert.equal(red.ok, true, "doctor reports; the ratchet is what fails");
});

test("wiring: npm run ratchet exists, is not in a git hook, writes to a git-ignored path; its globs cover every test file", () => {
	assert.equal(pkg.scripts.ratchet, "node scripts/ratchet.mjs");
	assert.match(readFileSync(join(root, "scripts/ratchet.mjs"), "utf8"), /yieldToHub\(\)/, "lowered (the hub goes first)");
	for (const h of ["pre-commit", "post-merge"]) assert.doesNotMatch(readFileSync(join(root, "scripts/git-hooks", h), "utf8"), /ratchet/, h);
	assert.match(readFileSync(join(root, ".gitignore"), "utf8"), /^\.ratchet\/$/m);
	// Every test file the repo's runner knows is inside those globs (so ratchet and test-run agree on the suite).
	const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(f => /\.test\.(mjs|ts|js)$/.test(f));
	const inGlobs = f => /^tests\/([^/]+\/){0,5}[^/]+\.test\.[^/]+$/.test(f) || /^packages\/[^/]+\/[^/]+\.test\.[^/]+$/.test(f) || /^state\/[^/]+\.test\.[^/]+$/.test(f);
	assert.deepEqual(tracked.filter(f => !inGlobs(f)), []);
});

// brook 2026-11-20 (4u: "5 failures that read .active" in npm run ratchet): the suite ran with the caller's
// PI_SUBAGENT_PARENT_SESSION, so account routing counted every test request as that parent's seat. Rule: the suite's
// env drops every PI_SUBAGENT* variable, like test-run's childEnv.
test("the suite env drops every PI_SUBAGENT* variable", async () => {
	const { suiteEnv } = await import("../../scripts/ratchet.mjs");
	const e = suiteEnv({ PI_SUBAGENT_CHILD: "1", PI_SUBAGENT_PARENT_SESSION: "p", PI_SUBAGENTS_X: "y", NODE_TEST_CONTEXT: "c", HOME: "/h" }, "/v8");
	assert.deepEqual({ ...e, PHI_HOME: undefined }, { HOME: "/h", TMPDIR: e.TMPDIR, NODE_V8_COVERAGE: "/v8", PHI_PACKAGES: "", PHI_HOME: undefined });
	assert.match(e.TMPDIR, /\/pt\/\d+-\w{6}(\/|$)/, "the run's own temp root");
});

// brook 2026-12-11: "the base suite must run hermetic, with no personal package and no live config, and phi-personal's
// suite runs separately against the base." The 12-10 nightly ran the suite with this Mac's Pi settings (phi-personal's
// plugins) and ~/.phi/config.json (personal keys): 21 base tests red that CI passed. The suite env names no package and
// a fresh empty home, whatever the caller's env says.
test("the suite env: no personal package, no live ~/.phi", async () => {
	const { suiteEnv } = await import("../../scripts/ratchet.mjs");
	const e = suiteEnv({ PHI_PACKAGES: "/live/personal", PHI_HOME: "/Users/x/.phi", HOME: "/h" }, "/v8");
	assert.equal(e.PHI_PACKAGES, "");
	assert.notEqual(e.PHI_HOME, "/Users/x/.phi");
	assert.match(e.PHI_HOME, /phi-test-home-/);
});

test("the suite env cleans only its own homes on exit, including failed runs", t => {
	const dir = mkdtempSync(join(tmpdir(), "suite-owner-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const script = `
		import { suiteEnv } from "./scripts/ratchet.mjs";
		import { mkdirSync, renameSync, writeFileSync } from "node:fs";
		import { join } from "node:path";
		const listeners = process.listenerCount("exit");
		const homes = new Set();
		const count = 3;
		for (let i = 0; i < count; i++) {
			const env = suiteEnv(process.env, "");
			homes.add(env.PHI_HOME);
			writeFileSync(join(env.PHI_HOME, "fixture"), String(i));
			env.PHI_HOME = process.env.PHI_HOME;
		}
		if (homes.size !== count || process.listenerCount("exit") > listeners + 1) throw Error("expected isolated homes and one cleanup");
		const replaced = suiteEnv(process.env, "").PHI_HOME;
		renameSync(replaced, join(process.env.PHI_HOME, "moved"));
		mkdirSync(replaced);
		writeFileSync(join(replaced, "keep"), "replacement");
		process.stdout.write(replaced);
		process.exitCode = Number(process.argv[1]);
	`;
	for (const status of [0, 1]) {
		const scratch = mkdtempSync(join(dir, "case-"));
		const keep = mkdtempSync(join(scratch, "phi-test-home-"));
		writeFileSync(join(keep, "keep"), "caller");
		const result = spawnSync(process.execPath, ["--input-type=module", "-e", script, String(status)], {
			cwd: root, encoding: "utf8", env: { ...process.env, TMPDIR: scratch, PHI_HOME: keep },
		});
		assert.equal(result.status, status, result.stderr);
		const replaced = basename(result.stdout);
		assert.deepEqual(readdirSync(scratch).sort(), [basename(keep), replaced].sort());
		assert.equal(readFileSync(join(scratch, replaced, "keep"), "utf8"), "replacement");
		assert.equal(readFileSync(join(keep, "keep"), "utf8"), "caller");
	}
});

// brook 2026-12-14 (audit): the nightly's worktree is in $TMPDIR (/var/folders/...), node's junit names files by their real
// path (/private/var/...), so they stayed absolute, never matched the flaky list, and flaky files were bisected as broken.
test("parseJunit: a file under a symlinked dir (macOS /var -> /private/var) is relative to it", () => {
	const d = mkdtempSync(join(tmpdir(), "phi-junit-")), real = realpathSync(d);
	const xml = `<testsuites><testcase name="t" file="${real}/tests/a.test.mjs"><failure message="m"/></testcase></testsuites>`;
	assert.equal(parseJunit(xml, d)[0].file, "tests/a.test.mjs");
});

// brook 2026-12-14 (audit): the nightly's term/settings reds (blamed on #260) were state leaking between test files through
// the one PHI_HOME of the full run (kv term-ui written by flow-term-otty). Rule: in the suite every test file gets its own
// empty PHI_HOME.
// brook 2026-12-17 (nightly 12-16 red: flow-hermetic-home saw the real HOME): "one preload, one path". The suite
// preloads the same tests/helpers/hermetic.mjs as the PR runner, so each file gets one temp HOME, Pi agent dir and PHI_HOME,
// and a file tagged @real keeps the real paths.
test("the suite gives every test file its own temp HOME; a @real file keeps the real one", async () => {
	const { suiteEnv, suitePreload } = await import("../../scripts/ratchet.mjs");
	const d = mkdtempSync(join(tmpdir(), "phi-own-home-"));
	const body = `import test from "node:test"; test("t", () => { console.log("HOME=" + process.env.HOME + " PHI=" + process.env.PHI_HOME + " PI=" + process.env.PI_CODING_AGENT_DIR); });`;
	for (const n of ["a", "b"]) writeFileSync(join(d, `${n}.test.mjs`), `// @area tools @speed commit\n${body}`);
	writeFileSync(join(d, "r.test.mjs"), `// @area tools @speed nightly @real\n${body}`);
	const root = new URL("../../", import.meta.url).pathname;
	const run = f => execFileSync(process.execPath, [...suitePreload(root), "--test", "--test-reporter=spec", join(d, f)], { cwd: d, env: suiteEnv({ ...process.env, HOME: userInfo().homedir }, ""), encoding: "utf8" });
	const [a, b] = ["a", "b"].map(f => /HOME=(\S+) PHI=(\S+) PI=(\S+)/.exec(run(`${f}.test.mjs`)).slice(1));
	assert.notEqual(a[0], b[0], "each file its own home");
	for (const [home, phi, pi] of [a, b]) {
		assert.match(home, /\/h$/);
		assert.equal(phi, join(home, ".phi")); assert.equal(pi, join(home, ".pi/agent"));
	}
	assert.match(run("r.test.mjs"), new RegExp(`HOME=${userInfo().homedir} `), "@real keeps the real HOME");
});

// brook 2026-11-22: "do all, you decide". The full run reruns each file with a failure once alone; a file that then
// passes is flaky: its failures do not make the ratchet red, and it is listed (last.json `flaky`, timings flaky:true).
test("flaky files: failures in a file that passed alone become 'flaky', not 'fail'", async () => {
	const { applyFlaky } = await import("../../scripts/ratchet.mjs");
	const tests = [{ file: "a", name: "x", status: "fail" }, { file: "b", name: "y", status: "fail" }, { file: "a", name: "z", status: "pass" }];
	const out = applyFlaky(tests, ["a"]);
	assert.deepEqual(out.map(t => t.status), ["flaky", "fail", "pass"]);
	assert.deepEqual(check(measure({}, out, { areas: {} }), out, { coverage: 0, tests: 0, areas: {} }).problems.filter(p => p.startsWith("failed")), ["failed: b: y"]);
});

// brook 12-08: "the nightly hasn't finished since 12-06 ... a per-file timeout so one hang can't stall the run, and the
// run ends with a result line". A hung test must not hold the suite: it is killed when it prints nothing for stallMs.
test("a suite that hangs is killed after the stall time and reported, not waited for", async () => {
	const { runSuite } = await import("../../scripts/ratchet.mjs");
	const dir = mkdtempSync(join(tmpdir(), "ratchet-stall-"));
	const t0 = Date.now();
	const r = await runSuite(dir, { cmd: ["-e", "console.log('✔ one'); setInterval(() => {}, 1000)"], stallMs: 400 });
	assert.match(r.stalled, /no test result/);
	assert.ok(Date.now() - t0 < 10_000);
	assert.match(readFileSync(join(dir, "last.log"), "utf8"), /✔ one/);
	const ok = await runSuite(dir, { cmd: ["-e", "console.log('✔ one')"], stallMs: 5000 });
	assert.equal(ok.stalled, undefined); assert.equal(ok.code, 0);
});

// brook 12-08: the stall report names the test file that never finished (the 12-07 and 12-08 nights both hung near result 1000).
test("the stall message names the test file still running", async () => {
	const { runSuite } = await import("../../scripts/ratchet.mjs");
	const dir = mkdtempSync(join(tmpdir(), "ratchet-stall-"));
	const f = join(dir, "hang.test.mjs"); writeFileSync(f, "setInterval(() => {}, 1000)");
	const r = await runSuite(dir, { cmd: [f], stallMs: 400 });
	assert.match(r.stalled, /still running: .*hang\.test\.mjs/);
});

// brook 12-20 (via tools): a nightly failure kept only its first line ("Expected values to be strictly equal:"), so it could
// not be matched to its cause (account-signin, 12-19). Rule: a failed test keeps the first lines of its error (empty lines
// dropped, at most 6 lines and 600 chars), and the ratchet's "failed:" line prints them indented under the test.
test("a failure keeps the head of its error, capped, and the failed: line shows it", () => {
	const msg = "Expected values to be strictly equal:\n\n+ actual - expected\n\n+ 'list: 2016 px'\n- ''\nline 7\nline 8";
	const xml = `<testsuites><testcase name="t" file="/repo/tests/a.test.mjs"><failure message="${msg.replace(/'/g, "&apos;")}"/></testcase></testsuites>`;
	const [t] = parseJunit(xml, "/repo");
	assert.equal(t.error, "Expected values to be strictly equal:\n+ actual - expected\n+ 'list: 2016 px'\n- ''\nline 7\nline 8");
	assert.equal(errorHead("x".repeat(2000)).length, 600);
	assert.equal(errorHead("a\nb\nc\nd\ne\nf\ng\nh").split("\n").length, 6);
	const p = check(green, [...run(), t], base()).problems.find(x => x.startsWith("failed:"));
	assert.equal(p, "failed: tests/a.test.mjs: t\n    Expected values to be strictly equal:\n    + actual - expected\n    + 'list: 2016 px'\n    - ''\n    line 7\n    line 8");
});
