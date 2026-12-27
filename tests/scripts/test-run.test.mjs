// @area tools @speed pr
// @passes-on-base 2026-12-26 only the check of the removed PDF limit is gone
// @passes-on-base 2026-12-26: only the cases of the removed commit mode were dropped
// @passes-on-base the test of the nightly Stryker step is removed with that step; nothing new to fail
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-10: "#2 okay. #3 yes, you just decide. optimize these all" — tests and deploy fast and hard to misuse:
// a wrong command is rejected (`test-run.mjs fast` once silently ran all ~317 files and hung), every fast file has a
// 30 s timeout that names the file, every run appends {at, name, ms, ok} to ~/.phi/timings.jsonl, --slowest reports.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, chmodSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { parseArgs, runFiles, slowest, tagsOf, BUDGET, budgetVerdict, filesFor, runJobs, BROWSER_JOBS } from "../../scripts/test-run.mjs";

const script = new URL("../../scripts/test-run.mjs", import.meta.url).pathname;

test("a positional or unknown argument is refused with a hint, never runs everything", () => {
	assert.throws(() => parseArgs(["fast"]), /did you mean --tier commit\?/);
	assert.throws(() => parseArgs(["--grp", "commit"]), /did you mean --tier commit\?/);
	assert.throws(() => parseArgs(["--tier", "fast"]), /did you mean --tier commit\?/);
	assert.throws(() => parseArgs(["--group", "commit"]), /did you mean --tier commit\?/, "the old flag is gone");
	assert.deepEqual(parseArgs(["--tier", "commit"]).tier, "commit");
	const r = spawnSync(process.execPath, [script, "fast"], { encoding: "utf8", timeout: 10_000 });
	assert.equal(r.status, 2);
	assert.match(r.stderr, /did you mean --tier commit\?/);
});

test("a hanging file fails with its name after the per-file timeout, and every file is timed", async () => {
	const dir = mkdtempSync(join(tmpdir(), "tr-")), log = join(dir, "t.jsonl");
	writeFileSync(join(dir, "hang.test.mjs"), "import test from 'node:test'; test('hang', () => new Promise(() => setInterval(() => {}, 1000)));");
	writeFileSync(join(dir, "ok.test.mjs"), "import test from 'node:test'; test('ok', () => {});");
	const out = [];
	const r = await runFiles([join(dir, "hang.test.mjs"), join(dir, "ok.test.mjs")], { cwd: dir, timeoutMs: 1500, log, print: s => out.push(s) });
	assert.equal(r.ok, false);
	assert.deepEqual(r.failed, [join(dir, "hang.test.mjs")]);
	assert.match(out.join("\n"), /hang\.test\.mjs.*timed out after 1\.5 s/);
	const rows = readFileSync(log, "utf8").trim().split("\n").map(JSON.parse);
	assert.deepEqual(rows.map(x => [x.name, x.ok]).sort(), [[join(dir, "hang.test.mjs"), false], [join(dir, "ok.test.mjs"), true]]);
	assert.ok(rows.every(x => typeof x.ms === "number" && x.at));
});

// brook 2026-12-03 (test tiers): "Exactly 4 numbers, in one place: commit budget 30 s (10 s since 2026-12-09), ci budget 5 min, night budget
// 60 min (whole-tier wall time), hang timeout 3 min per file (kill + report). Tier over budget -> warning that lists the
// 10 slowest files of that run; over 2x budget -> fail. Hang timeout always kills."
// brook 2026-12-16 (hub testing.md 7f0c2b1): "the pr budget is now 3 min".
test("tier budgets: the four numbers, and none of the old per-file timeouts", () => {
	assert.deepEqual(BUDGET, { commitMs: 10_000, prMs: 180_000, nightlyMs: 3_600_000, hangMs: 180_000 });
	const src = readFileSync(script, "utf8");
	for (const old of ["FILE_TIMEOUT_MS", "SLOW_TIMEOUT_MS", "FAST_BUDGET_MS", "GATE_FILE_MS", "GATE_TIER_MS", "STAGED_FILE_MS"]) assert.ok(!src.includes(old), old);
});

test("tier budgets: within = ok, over 1x = warning with the 10 slowest files, over 2x = failure", () => {
	const rows = Array.from({ length: 12 }, (_, i) => ({ name: `f${i}`, ms: i * 100, rssMb: 50 + i }));
	assert.equal(budgetVerdict("commit", 10_000, rows).level, "ok");
	const w = budgetVerdict("commit", 10_001, rows);
	assert.equal(w.level, "warn");
	assert.match(w.message, /OVER BUDGET \(warning\): tier commit took 10\.0 s \(budget 10 s\)/);
	const listed = w.message.split("\n").slice(1);
	assert.equal(listed.length, 10);
	assert.match(listed[0], /1100 ms\s+61 MB\s+f11$/);
	assert.ok(!w.message.includes(" f1\n") && !/ f0$/m.test(w.message), "only the 10 slowest");
	assert.equal(budgetVerdict("commit", 20_000, rows).level, "warn", "exactly 2x still warns");
	assert.match(budgetVerdict("commit", 20_001, rows).message, /OVER 2x BUDGET \(fails\)/);
	assert.equal(budgetVerdict("commit", 20_001, rows).level, "fail");
	assert.equal(budgetVerdict("pr", 600_001).level, "fail");
	assert.equal(budgetVerdict("nightly", 3_600_001).level, "warn");
	assert.match(src(), /v\.level === "fail"[^\n]*r\.ok = false/, "a 2x overrun fails the run");
});
const src = () => readFileSync(script, "utf8");

// brook 2026-12-04: except the base check, where a file still running after BASE_FILE_MS counts as failing there (PR #105
// waited 2 x 180 s for tests that hang on the base).
test("hang timeout: the default per-file kill is BUDGET.hangMs, in every mode but the base check", () => {
	assert.match(src(), /timeoutMs = BUDGET\.hangMs/);
	assert.deepEqual(src().match(/timeoutMs: \w+/g), ["timeoutMs: fileMs"], "only the base check passes its own timeout");
});

test("resource recording: each file's row carries wall ms, CPU ms and peak RSS MB from the child", async () => {
	const dir = mkdtempSync(join(tmpdir(), "tr-")), log = join(dir, "t.jsonl");
	writeFileSync(join(dir, "mem.test.mjs"), "import test from 'node:test'; test('m', () => { globalThis.keep = Buffer.alloc(150 * 2 ** 20, 1); let x = 0; for (let i = 0; i < 2e7; i++) x += i; });");
	const r = await runFiles([join(dir, "mem.test.mjs")], { cwd: dir, log, print: () => {} });
	assert.equal(r.ok, true);
	const [row] = readFileSync(log, "utf8").trim().split("\n").map(JSON.parse);
	assert.ok(row.ms > 0 && row.cpuMs > 0, JSON.stringify(row));
	assert.ok(row.rssMb >= 150, `peak RSS ${row.rssMb} MB covers the 150 MB buffer`);
});

test("tag selection: commit tier = commit files; pr = commit + pr; nightly = all three", () => {
	const commit = filesFor({ tier: "commit" }), ci = filesFor({ tier: "pr" }), night = filesFor({ tier: "nightly" });
	assert.ok(commit.length > 0 && commit.every(f => tagsOf(f).speed === "commit"));
	assert.ok(commit.every(f => ci.includes(f)) && ci.some(f => tagsOf(f).speed === "pr") && !ci.some(f => tagsOf(f).speed === "nightly"));
	assert.ok(ci.every(f => night.includes(f)) && night.some(f => tagsOf(f).speed === "nightly"));
});

test("--slowest lists the 10 slowest names and anything 2x slower than its median", () => {
	const rows = [];
	for (let i = 0; i < 12; i++) rows.push({ at: `2026-11-10T00:00:${String(i).padStart(2, "0")}Z`, name: `f${i}`, ms: i * 100, ok: true });
	for (const ms of [100, 110, 90, 400]) rows.push({ at: "2026-11-10T01:00:00Z", name: "regress", ms, ok: true });
	const r = slowest(rows);
	assert.equal(r.top.length, 10);
	assert.equal(r.top[0].name, "f11");
	assert.deepEqual(r.slower.map(x => x.name), ["regress"]);
});

test("@mac files are found by tag (skipped in CI)", () => {
	assert.equal(tagsOf("tests/scripts/test-run.test.mjs").mac, false);
});

// brook 11-20: "7 tests fail in --area models after commit 970fe046" — run from inside a subagent, the runner leaked
// PI_SUBAGENT_CHILD / PI_SUBAGENT_PARENT_SESSION into test files, so the tests saw a helper child (parent's account,
// no model sync). Test files never inherit the caller's subagent identity
// (3b9c7156; a830a14f: routing counted every test request as that helper's seat).
test("test files do not inherit the caller's subagent identity", async () => {
	const { childEnv } = await import("../../scripts/test-run.mjs");
	const saved = { ...process.env };
	Object.assign(process.env, { PI_SUBAGENT_CHILD: "1", PI_SUBAGENT_PARENT_SESSION: "p", PI_SUBAGENT_RUNNER_PID: "1" });
	try { const e = childEnv(); assert.ok(!Object.keys(e).some(k => k.startsWith("PI_SUBAGENT"))); }
	finally { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); }
});

// brook 12-01 + mlinfra 12-09 incident: inside a commit hook git exports GIT_DIR/GIT_INDEX_FILE/GIT_WORK_TREE; a test's
// temp-repo git call then hit the real repo (commits deleting every file, core.bare = true). Test files get no GIT_*,
// so a git call in a temp dir stays in the temp dir.
// @passes-on-base childEnv already drops GIT_* (12-01); this pins it with a real git call.
test("under a commit hook's GIT_* env, a test's temp-repo git call cannot touch the real repo", async () => {
	const { childEnv } = await import("../../scripts/test-run.mjs");
	const real = mkdtempSync(join(tmpdir(), "real-")), tmp = mkdtempSync(join(tmpdir(), "tmp-"));
	spawnSync("git", ["init", "-q", real]);
	const saved = { ...process.env };
	Object.assign(process.env, { GIT_DIR: join(real, ".git"), GIT_INDEX_FILE: join(real, ".git/index"), GIT_WORK_TREE: real });
	try {
		const e = childEnv();
		assert.ok(!Object.keys(e).some(k => k.startsWith("GIT_")));
		const r = spawnSync("git", ["init", "-q"], { cwd: tmp, env: e, encoding: "utf8" });
		assert.equal(r.status, 0, r.stderr);
		const bare = spawnSync("git", ["config", "core.bare"], { cwd: real, env: childEnv(), encoding: "utf8" }).stdout.trim();
		assert.equal(bare, "false", "the real repo stays a work tree");
		assert.ok(existsSync(join(tmp, ".git")), "the temp dir got its own repo");
	} finally { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); }
});

// brook 2026-11-22: "do all, you decide" (flaky suite: parallel load, fixed waits, real external programs).
// A failing file is rerun once alone; passing on the rerun makes it 'flaky' (listed, logged with flaky:true), not a failure.
test("a file that fails then passes alone is flaky, not failed, and is logged with flaky:true", async () => {
	const dir = mkdtempSync(join(tmpdir(), "tr-")), log = join(dir, "t.jsonl"), mark = join(dir, "seen");
	writeFileSync(join(dir, "flip.test.mjs"), `import test from 'node:test'; import { existsSync, writeFileSync } from 'node:fs';
test('flip', () => { if (!existsSync(${JSON.stringify(mark)})) { writeFileSync(${JSON.stringify(mark)}, '1'); throw Error('first run fails'); } });`);
	writeFileSync(join(dir, "bad.test.mjs"), "import test from 'node:test'; test('bad', () => { throw Error('always'); });");
	const out = [];
	const r = await runFiles([join(dir, "flip.test.mjs"), join(dir, "bad.test.mjs")], { cwd: dir, log, print: s => out.push(s) });
	assert.equal(r.ok, false);
	assert.deepEqual(r.failed, [join(dir, "bad.test.mjs")]);
	assert.deepEqual(r.flaky, [join(dir, "flip.test.mjs")]);
	assert.match(out.join("\n"), /FLAKY .*flip\.test\.mjs/);
	const rows = readFileSync(log, "utf8").trim().split("\n").map(JSON.parse);
	assert.ok(rows.some(x => x.name === join(dir, "flip.test.mjs") && x.flaky === true && x.ok === true));
});

// brook 12-14 (testing.md rule 8, "one flaky test must not block everyone"): in the gate a file the change touched must
// pass (no rerun); any other failing file gets one rerun alone and a pass makes it flaky, not failed; a quarantined file
// runs, reported, never blocking. Two fails = red.
test("the gate: a touched test file is red on its first failure; others rerun once; quarantined ones never block", async () => {
	const { gatePolicy } = await import("../../scripts/test-run.mjs");
	const dir = mkdtempSync(join(tmpdir(), "tr-")), log = join(dir, "t.jsonl");
	const flip = n => { const mark = join(dir, `${n}.seen`); writeFileSync(join(dir, `${n}.test.mjs`), `import test from 'node:test'; import { existsSync, writeFileSync } from 'node:fs';
test('flip', () => { if (!existsSync(${JSON.stringify(mark)})) { writeFileSync(${JSON.stringify(mark)}, '1'); throw Error('first run fails'); } });`); return `${n}.test.mjs`; };
	const own = flip("own"), other = flip("other"), once = flip("once"), q = "q.test.mjs", said = [], bad = "bad.test.mjs";
	writeFileSync(join(dir, q), "import test from 'node:test'; test('q', () => { throw Error('always'); });");
	writeFileSync(join(dir, bad), "import test from 'node:test'; test('bad', () => { throw Error('always'); });");
	const policy = gatePolicy([own, "plugins/x.ts"], [q, once, own]);
	assert.deepEqual(policy.nonBlocking, [q, once], "the PR's own test file is never quarantined by its own PR");
	const r = await runFiles([own, other, q, once, bad], { cwd: dir, log, ...policy, print: s => said.push(s) });
	assert.deepEqual(r.failed.sort(), [bad, own].sort(), "the touched file fails at once; a file failing twice is red");
	assert.deepEqual(r.flaky, [other]);
	assert.match(r.why[other], /first run fails/, "the failure line goes with the quarantine entry");
	assert.deepEqual([r.reported.toSorted(), r.redTwice], [[once, q], [q]]);
	assert.deepEqual(said.filter(s => s.startsWith("::warning")).map(s => /file=([^,]+),title=Quarantined test red twice::.*always/.exec(s)?.[1]), [q], "red twice: a warning that names it; once: none");
	for (const f of [other, once]) assert.ok(said.some((s, i) => new RegExp(`(FLAKY|QUARANTINED) ${f}`).test(s) && /first run fails[\s\S]*\.test\.mjs:\d+/.test(s + said[i + 1])), `${f}: its failure is in the log, with the line`);
});

// brook 12-14: a file flaky once is quarantined (scripts/quarantine.mjs); quarantined files leave local tier and area runs
// (the gate's --affected run and the nightly keep them).
test("quarantined files leave local tier runs; the gate's affected run keeps them", async () => {
	const { quarantined, filesFor } = await import("../../scripts/test-run.mjs");
	for (const f of quarantined()) { assert.ok(!filesFor({}).includes(f), f); if (!tagsOf(f).nightly && !tagsOf(f).mac) assert.ok(filesFor({ tier: "pr", ci: true, withQuarantined: true }).includes(f), f); }
	assert.equal(parseArgs(["--tier", "pr", "--affected", "--flaky-out", "f.jsonl", "--base", "abc"]).affected, true);
});

// brook 2026-11-22: browser (playwright) files run 2 at a time, the rest at full width; the LibreOffice document
// journey is `@nightly`: out of every tier and area run, only the nightly full run has it. (repo split 12-10: the LibreOffice
// journey used the accounts hub and went with it; the file-preview formats file is the nightly example now.)
test("browser files get their own low concurrency; @nightly files are left out of tier runs", async () => {
	const { BROWSER_JOBS, isBrowserTest, filesFor } = await import("../../scripts/test-run.mjs");
	assert.equal(BROWSER_JOBS, 2, 'brook 11-27 (test audit step 7): stays 2 until the ui-phone area is green at 4 (11-29: 7 files red at 4, 3 at 2 under load)');
	assert.equal(isBrowserTest("tests/remote/hub/flow-editor.test.mjs"), true);
	assert.equal(isBrowserTest("tests/scripts/test-run.test.mjs"), false);
	assert.equal(tagsOf("tests/remote/files/flow-file-preview-formats.test.mjs").nightly, true);
	assert.ok(!filesFor({ tier: "pr" }).includes("tests/remote/files/flow-file-preview-formats.test.mjs"));
	assert.ok(!filesFor({ areas: ["relay/pins"] }).includes("tests/remote/files/flow-file-preview-formats.test.mjs"));
});

// brook 11-27 ("do all", test audit step 2): the soak, the pixel diff and the LibreOffice preview journey run nightly only
// (@nightly), out of the PR gate; flow-pdf-pages stays in the gate.
test("soak, pixels and LibreOffice previews are nightly", async () => {
	const { filesFor } = await import("../../scripts/test-run.mjs");
	const tier = filesFor({ tier: "pr" });
	for (const f of ["tests/remote/hub/flow-soak.test.mjs", "tests/remote/web/flow-ui-net-pixels.test.mjs", "tests/remote/files/flow-file-preview-formats.test.mjs"]) {
		assert.equal(tagsOf(f).nightly, true, f);
		assert.ok(!tier.includes(f), f);
	}
});

// brook 11-27 (test audit step 8): new or changed test files must fail on the merge base (proof that each new test checks
// something). Pure deletions and renames are skipped; `// @passes-on-base <reason>` opts a file out.
test("fails-on-base: which files are checked", async () => {
	const { testsToCheck } = await import("../../scripts/test-run.mjs");
	const src = { "tests/a.test.mjs": "x", "tests/b.test.mjs": "// @passes-on-base refactor only\nx", "tests/c.test.mjs": "y" };
	const diff = ["A\ttests/a.test.mjs", "M\ttests/b.test.mjs", "D\ttests/d.test.mjs", "R100\ttests/old.test.mjs\ttests/e.test.mjs", "M\ttests/c.test.mjs", "M\tplugins/x.ts", "A\ttests/helpers/h.mjs"];
	assert.deepEqual(testsToCheck(diff, f => src[f] ?? ""), ["tests/a.test.mjs", "tests/c.test.mjs"]);
});

// brook 2026-12-02 (test cost, PR #74): retagging ~400 files (`@speed fast` -> `@group commit`) changed only the head
// comment; those are not new tests and are not checked on the base.
test("fails-on-base: a change to the comment lines only (a retag) is not checked", async () => {
	const { testsToCheck } = await import("../../scripts/test-run.mjs");
	const diff = ["M\ttests/a.test.mjs", "M\ttests/b.test.mjs"];
	const changed = { "tests/a.test.mjs": ["// @area x @speed commit"], "tests/b.test.mjs": ["// @area x @speed commit", "test('t', () => 1);"] };
	assert.deepEqual(testsToCheck(diff, () => "x", f => changed[f]), ["tests/b.test.mjs"]);
});

// brook 2026-12-06 ("use the new name, delete the old one"): a change that only swaps the old name for the new
// one (the changed lines pair up once the old name reads phi/Phi/PHI) is a rename, not a new test.
test("fails-on-base: a change that only renames to phi is not checked", async () => {
	const { testsToCheck } = await import("../../scripts/test-run.mjs");
	const diff = ["M\ttests/a.test.mjs", "M\ttests/b.test.mjs"];
	const old = "p" + "ix", Old = "P" + "ix", OLD = "P" + "IX";
	const changed = { "tests/a.test.mjs": [`x ${old}-auto ${OLD}_HOME ${Old}`, "x phi-auto PHI_HOME Phi"], "tests/b.test.mjs": [`x ${old}`, "y phi"] };
	assert.deepEqual(testsToCheck(diff, () => "x", f => changed[f]), ["tests/b.test.mjs"]);
});

test("fails-on-base: a new test passing on the base is reported, one failing there is fine", async () => {
	const { failsOnBase } = await import("../../scripts/test-run.mjs");
	// brook 2026-12-02: run from the pre-commit hook, GIT_DIR/GIT_INDEX_FILE leaked into these git calls and committed
	// "base" (every file deleted) to the real repo. The scratch repo gets an env without GIT_*.
	const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
	const repo = mkdtempSync(join(tmpdir(), "fob-")), g = (...a) => spawnSync("git", a, { cwd: repo, encoding: "utf8", env });
	g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
	writeFileSync(join(repo, "m.mjs"), "export const f = () => 1;\n"); g("add", "."); g("commit", "-qm", "base");
	const base = g("rev-parse", "HEAD").stdout.trim();
	writeFileSync(join(repo, "m.mjs"), "export const f = () => 2;\n");
	mkdirSync(join(repo, "tests"));
	writeFileSync(join(repo, "tests/new.test.mjs"), "import test from 'node:test'; import assert from 'node:assert'; import { f } from '../m.mjs'; test('t', () => assert.equal(f(), 2));");
	writeFileSync(join(repo, "tests/weak.test.mjs"), "import test from 'node:test'; test('t', () => {});");
	const r = await failsOnBase(["tests/new.test.mjs", "tests/weak.test.mjs"], base, repo);
	assert.deepEqual(r, ["tests/weak.test.mjs"]);
});

// brook 2026-12-09 (Goal 2, replaces 11-24's DGX-first): "PR CI on GitHub-hosted ubuntu-latest ... Keep the self-hosted
// runner only as an optional fallback input."
test("the pr CI jobs run on ubuntu-latest; the DGX only by dispatch input", () => {
	const y = readFileSync(new URL("../../.github/workflows/pr.yml", import.meta.url), "utf8");
	assert.match(y, /runs-on: \$\{\{ inputs\.runner == 'dgx' && fromJSON\('\["self-hosted","dgx"\]'\) \|\| 'ubuntu-latest' \}\}/);
	assert.doesNotMatch(y, /^\s*push:/m);
});

// brook 2026-12-06 (jobs): no fixed Mac cap; on macOS the hub `jobs <key>` helper gives the worker count (missing or
// broken helper: cores - 1; brook 12-08: not macOS (CI): 2 per core; brook 2026-12-09 (Goal 2, "a measured run under 3 min"): 3 per core, hosted shards' files wait ~70% of their time) and the run's biggest file peak RSS is recorded back (`jobs record`).
// brook 2026-12-03 (dev loop): --tier pr is CI's (on the Mac only the nightly may); --tier nightly only the nightly.
test("jobs uses the installed helper, not a checkout", async () => {
	const { jobsBin } = await import("../../scripts/test-run.mjs");
	const home = mkdtempSync(join(tmpdir(), "jobs-home-"));
	mkdirSync(join(home, "workspace/hub/bin"), { recursive: true });
	writeFileSync(join(home, "workspace/hub/bin/jobs"), "fixture");
	assert.equal(jobsBin(home), undefined);
	mkdirSync(join(home, ".local/bin"), { recursive: true });
	const installed = join(home, ".local/bin/jobs");
	writeFileSync(installed, "fixture");
	assert.equal(jobsBin(home), installed);
});

test("worker count from `jobs` on macOS; --tier pr and nightly are refused on the Mac", async () => {
	const { jobsFor, recordPeak, refused } = await import("../../scripts/test-run.mjs");
	const dir = mkdtempSync(join(tmpdir(), "jobs-")), bin = join(dir, "jobs"), log = join(dir, "log");
	writeFileSync(bin, `#!/bin/sh\necho "$@" >> ${log}\necho 7\n`); chmodSync(bin, 0o755);
	assert.equal(jobsFor("phi-test", { platform: "darwin", bin, cores: 10 }), 7);
	// brook 2026-12-21 (dev-loop): `jobs` answered 1 on a loaded Mac and a 68-file run went serial (282 s wall, 28 s CPU).
	const one = join(dir, "one"); writeFileSync(one, "#!/bin/sh\necho 1\n"); chmodSync(one, 0o755);
	assert.equal(jobsFor("phi-test", { platform: "darwin", bin: one, cores: 10 }), 4, "a floor of 4 on the Mac");
	assert.equal(jobsFor("phi-test", { platform: "darwin", bin: one, cores: 2 }), 2, "never above the cores");
	assert.equal(jobsFor("phi-test", { platform: "linux", bin, cores: 2 }), 6, "off the Mac (CI): 3 files per core, files wait ~70% of their time");
	assert.equal(jobsFor("phi-test", { platform: "darwin", bin: null, cores: 10 }), 9);
	recordPeak("phi-test", [{ rssMb: 120 }, { rssMb: 300 }, {}], 7, { platform: "darwin", bin });
	assert.equal(readFileSync(log, "utf8"), "phi-test\nrecord phi-test 300 7\n");
	assert.equal(refused({ tier: "pr" }, { env: {}, platform: "darwin" }), true);
	assert.equal(refused({ tier: "pr" }, { env: {}, platform: "linux" }), false, "CI");
	assert.equal(refused({ tier: "nightly" }, { env: {}, platform: "linux" }), true);
	assert.equal(refused({ tier: "nightly" }, { env: { XPC_SERVICE_NAME: "dev.brook.phi-nightly" }, platform: "darwin" }), true, "the 04:00 job too");
	assert.equal(refused({ tier: "commit" }, { env: {}, platform: "darwin" }), false);
});

// brook 2026-12-02 (test cost, PR #74): `--no-browser` let through files that drive a browser via helpers (browser.mjs,
// ui-net.mjs, the preview rig): 8 hung 180 s in CI. Those count as browser files too.
test("--no-browser leaves out files that use a browser through a helper", async () => {
	const { usesBrowser } = await import("../../scripts/test-run.mjs");
	for (const f of ["tests/remote/web/build.test.mjs", "tests/remote/preview/flow-pdf-pages.test.mjs", "tests/scripts/flow-browser-helper.test.mjs", "tests/remote/hub/flow-editor.test.mjs"]) assert.equal(usesBrowser(f), true, f);
	for (const f of ["tests/scripts/test-run.test.mjs"]) assert.equal(usesBrowser(f), false, f);
});

// brook 2026-12-02: "cap test memory ... otherwise stop, write up why, and instead add a memory cap (concurrency by free
// memory) to test-run.mjs". The Vitest spike lost (vitest-spike.md); a file starts only when the free memory covers it
// (MEM_FILE_MB, browser files MEM_BROWSER_MB) or nothing else runs, so a busy Mac gets fewer files at once, never none.
test("memory cap: a file starts only when free memory covers it, or when nothing else runs", async () => {
	const { canStart, availableMb, MEM_FILE_MB, MEM_BROWSER_MB } = await import("../../scripts/test-run.mjs");
	assert.ok(MEM_BROWSER_MB > MEM_FILE_MB);
	assert.equal(canStart({ running: 0, freeMb: 0, needMb: MEM_FILE_MB }), true, "never stalls");
	assert.equal(canStart({ running: 3, freeMb: MEM_FILE_MB - 1, needMb: MEM_FILE_MB }), false);
	assert.equal(canStart({ running: 3, freeMb: MEM_FILE_MB + 1, needMb: MEM_FILE_MB }), true);
	const mb = availableMb(); assert.ok(mb > 0 && mb < 1e7, `availableMb ${mb}`);
	// macOS free pages are tiny; reclaimable (inactive, purgeable) counts. Linux freemem is already MemAvailable.
	const free = Math.round((await import("node:os")).freemem() / 2 ** 20);
	if (process.platform === "darwin") assert.ok(availableMb() > free, "counts reclaimable memory, not just free pages");
});

test("memory cap: runFiles waits for memory instead of starting every job at once", async () => {
	const dir = mkdtempSync(join(tmpdir(), "tr-")), log = join(dir, "t.jsonl"), mark = join(dir, "n");
	// Each file records how many files ran at once (a counter file bumped on start, dropped on end).
	const body = `import test from 'node:test'; import { appendFileSync, readFileSync } from 'node:fs';
test('x', async () => { appendFileSync(${JSON.stringify(mark)}, '+'); const s = readFileSync(${JSON.stringify(mark)}, 'utf8'); appendFileSync(${JSON.stringify(mark)}, '|' + ((s.match(/\\+/g) || []).length - (s.match(/-/g) || []).length) + '|'); await new Promise(r => setImmediate(r)); for (let i = 0; i < 3e7; i++); appendFileSync(${JSON.stringify(mark)}, '-'); });`;
	const files = [1, 2, 3, 4].map(i => { const f = join(dir, `m${i}.test.mjs`); writeFileSync(f, body); return f; });
	const r = await runFiles(files, { cwd: dir, log, jobs: 4, rerun: false, print: () => {}, freeMb: () => 0 });
	assert.equal(r.ok, true);
	const peaks = [...readFileSync(mark, "utf8").matchAll(/\|(\d+)\|/g)].map(m => +m[1]);
	assert.deepEqual([Math.max(...peaks), peaks.length], [1, 4], "no free memory: one file at a time");
});

// brook 2026-12-06: local runs yield with nice 15 only; `taskpolicy -b` pinned them to efficiency cores even on an idle Mac.
test("yieldToHub: nice 15, no taskpolicy -b", async () => {
	const { yieldToHub } = await import("../../scripts/test-run.mjs");
	assert.doesNotMatch(yieldToHub.toString(), /taskpolicy/);
	const p = spawnSync(process.execPath, ["--input-type=module", "-e", `import { yieldToHub } from ${JSON.stringify(script)}; yieldToHub(); const { getPriority } = await import("node:os"); console.log(getPriority())`], { encoding: "utf8" });
	assert.equal(p.stdout.trim().split("\n").pop(), "15");
});

// brook 2026-12-08: "three runs failing on different page tests is the flake from #159 (2 files per core for the --page
// browser run too). Keep the browser page run at its old concurrency (2); leave the node test concurrency at 6."
test("the page run keeps BROWSER_JOBS workers; other runs take jobsFor", () => {
	assert.equal(BROWSER_JOBS, 2);
	assert.equal(runJobs({ page: true }, () => 6), 2);
	assert.equal(runJobs({ tier: "pr" }, () => 6), 6);
});

// brook 2026-12-10: "Any PR that adds or changes a test file must run the repo-wide meta tests (test-tags, file-size,
// tiers) in CI." #210 added an unknown `@area core`; flow-test-tags reads as a browser file (it names playwright in a
// regex), so `--no-browser` dropped it and only the nightly went red. `--meta` runs META whenever a test file changed.
test("--meta: a changed test file runs the meta tests, browser-looking or not; no test change runs none", async () => {
	const { metaSelection, META } = await import("../../scripts/test-run.mjs");
	for (const f of ["tests/scripts/flow-test-tags.test.mjs", "tests/scripts/file-size.test.mjs", "tests/scripts/tiers.test.mjs", "tests/scripts/flow-tier-names.test.mjs",
		"tests/scripts/test-select.test.mjs" /* 2026-12-26: #380 added a repo-wide test that SMOKE did not list; its gate was green, main was red */]) assert.ok(META.includes(f), f);
	assert.deepEqual(metaSelection(["tests/core/usage.test.mjs", "plugins/x.ts"]), META);
	assert.deepEqual(metaSelection(["plugins/x.ts", "docs/a.md"]), []);
});

// brook 2026-12-10: "The base check for #218 reported '0 test files checked' even though the PR added a new test case
// to tests/remote/hub/flow-editor.test.mjs." Its `@passes-on-base` line dated from #120 and exempted every later
// change. The opt-out now covers only the change that adds it; a skip is named, never a silent 0.
test("fails-on-base: an old @passes-on-base line does not exempt a new change", async () => {
	const { testsToCheck } = await import("../../scripts/test-run.mjs");
	const src = () => "// @area x @speed pr\n// @passes-on-base stale from #120\ntest('new', () => 1);";
	const diff = ["M\ttests/old.test.mjs", "M\ttests/new.test.mjs"];
	const changed = { "tests/old.test.mjs": ["test('new', () => 1);"], "tests/new.test.mjs": ["// @passes-on-base stale from #120", "test('new', () => 1);"] };
	assert.deepEqual(testsToCheck(diff, src, f => changed[f]), ["tests/old.test.mjs"]);
});

// brook 2026-12-21 (dev-loop): "local tests + checks under 10% of a worker's session time": workers ran unfiltered suites
// on the Mac (6-11 min, 35-45% of runs). Rule: `npm test` = `--affected` = the commit + pr files the branch can affect,
// allowed on the Mac, browser files left to CI; an unfiltered --tier pr stays refused there.
test("npm test is the affected pr tier, allowed on the Mac; unfiltered --tier pr is not", async () => {
	const { refused } = await import("../../scripts/test-run.mjs");
	assert.equal(JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).scripts.test, "node scripts/test-run.mjs --affected");
	const o = parseArgs(["--affected"]);
	assert.equal(o.tier, "pr", "--affected alone picks the pr tier");
	assert.equal(refused(o, { env: {}, platform: "darwin" }), false);
	assert.equal(refused(parseArgs(["--tier", "pr"]), { env: {}, platform: "darwin" }), true);
	assert.equal(refused(parseArgs(["--tier", "nightly", "--affected"]), { env: {}, platform: "darwin" }), true, "nightly stays nightly-only");
	const { usesBrowser } = await import("../../scripts/test-run.mjs");
	const env = { ...process.env }; delete env.CI; delete env.NODE_TEST_CONTEXT;
	const listed = spawnSync(process.execPath, [script, "--affected", "--list"], { encoding: "utf8", env }).stdout.split("\n").filter(f => f.startsWith("tests/"));
	assert.deepEqual(listed.filter(usesBrowser), [], "a local affected run leaves browser files to CI");
});

// 12-28: #450 and #453 were red in CI for one fixed wait after a green npm test.
test("a changed test runs the fixed-wait rule locally too", async () => {
	const { localSmoke } = await import("../../scripts/test-run.mjs");
	assert.deepEqual([localSmoke(["tests/remote/x.test.mjs"]), localSmoke(["plugins/x.ts"])], [["tests/core/flow-no-fixed-waits.test.mjs"], []]);
});

// brook 2026-12-21 (via tools): "npm test on the Mac takes <= 10 s for a normal change. Local = fast unit tests for the
// changed files only; anything that starts a browser, a hub, a Pi or tmux is CI-only ... keep one explicit command for the
// slow affected ones." Rule: locally no smoke set and no folder neighbours, only direct importers/namers, then
// scripts/test-fast.mjs drops what starts something or ran > 2 s and names it; `npm run test:slow` runs those.
test("a local affected run: direct importers only, then fast ones; CI keeps smoke, neighbours and chains", async () => {
	const src = readFileSync(script, "utf8");
	assert.match(src, /affected\(changed, files, local \? \{ smoke: \[\], near: false, direct: true \} : \{ smoke: SMOKE \}\)/);
	assert.match(src, /files = o\.slow \? \[\.\.\.p\.left\.keys\(\)\] : \[\.\.\.new Set\(\[\.\.\.p\.fast, \.\.\.localSmoke\(changed\)\]\)\]/);
	assert.equal(JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).scripts["test:slow"], "node scripts/test-run.mjs --affected --slow");
	assert.equal(parseArgs(["--affected", "--slow"]).slow, true);
});
