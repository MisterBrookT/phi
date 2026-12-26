// @area tools @speed pr
// @passes-on-base 2026-12-26 flake fix: no 10 s limit on the base check; same rule
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base a timing limit loosened to stop a CI flake, no new behaviour
// brook 2026-12-03 (dev loop redesign): "One required check: keep `test (locked)`; move `test (latest)` to the nightly. npm ci
// on CI retries once on exit 137 (OOM) or a network error." The commit moment since 2026-12-26: no tests (below).
// Bug behind it: PRs bounced on CI over 12 times on the fails-on-base check, so workers kept base copies to try it first.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { parse } from "yaml";
import { parseArgs, tagsOf } from "../../scripts/test-run.mjs";
import { SMOKE } from "../../scripts/test-select.mjs";

const root = join(import.meta.dirname, "../..");
const read = f => readFileSync(join(root, f), "utf8");

// brook 2026-12-26 (via tools): "Commit hook: no tests any more, only lint on changed files, file size, and the cached type
// check. Goal under 10 s. The PR job must run everything the hook drops, including the fails-on-base check."
const hookIn = (d, env = {}) => spawnSync("sh", [join(root, "scripts/git-hooks/pre-commit")], { cwd: d, env: { ...process.env, ...env }, encoding: "utf8" });
function commitRepo(check) {
	const d = mkdtempSync(join(tmpdir(), "phi-hook-"));
	const git = (...a) => execFileSync("git", a, { cwd: d, stdio: "ignore", env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
	writeFileSync(join(d, "package.json"), JSON.stringify({ scripts: { check } }));
	git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-qm", "base"); git("update-ref", "refs/remotes/origin/main", "HEAD");
	return d;
}
test("the commit hook runs `npm run check` = eslint, file size and types on the change, and no test", () => {
	assert.equal(JSON.parse(read("package.json")).scripts.check, "node scripts/checks.mjs --changed eslint file-size types");
	assert.doesNotMatch(read("scripts/git-hooks/pre-commit"), /node --test|test-run/);
	assert.equal(hookIn(commitRepo("exit 0")).status, 0);
	const bad = hookIn(commitRepo("exit 3"));
	assert.equal(bad.status, 1); assert.match(bad.stderr, /refused\. Skip once: PHI_SKIP_PRECOMMIT=1/);
	assert.equal(hookIn(commitRepo("exit 3"), { PHI_SKIP_PRECOMMIT: "1" }).status, 0);
	assert.throws(() => parseArgs(["--check"]), /unknown argument/, "the runner has no commit mode");
});

test("the PR runs what the hook dropped: the base check, the repo rules, and the @mac files on macOS", () => {
	const jobs = parse(read(".github/workflows/pr.yml")).jobs, runs = j => j.steps.map(s => s.run ?? "").join("\n");
	assert.match(runs(jobs.checks), /test-run\.mjs --base-check/); assert.match(runs(jobs.checks), /test-run\.mjs --meta/);
	for (const f of ["tests/flow-knip.test.mjs", "tests/flow-types.test.mjs", "tests/flow-eslint.test.mjs", "tests/scripts/file-size.test.mjs", "tests/flow-tests-layout.test.mjs"]) assert.ok(SMOKE.includes(f), `${f} runs on every PR`);
	assert.equal(jobs.mac["runs-on"], "macos-latest");
	assert.match(runs(jobs.mac), /brew install .*poppler/, "without it the document previews fail there, on main too, so nothing blocks");
	assert.match(runs(jobs.mac), /--base-check --mac/); assert.match(runs(jobs.mac), /--mac --tier pr --affected --ci/);
	const mac = spawnSync(process.execPath, ["scripts/test-run.mjs", "--mac", "--tier", "pr", "--ci", "--list"], { cwd: root, encoding: "utf8" }).stdout.trim().split("\n");
	assert.ok(mac.length > 3 && mac.every(f => tagsOf(f).mac), "--mac lists the @mac files, also on CI");
});

test("no pre-push test step: GitHub's ruleset protects main, tests run at commit and in the PR", () => {
	assert.ok(!existsSync(join(root, "scripts/git-hooks/pre-push")), "no pre-push hook");
	assert.doesNotMatch(read("AGENTS.md"), /pre-push/);
	assert.doesNotMatch(read("docs/code_quality.md"), /pre-push/);
});

test("base check: a hanging test on the base is killed by the per-file timeout and named", async () => {
	const { failsOnBase } = await import("../../scripts/test-run.mjs");
	const d = commitRepo("exit 0"); mkdirSync(join(d, "tests"));
	writeFileSync(join(d, "tests/hang.test.mjs"), "import test from 'node:test'; test('h', () => new Promise(() => setInterval(() => {}, 1000)));\n");
	const base = "HEAD";
	const err = console.error, lines = []; console.error = s => lines.push(s);
	try { assert.deepEqual(await failsOnBase(["tests/hang.test.mjs"], base, d, { fileMs: 1500 }), []); } finally { console.error = err; }
	// The hanging test never ends by itself, so getting here with this line means the 1.5 s limit killed it.
	assert.match(lines.join("\n"), /tests\/hang\.test\.mjs still ran after 1\.5 s on the base, killed/);
});

// phi 2026-12-27: #400 broke four test files and its gate was green: on the base they were killed at the limit (they had to compile
// main's terminal host first), and killed counted as "red on the base too, not this PR's". Rule: only a file that really
// failed on the base is main's break; one that was killed there, or passes there, stays the PR's failure. So does a test the
// PR itself adds or changes: it is red on the base by design (#402's own browser test was excused that way).
test("the gate: killed on the base, or the PR's own test, is no excuse", async () => {
	const { redOnBase } = await import("../../scripts/test-run.mjs");
	const d = commitRepo("exit 0"); mkdirSync(join(d, "tests"));
	const files = Object.entries({ hang: "() => new Promise(() => setInterval(() => {}, 1000))", red: "() => { throw Error('red') }", changed: "() => { throw Error('red') }", green: "() => {}" })
		.map(([name, body]) => { writeFileSync(join(d, `tests/${name}.test.mjs`), `import test from 'node:test'; test('t', ${body});\n`); return `tests/${name}.test.mjs`; });
	const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.hooksPath=/dev/null", ...a], { cwd: d, stdio: "ignore" });
	git("add", "-A"); git("commit", "-qm", "tests");
	for (const f of ["tests/changed.test.mjs", "tests/added.test.mjs"]) writeFileSync(join(d, f), "throw Error('needs the new code');\n");
	files.push("tests/added.test.mjs");
	const err = console.error, lines = []; console.error = s => lines.push(s);
	try { assert.deepEqual(await redOnBase(files, "HEAD", d, { fileMs: 3000, totalMs: 60_000 }), ["tests/red.test.mjs"]); } finally { console.error = err; }
	assert.match(lines.join("\n"), /tests\/hang\.test\.mjs still ran after 3 s on the base, killed \(no verdict/);
});

// brook 2026-12-09 (Goal 2): parallel jobs (shards, page, base check, smoke); the one required check is the aggregate
// job `test (locked)` that needs them all.
test("CI has one required check, test (locked), over every job; latest pi is the nightly's", () => {
	const y = read(".github/workflows/pr.yml");
	assert.doesNotMatch(y, /pi-coding-agent@latest/, "no latest-pi job");
	const jobs = parse(y).jobs, gate = Object.values(jobs).filter(j => j.name === "test (locked)");
	assert.equal(gate.length, 1, "one required check");
	assert.deepEqual([...gate[0].needs].sort(), Object.keys(jobs).filter(k => jobs[k] !== gate[0]).sort(), "it needs every other job");
	// brook 2026-12-08 (testing.md rule 14): one workflow, one job; version/OS matrices (phi-fast on macOS) are nightly's.
	// brook 2026-12-21 (dev-loop): plus cache.yml, which only saves main's caches for PRs (no tests, not a check).
	// brook 2026-12-26 (via tools): plus nightly.yml, the full suite on a schedule or by hand, never on a PR or a push.
	// tools 2026-12-26: plus package.yml, which packages a merge whose tree no PR packaged (no tests, not a check).
	assert.deepEqual(readdirSync(join(root, ".github/workflows")).sort(), ["cache.yml", "nightly.yml", "package.yml", "pr.yml"]);
	assert.ok(!/test-run|test \(locked\)/.test(read(".github/workflows/package.yml")), "package.yml runs no tests and is no check");
	assert.deepEqual(Object.keys(parse(read(".github/workflows/nightly.yml")).on).sort(), ["schedule", "workflow_dispatch"]);
	const warm = parse(read(".github/workflows/cache.yml"));
	assert.deepEqual(warm.on.push.branches, ["main"]);
	assert.ok(!JSON.stringify(warm.jobs).includes("test-run"), "cache.yml runs no tests");
	assert.doesNotMatch(y, /schedule:/, "the pr workflow runs on PRs (and by hand), not on a schedule");
	assert.match(read("docs/code_quality.md"), /required check `test \(locked\)`/);
	assert.doesNotMatch(read("AGENTS.md"), /test \(latest\)/);
});

test("CI: npm ci retries once on exit 137 (OOM) or a network error, never on other failures", () => {
	const y = read(".github/actions/setup/action.yml");
	const step = /- name: npm ci\n(?:\s+if: .*\n)?\s+shell: bash\n\s+run: \|\n((?:\s{8}.*\n)+)/.exec(y);
	assert.ok(step, "an npm ci step with a bash script");
	const script = step[1].replace(/^ {8}/gm, "");
	const run = (codes, log = "") => {
		const d = mkdtempSync(join(tmpdir(), "npmci-")); mkdirSync(join(d, "bin"));
		writeFileSync(join(d, "codes"), codes.join("\n") + "\n");
		writeFileSync(join(d, "bin/npm"), `#!/bin/bash\nc=$(head -1 ${d}/codes); sed -i.b 1d ${d}/codes; echo ran >> ${d}/runs; echo "${log}"; exit $c\n`, { mode: 0o755 });
		const r = spawnSync("bash", ["-c", script], { cwd: d, env: { ...process.env, PATH: `${join(d, "bin")}:${process.env.PATH}`, RUNNER_TEMP: d }, encoding: "utf8" });
		return { status: r.status, runs: readFileSync(join(d, "runs"), "utf8").trim().split("\n").length };
	};
	assert.deepEqual(run([0]), { status: 0, runs: 1 });
	assert.deepEqual(run([137, 0]), { status: 0, runs: 2 });
	assert.deepEqual(run([1, 0], "npm error code ECONNRESET"), { status: 0, runs: 2 });
	assert.deepEqual(run([1, 0], "npm error code ERESOLVE"), { status: 1, runs: 1 });
	assert.deepEqual(run([137, 137]), { status: 137, runs: 2 });
});
