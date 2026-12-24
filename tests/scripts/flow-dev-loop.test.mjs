// @area tools @speed pr
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base a timing limit loosened to stop a CI flake, no new behaviour
// brook 2026-12-03 (dev loop redesign): "Redesign the dev loop as one simple coherent mechanism ... `npm run check` = the
// tests the change touches (the area mapping that already exists, tiers commit+pr), fast. The @passes-on-base check runs
// locally in the pre-push hook on only the changed test files, against the merge base via a temp `git worktree`, with
// the same logic CI uses. One required check: keep `test (locked)`; move `test (latest)` to the nightly. npm ci on CI
// retries once on exit 137 (OOM) or a network error."
import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { parse } from "yaml";
import { BUDGET, budgetVerdict, checkLine, checkRules, checkSelection, filesFor, repoRules, tagsOf, usesBrowser } from "../../scripts/test-run.mjs";

const root = join(import.meta.dirname, "../..");
const read = f => readFileSync(join(root, f), "utf8");

// brook 2026-12-04 (3 moments): "exactly 3 moments matching the 3 tiers. commit: the pre-commit hook ... `npm run check`
// runs the same thing ... Make it seconds."
// brook 2026-12-09: "Commit budget 30 s -> 10 s ... The hook runs only lint of staged files plus commit-tier tests mapped
// to the changed files (the nearest tests), not whole touched areas ... The hook prints one line: total time and its
// slowest part; over 10 s it warns (no fail)."
test("npm run check = the commit hook: the commit-tier tests nearest the changed files, nothing else", () => {
	assert.equal(JSON.parse(read("package.json")).scripts.check, "node scripts/test-run.mjs --check");
	assert.match(read("scripts/git-hooks/pre-commit"), /node scripts\/test-run\.mjs --check/);
	assert.deepEqual(checkSelection(["plugins/remote/never-named.ts"]).files, [], "no commit test names it");
	const ids = checkSelection(["plugins/core/question-events.ts"]).files;
	assert.ok(ids.includes("tests/core/question-events.test.mjs") && ids.length < 8, "the mirrored test and the few that name it");
	const tl = checkSelection(["plugins/core/phidb.ts"]).files;
	assert.ok(tl.length && tl.every(f => tagsOf(f).speed === "commit" && read(f).includes("core/phidb")), "only files that import it");
	assert.ok(checkSelection(["scripts/path-report.mjs"]).files.includes("tests/scripts/path-report.test.mjs"));
	assert.ok(checkSelection(["scripts/path-report.mjs"]).files.length < 5, "a scripts/ change no longer runs a broad set");
	assert.deepEqual(checkSelection(["README.md"]).files, [], "docs only: nothing");
	const own = filesFor({ tier: "commit", areas: ["tools"] })[0], ci = "tests/scripts/flow-dev-loop.test.mjs";
	assert.ok(checkSelection(["README.md", own]).files.includes(own), "a changed commit test runs itself");
	assert.ok(!checkSelection(["README.md", ci]).files.includes(ci), "a changed pr test waits for the PR");
	assert.ok(checkSelection(["plugins/core/phidb.ts"]).files.every(f => !usesBrowser(f)), "no browser");
});

test("commit hook: one line with the total and the slowest part; over 10 s warns, never fails", () => {
	assert.equal(BUDGET.commitMs, 10_000);
	assert.equal(checkLine(4200, [["lint", 900], ["base check", 300], ["tests/a.test.mjs", 2100]]), "check: 4.2 s (slowest: tests/a.test.mjs 2.1 s)");
	assert.match(checkLine(25_000, [["lint", 24_000]]), /^check: 25\.0 s \(slowest: lint 24\.0 s\); WARNING over the 10 s budget$/);
	assert.equal(budgetVerdict("check", 25_000).level, "ok", "the hook's time never fails it");
});

test("the commit check runs only the repo rules a change can break", () => {
	const TESTS = ["tests/scripts/flow-test-tags.test.mjs", "tests/flow-tests-layout.test.mjs"];
	assert.deepEqual(repoRules(["README.md", "docs/releases.md"]), { rules: [], tests: [], crates: [] }, "docs: nothing");
	assert.deepEqual(repoRules(["plugins/core/phidb.ts"]), { rules: ["types", "knip"], tests: [], crates: [] });
	assert.deepEqual(repoRules(["scripts/wait.mjs"]).rules, ["knip"], "tsc reads no .mjs");
	assert.deepEqual(repoRules(["tests/scripts/wait.test.mjs"]), { rules: ["knip"], tests: TESTS, crates: [] });
	assert.deepEqual(repoRules(["apps/phi-hub/src/main.rs", "apps/phi-hub/src/lib.rs", "apps/gone/src/main.rs"]).crates, ["phi-hub"], "each changed crate once");
});

test("a rule that fails is named with its time, and a rule that cannot run fails", async () => {
	const said = [], err = console.error; console.error = s => said.push(s);
	let rows; try { rows = await checkRules({ rules: ["no-such-rule"], crates: [] }); } finally { console.error = err; }
	assert.equal(rows.length, 1);
	assert.equal(rows[0][0], "no-such-rule"); assert.equal(rows[0][2], false);
	assert.match(said.join("\n"), /unknown check no-such-rule/, "its output is shown");
});

test("no pre-push test step: GitHub's ruleset protects main, tests run at commit and in the PR", () => {
	assert.ok(!existsSync(join(root, "scripts/git-hooks/pre-push")), "no pre-push hook");
	assert.doesNotMatch(read("AGENTS.md"), /pre-push/);
	assert.doesNotMatch(read("docs/code_quality.md"), /pre-push/);
});

function repo() {
	const d = mkdtempSync(join(tmpdir(), "phi-commit-"));
	mkdirSync(join(d, "scripts/git-hooks"), { recursive: true }); mkdirSync(join(d, "tests"));
	for (const f of ["scripts/test-run.mjs", "scripts/checks.mjs", "tests/knip-baseline.json", "scripts/test-fast.mjs", "scripts/test-select.mjs", "scripts/quarantine.mjs", "scripts/test-areas.json", "scripts/git-hooks/pre-commit", "scripts/file-size.mjs", "tests/file-size-baseline.json", "eslint.config.mjs"]) copyFileSync(join(root, f), join(d, f));
	symlinkSync(join(root, "node_modules"), join(d, "node_modules"));
	writeFileSync(join(d, "package.json"), "{}");
	writeFileSync(join(d, "knip.json"), JSON.stringify({ entry: ["**/*.mjs"], project: ["**/*.mjs"], include: ["files"] }));
	writeFileSync(join(d, ".gitignore"), "node_modules\n");
	const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), PHI_TIMINGS: join(d, "timings.jsonl") };
	const git = (...a) => execFileSync("git", a, { cwd: d, env, encoding: "utf8" }).trim();
	git("init", "-q", "-b", "main"); git("config", "user.email", "t@t"); git("config", "user.name", "t");
	writeFileSync(join(d, "m.mjs"), "export const f = () => 1;\n");
	git("add", "."); git("commit", "-qm", "base"); git("update-ref", "refs/remotes/origin/main", "HEAD");
	git("switch", "-q", "-c", "work");
	return { d, git, env };
}
const t = body => `// @area tools @speed commit\nimport test from 'node:test'; import assert from 'node:assert'; import { f } from '../m.mjs';\ntest('t', () => { ${body} });\n`;
const hook = ({ d, env }) => spawnSync("sh", ["scripts/git-hooks/pre-commit"], { cwd: d, env, encoding: "utf8" });

test("commit hook: a new test that passes on the merge base is refused, by name, in seconds", () => {
	const r0 = repo();
	writeFileSync(join(r0.d, "m.mjs"), "export const f = () => 2;\n");
	writeFileSync(join(r0.d, "tests/new.test.mjs"), t("assert.equal(f(), 2);"));
	writeFileSync(join(r0.d, "tests/weak.test.mjs"), t("assert.ok(f());"));
	r0.git("add", ".");
	const t0 = Date.now(), r = hook(r0);
	assert.equal(r.status, 1, r.stdout + r.stderr);
	assert.match(r.stderr, /PASSES ON BASE: tests\/weak\.test\.mjs/);
	assert.doesNotMatch(r.stderr, /PASSES ON BASE: tests\/new\.test\.mjs/);
	// brook 2026-12-11 ("refused fast, not after a full run"): wall time alone flaked. The hook took ~1 s alone, 16.5 s on
	// a 2-core CI shard that also ran flow-types (1.2 GB, 26 s CPU) and flow-eslint (#258; the shard split moved it there,
	// not the pi bump). "Not a full run" = only the 2 changed files went to the base; 60 s only catches a hang.
	assert.match(r.stderr, /base check: 2 test file\(s\) against/);
	assert.ok(Date.now() - t0 < 60_000, `base check in seconds, took ${Date.now() - t0} ms`);
});

test("commit hook: lint, then the touched commit tests; tests failing on the base pass; @passes-on-base opts out", () => {
	const r0 = repo();
	writeFileSync(join(r0.d, "m.mjs"), "export const f = () => 2;\n");
	writeFileSync(join(r0.d, "tests/new.test.mjs"), t("assert.equal(f(), 2);"));
	writeFileSync(join(r0.d, "tests/ok.test.mjs"), "// @passes-on-base refactor only\n" + t("assert.ok(f());"));
	r0.git("add", ".");
	const r = hook(r0);
	assert.equal(r.status, 0, r.stdout + r.stderr);
	assert.match(r.stdout, /ok: 2 files/, "the changed commit tests ran");
	writeFileSync(join(r0.d, "tests/new.test.mjs"), t("assert.equal(f(), 3);"));
	assert.equal(hook(r0).status, 1, "a failing touched test refuses the commit");
	writeFileSync(join(r0.d, "tests/new.test.mjs"), t("assert.equal(f(), 2);"));
	writeFileSync(join(r0.d, "bad.mjs"), "export function g(a) {\n" + Array.from({ length: 20 }, (_, i) => `  if (a === ${i}) return ${i};`).join("\n") + "\n}\n");
	mkdirSync(join(r0.d, "scripts"), { recursive: true }); writeFileSync(join(r0.d, "scripts/bad.mjs"), readFileSync(join(r0.d, "bad.mjs")));
	r0.git("add", ".");
	const l = hook(r0);
	assert.equal(l.status, 1, "lint (complexity) refuses the commit");
	assert.match(l.stdout + l.stderr, /complexity/);
});

test("base check: a hanging test on the base is killed by the per-file timeout and named", async () => {
	const { failsOnBase } = await import("../../scripts/test-run.mjs");
	const r0 = repo();
	writeFileSync(join(r0.d, "tests/hang.test.mjs"), "import test from 'node:test'; test('h', () => new Promise(() => setInterval(() => {}, 1000)));\n");
	const base = r0.git("rev-parse", "HEAD"), t0 = Date.now();
	const err = console.error, lines = []; console.error = s => lines.push(s);
	try { assert.deepEqual(await failsOnBase(["tests/hang.test.mjs"], base, r0.d, { fileMs: 1500 }), []); } finally { console.error = err; }
	assert.ok(Date.now() - t0 < 10_000);
	assert.match(lines.join("\n"), /tests\/hang\.test\.mjs still ran after 1\.5 s on the base, killed/);
});

test("CI and the commit hook share one base check (test-run.mjs --base-check, inside --check)", () => {
	assert.match(read("scripts/test-run.mjs"), /pre = await baseCheck\(changed\)/);
	assert.match(read(".github/workflows/pr.yml"), /node scripts\/test-run\.mjs --base-check/);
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
	assert.deepEqual(readdirSync(join(root, ".github/workflows")).sort(), ["cache.yml", "pr.yml"]);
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
