// @area tools @speed pr
// @passes-on-base 2026-12-26 it failed only inside the GitHub workflow nightly, whose name the refused runs inherited
// @passes-on-base no-pin (2026-12-24): only the cases of the removed pin bump went; the other cases are unchanged
// @passes-on-base 12-24: the PI_PKGS[1] line guards the list's order, which main already has right; adding pi-agent-core at the front would have made the nightly install another package as Pi
// @passes-on-base only the gh mock changed (it answers `gh api user`); flow-nightly-noreply.test.mjs checks the new rule
// Bug behind it: workers spent 34% of 20 h on full suites run locally, and waited 25 to 30 min for the run lock (2026-12-02).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { autoMergePr, NIGHTLY_JOB, PI_PKGS, piUpdate, runNightly } from "../../scripts/nightly.mjs";
import { fullRunAllowed, FULL_RUN_REFUSED } from "../../scripts/test-run.mjs";

const root = new URL("../..", import.meta.url).pathname;

// brook 2026-12-03 (dev loop redesign): "The full suite and coverage ratchet run only in the nightly; outside the
// nightly job a full run is refused deterministically (no env bypass ...)." GitHub sets the names it checks.
test("guard: a full run is allowed only in the GitHub workflow nightly and on a Pi update's PR", () => {
	assert.equal(fullRunAllowed({}), false);
	assert.equal(fullRunAllowed({ PHI_FULL_RUN: "1" }), false, "the old env bypass is gone");
	assert.equal(fullRunAllowed({ XPC_SERVICE_NAME: NIGHTLY_JOB }), false, "the Mac's 04:00 job (tools 12-26)");
	assert.equal(fullRunAllowed({ GITHUB_ACTIONS: "true", GITHUB_WORKFLOW: "nightly" }), true);
	assert.equal(fullRunAllowed({ GITHUB_ACTIONS: "true", GITHUB_WORKFLOW: "pr" }), false);
	assert.equal(fullRunAllowed({ GITHUB_ACTIONS: "true", GITHUB_WORKFLOW: "pr", GITHUB_JOB: "pi-update" }), true, "a Pi update's PR");
	assert.equal(fullRunAllowed({ GITHUB_ACTIONS: "true", GITHUB_WORKFLOW: "pr", GITHUB_JOB: "checks" }), false);
	assert.equal(FULL_RUN_REFUSED, "full run is nightly only; npm test runs the tests your change touches");
});

// 2026-12-26: with GITHUB_WORKFLOW=nightly left in, this started a second full suite inside the GitHub night, which emptied its
// coverage and junit.xml.
const outside = () => { const env = { ...process.env, PHI_FULL_RUN: "1" }; delete env.NODE_TEST_CONTEXT; delete env.XPC_SERVICE_NAME; delete env.GITHUB_WORKFLOW; return env; };
test("guard: ratchet and the nightly tier refuse in one line outside the nightly, even with PHI_FULL_RUN=1", () => {
	for (const args of [["scripts/ratchet.mjs"], ["scripts/test-run.mjs", "--tier", "nightly"]]) {
		const r = spawnSync(process.execPath, args.map((a, i) => i ? a : join(root, a)), { cwd: root, env: outside(), stdio: ["pipe", "pipe", "pipe"], encoding: "utf8", timeout: 20_000 });
		assert.equal(r.status, 2, args.join(" "));
		assert.equal(r.stderr.trim(), FULL_RUN_REFUSED, args.join(" "));
		assert.doesNotMatch(r.stderr + r.stdout, /running the full suite/);
	}
});

test("the 04:00 job starts only from launchd: it opens PRs and installs Pi", () => {
	assert.equal(NIGHTLY_JOB, "dev.brook.phi-nightly");
	const r = spawnSync(process.execPath, [join(root, "scripts/nightly.mjs")], { cwd: root, env: outside(), encoding: "utf8", timeout: 20_000 });
	assert.deepEqual([r.status, r.stderr.trim()], [2, "only launchd starts this (dev.brook.phi-nightly)"]);
});

// tools 2026-12-26: the full suite runs on GitHub; the Mac's 04:00 job keeps the Pi update, perf and the worktree cleanup.
test("the 04:00 job: Pi update, perf, worktree cleanup, and the result in kv nightly; a crash in one stops no other", async () => {
	const night = async o => {
		const kv = new Map(), logs = [], ran = [];
		await runNightly({ head: "h1", kvSet: (k, v) => kv.set(k, v), log: m => logs.push(m),
			piUpdate: async () => { ran.push("pi"); return null; }, perf: async () => { ran.push("perf"); return []; }, cleanWorktrees: () => { ran.push("clean"); return "cleaned"; }, ...o });
		return { n: kv.get("nightly"), logs: logs.join("\n"), ran };
	};
	const quiet = await night({});
	assert.deepEqual([quiet.ran, { ...quiet.n, at: 0 }, quiet.logs], [["pi", "perf", "clean"], { head: "h1", at: 0 }, "cleaned"]);
	const red = await night({ piUpdate: async () => ({ from: "1.5.2", to: "1.6.0", url: "u", kept: false, why: "red on its PR: x" }), perf: async () => ["red: perf: hub.startMs 60 vs 7d median 40 (+50%)", "perf: 2/2 metrics measured, 1 red"] });
	assert.deepEqual([red.n.bump.kept, red.n.bump.to, red.n.perf], [false, "1.6.0", ["perf: hub.startMs 60 vs 7d median 40 (+50%)"]]);
	assert.match(red.logs, /red: pi 1\.6\.0 not merged: red on its PR: x; staying on 1\.5\.2/);
	const boom = async () => { throw Error("npm is down\nmore"); }, crash = await night({ piUpdate: boom, perf: boom });
	assert.deepEqual([crash.ran, Object.keys(crash.n)], [["clean"], ["head", "at"]]);
	assert.match(crash.logs, /^pi update: did not run: npm is down\nperf: did not run: npm is down\ncleaned$/);
});

test("--from (re-reading saved results) is not a full run and is never refused", () => {
	const env = outside();
	const r = spawnSync(process.execPath, [join(root, "scripts/ratchet.mjs"), "--from", mkdtempSync(join(tmpdir(), "nightly-from-"))], { cwd: root, env, encoding: "utf8", timeout: 20_000 });
	assert.doesNotMatch(r.stderr, /full run is nightly only/);
});

test("the launchd agent source runs the nightly at 04:00, nice 10, logs under ~/.phi/logs", () => {
	const p = readFileSync(join(root, "scripts/dev.brook.phi-nightly.plist"), "utf8");
	assert.match(p, /<string>dev\.brook\.phi-nightly<\/string>/);
	assert.match(p, /<key>Hour<\/key>\s*<integer>4<\/integer>\s*<key>Minute<\/key>\s*<integer>0<\/integer>/);
	assert.match(p, /scripts\/nightly\.mjs/);
	assert.match(p, /\.phi\/logs\/nightly\.log/);
});

// brook 2026-11-22: "my goal is 1) simple 2) auto-update". tools 2026-12-26: "the Pi update opens a PR, the full suite runs on
// that PR on GitHub, and it merges only on green. No separate path for it." The Mac installs it only after the merge.
const LOCKED = conclusion => ({ name: "test (locked)", conclusion });
const update = async (answers, { latest = "1.6.0", closeFails = false } = {}) => {
	const calls = [], opened = []; let n = 0;
	const run = (cmd, a) => {
		calls.push([cmd, ...a].join(" "));
		if (a[0] === "view") return latest;
		if (a[1] === "close" && closeFails) throw Error("already merged");
		if (a[1] === "view") { const x = answers[Math.min(n++, answers.length - 1)]; if (x instanceof Error) throw x; return JSON.stringify(x); }
		return "";
	};
	const r = await piUpdate({ run, pin: () => "1.5.2", open: o => { opened.push(o); return "https://pr/1"; }, wait: async () => {}, everyMs: 1, limitMs: 4 });
	return { r, opened, installed: calls.some(c => c.startsWith("npm install -g")), closed: calls.some(c => c.startsWith("gh pr close")) };
};
test("pi update: one PR with the new version; installed here only after GitHub merged it", async () => {
	const u = await update([{ state: "OPEN", statusCheckRollup: [] }, Error("network"), { state: "MERGED", statusCheckRollup: [LOCKED("SUCCESS")] }]);
	assert.deepEqual(u.r, { from: "1.5.2", to: "1.6.0", url: "https://pr/1", kept: true });
	assert.deepEqual([u.opened.length, u.opened[0].branch, u.opened[0].files], [1, "nightly/pi-1.6.0", ["package.json", "package-lock.json"]]);
	assert.deepEqual([u.installed, u.closed], [true, false]);
	const same = await update([], { latest: "1.5.2" });
	assert.deepEqual([same.r, same.opened.length, same.installed], [null, 0, false], "already the newest: nothing happens");
});
test("pi update: red or no result closes the PR and installs nothing", async () => {
	const red = await update([{ state: "OPEN", statusCheckRollup: [{ name: "full suite on the new Pi", conclusion: "FAILURE" }, LOCKED("FAILURE")] }]);
	assert.deepEqual([red.r.kept, red.r.why, red.installed, red.closed], [false, "red on its PR: full suite on the new Pi", false, true]);
	const late = await update([{ state: "OPEN", statusCheckRollup: [{ name: "pr 2/3", conclusion: "FAILURE" }] }]);
	assert.deepEqual([late.r.kept, late.installed, late.closed], [false, false, true], "waits for the one required check, then gives up");
	const justMerged = await update([{ state: "OPEN" }, { state: "OPEN" }, { state: "OPEN" }, { state: "OPEN" }, { state: "MERGED" }], { closeFails: true });
	assert.deepEqual([justMerged.r.kept, justMerged.installed], [true, true], "merged while it gave up");
});
// tools 2026-12-26: "on red ... say in the alert which of the two it is". The job says it in an annotation (scripts/package-tests.mjs).
test("pi update: the reason names each red check with what the check itself says", async () => {
	const red = (name, job) => ({ name, conclusion: "FAILURE", detailsUrl: `https://github.com/o/r/actions/runs/1/job/${job}` });
	const said = { 7: [{ title: "", message: "Process completed with exit code 1." }, { title: "new Pi", message: "broken by Pi 1.6.0: a" }], 8: [{ title: "", message: "Process completed with exit code 1." }] };
	const run = (cmd, a) => a[0] === "view" ? "1.6.0" : a[0] === "api" ? JSON.stringify(said[/check-runs\/(\d+)/.exec(a[1])[1]]) : a[1] === "view" ? JSON.stringify({ state: "OPEN", statusCheckRollup: [red("pkg 1/3", 7), red("pr 2/3", 8), LOCKED("FAILURE")] }) : "";
	const r = await piUpdate({ run, pin: () => "1.5.2", open: () => "u", wait: async () => {}, everyMs: 1, limitMs: 4 });
	assert.equal(r.why, "red on its PR: pkg 1/3 (broken by Pi 1.6.0: a), pr 2/3");
});
test("the full suite runs on a Pi update's PR and on no other, and the merge waits for it", () => {
	const pr = parse(readFileSync(join(root, ".github/workflows/pr.yml"), "utf8")).jobs, night = parse(readFileSync(join(root, ".github/workflows/nightly.yml"), "utf8")).jobs;
	const suite = "./.github/actions/full-suite";
	assert.deepEqual(Object.keys(pr).filter(k => pr[k].steps.some(s => s.uses === suite)), ["pi-update"]);
	assert.match(pr["pi-update"].if, /startsWith\(github\.head_ref, 'nightly\/pi-'\)/);
	assert.ok(pr.test.needs.includes("pi-update"));
	assert.ok(night.suite.steps.some(s => s.uses === suite), "the same suite as the night's");
});
// brook 2026-12-01: "Switch kairos and phi from the automerge label + mlkit merge gate to GitHub native auto-merge ...
// anything that pushes directly to main will now fail ... make them open PRs with auto-merge". The nightly's own
// commits (pi bump, quarantine) go to a fresh branch off origin/main and a PR with `gh pr merge --auto --squash`,
// never a commit on the checkout's branch.
const nightlyHead = "a".repeat(40);
function mergeFixture(calls, { status = "BLOCKED", checks = [{ status: "IN_PROGRESS" }], head = nightlyHead, required = [{ bucket: "pass" }], eof = false } = {}) {
	return (cmd, args) => {
		calls.push([cmd, ...args].join(" "));
		if (cmd === "git" && args.includes("rev-parse")) return nightlyHead;
		if (cmd === "gh" && args[0] === "api") return "42+octo-cat";
		if (cmd === "gh" && args[1] === "create") return "https://x/pull/9";
		if (cmd === "gh" && args[1] === "view") return JSON.stringify({ headRefOid: head, baseRefName: "main", state: "OPEN", isDraft: false, mergeStateStatus: status, statusCheckRollup: checks });
		if (cmd === "gh" && args[1] === "checks") return JSON.stringify(required);
		if (cmd === "gh" && args[1] === "merge" && eof) throw Error("EOF");
		return "";
	};
}
test("nightly writes become an auto-merge PR off origin/main, not a local commit", () => {
	const calls = [];
	const url = autoMergePr({ branch: "nightly/pi-1.7.0", title: "deps: pi 1.7.0", files: ["package.json", "package-lock.json"],
		run: mergeFixture(calls),
		copy: (f, wt) => calls.push(`copy ${f} -> ${wt}`), tmp: () => "/t/wt" });
	assert.equal(url, "https://x/pull/9");
	assert.ok(calls.some(c => c.startsWith("git worktree add -B nightly/pi-1.7.0 /t/wt origin/main")));
	assert.ok(calls.some(c => c.startsWith("git -C /t/wt push") && c.includes("nightly/pi-1.7.0")));
	assert.ok(calls.includes(`gh pr merge https://x/pull/9 --squash --match-head-commit ${nightlyHead} --auto`));
	assert.ok(calls.some(c => c.includes(`${nightlyHead}:refs/heads/nightly/`)));
	assert.ok(!calls.some(c => c.includes("full run green")));
	assert.ok(calls.at(-1).startsWith("git worktree remove"));
	assert.ok(!calls.some(c => /push .*\bmain\b/.test(c) && !c.includes("nightly/")), "never pushes main");
	assert.ok(!/execFileSync\("git", \["commit"/.test(readFileSync(join(root, "scripts/nightly.mjs"), "utf8")), "no commit on the checkout");
});

test("nightly merges a verified clean head normally and fails closed without retrying", () => {
	const run = (calls, options) => autoMergePr({ branch: "nightly/x", title: "X", files: [], run: mergeFixture(calls, options), tmp: () => "/t/wt" });
	const clean = [];
	assert.equal(run(clean, { status: "CLEAN" }), "https://x/pull/9");
	assert.ok(clean.includes(`gh pr merge https://x/pull/9 --squash --match-head-commit ${nightlyHead}`));
	for (const options of [{ head: "b".repeat(40) }, { status: "DIRTY" }, { status: "CLEAN", required: [] }, { status: "CLEAN", required: [{ bucket: "pending" }] }, { checks: [{ status: "IN_PROGRESS" }, { status: "COMPLETED", conclusion: "FAILURE" }] }, { eof: true }]) {
		const calls = [];
		assert.throws(() => run(calls, options));
		assert.equal(calls.filter(c => c.startsWith("gh pr merge ")).length, options.eof ? 1 : 0);
		assert.match(calls.at(-1), /^git worktree remove/);
	}
});

test("nightly refreshes only unsettled status and verifies identity on every read", () => {
	const unknown = { mergeStateStatus: "UNKNOWN", statusCheckRollup: [] };
	const blocked = { mergeStateStatus: "BLOCKED", statusCheckRollup: [] };
	for (const [updates, expected] of [
		[[unknown, blocked, { mergeStateStatus: "CLEAN" }], "normal"],
		[[blocked, {}], "auto"],
		[[unknown, { baseRefName: "old" }], "stop"],
		[[unknown, { headRefOid: "b".repeat(40) }], "stop"],
		[[unknown, { state: "CLOSED" }], "stop"],
		[[unknown, { isDraft: true }], "stop"],
		[[unknown, Error("EOF")], "stop"],
		[[unknown, unknown, unknown, unknown, unknown], "timeout"],
	]) {
		const calls = [], delays = [], fixture = mergeFixture(calls);
		let reads = 0;
		const run = (cmd, args) => {
			const json = fixture(cmd, args);
			if (cmd !== "gh" || args[1] !== "view") return json;
			const next = updates[reads++];
			if (next instanceof Error) throw next;
			return JSON.stringify({ ...JSON.parse(json), ...next });
		};
		const go = () => autoMergePr({ branch: "nightly/x", title: "X", files: [], run, wait: ms => delays.push(ms), tmp: () => "/t/wt" });
		if (["normal", "auto"].includes(expected)) assert.equal(go(), "https://x/pull/9");
		else assert.throws(go, expected === "timeout" ? /did not settle/ : undefined);
		assert.equal(reads, updates.length);
		assert.deepEqual(delays, Array(reads - 1).fill(1000));
		const merges = calls.filter(call => call.startsWith("gh pr merge "));
		assert.equal(merges.length, Number(expected === "normal" || expected === "auto"));
		if (merges.length) assert.equal(merges[0].endsWith(" --auto"), expected === "auto");
	}
});

// brook 2026-12-05: "the nightly never runs in the dev checkout. It fetches origin, creates a fresh worktree at
// origin/main, `npm ci` there, runs the full ratchet + pi bump there ... removes the worktree after. The log header
// names the sha tested." (the 12-03/12-04 nights tested a local main stuck 15 commits behind)
test("plan: the night tests origin/main's sha in a fresh worktree, whatever branch the checkout is on", async () => {
	const { nightlyPlan } = await import("../../scripts/nightly.mjs");
	const calls = [];
	const run = (cmd, a, o) => {
		calls.push([cmd, ...a].join(" ") + (o?.cwd ? ` @${o.cwd}` : ""));
		if (a.join(" ") === "rev-parse origin/main") return "a".repeat(40);
		if (a.join(" ") === "rev-parse HEAD") return "b".repeat(40); // checkout: behind, on a feature branch
		if (a[0] === "branch") return "feature/x";
		return "";
	};
	const p = nightlyPlan({ run, tmp: () => "/tmp/wt1" });
	assert.equal(p.sha, "a".repeat(40));
	assert.equal(p.dir, "/tmp/wt1");
	assert.ok(calls.includes("git fetch -q origin main"), calls.join("\n"));
	assert.ok(calls.some(c => c.startsWith(`git worktree add --detach /tmp/wt1 ${"a".repeat(40)}`)), calls.join("\n"));
	assert.ok(calls.some(c => /^npm ci .*@\/tmp\/wt1$/.test(c)), "npm ci runs in the worktree");
	assert.ok(!calls.some(c => /checkout|reset|pull|merge/.test(c)), "the dev checkout is never touched");
	assert.match(p.header, new RegExp(`at origin/main ${"a".repeat(40)}`));
	p.cleanup();
	assert.ok(calls.includes("git worktree remove --force /tmp/wt1"));
});

// brook 2026-12-05 (parent): "launchd runs the dev checkout's scripts/nightly.mjs, which is stale. Point
// dev.brook.phi-nightly at a copy that is always current, e.g. the live release."
test("the launchd agent runs nightly.mjs from the live release, not the dev checkout", () => {
	const p = readFileSync(join(root, "scripts/dev.brook.phi-nightly.plist"), "utf8");
	const cmd = p.match(/exec \S+node (\S+nightly\.mjs)/)?.[1];
	assert.equal(cmd, "__HOME__/.phi/live/scripts/nightly.mjs");
	assert.doesNotMatch(p, /workspace\/tools\/phi\/scripts\//);
	assert.match(p, /--repo __REPO__/);
	assert.match(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts["nightly:install"], /dev\.brook\.phi-nightly\.plist/);
});

// tools 2026-12-27: term.keyEchoMs was red at 443 ms, noise. launchd delays the timers of a job without this (a 16 ms wait took
// 134 ms, a blank page drew every 70 ms), so the test browser was measured, not Phi: 265 to 349 ms per key without it, 60 to 61 with it.
test("the launchd agent is Interactive: macOS does not delay its timers, so perf measures Phi", () => {
	const p = readFileSync(join(root, "scripts/dev.brook.phi-nightly.plist"), "utf8");
	assert.match(p, /<key>ProcessType<\/key>\s*<string>Interactive<\/string>/);
});

// brook 2026-12-05: launchd runs ~/.phi/live/scripts/nightly.mjs, a path through a symlink; the entry check must still fire.
test("nightly starts when run through a symlinked path (the live release)", async () => {
	const { isMain } = await import("../../scripts/nightly.mjs");
	const { symlinkSync } = await import("node:fs");
	const d = mkdtempSync(join(tmpdir(), "nl-")); symlinkSync(join(root, "scripts"), join(d, "live"));
	const url = new URL("../../scripts/nightly.mjs", import.meta.url).href;
	assert.equal(isMain(join(d, "live/nightly.mjs"), url), true);
	assert.equal(isMain(join(root, "scripts/ratchet.mjs"), url), false);
});

// brook 2026-12-09: the kicked nightly died at `git fetch` (github SSL_ERROR_SYSCALL, the Mac proxy flake) with a stack
// trace and no red line. Rule: the fetch is tried 3 times with backoff; when all fail the night logs one
// "red: could not fetch origin/main: <first error line>" line and exits non-zero, no crash.
test("the night retries the fetch 3 times, then logs one red line instead of crashing", async () => {
	const { fetchMain } = await import("../../scripts/nightly.mjs");
	let n = 0; const waits = [];
	fetchMain({ run: () => { if (++n < 3) throw new Error("SSL_ERROR_SYSCALL\nstack"); return ""; }, wait: ms => waits.push(ms) });
	assert.equal(n, 3); assert.equal(waits.length, 2); assert.ok(waits[1] > waits[0], "backoff");
	n = 0; const logs = [];
	assert.equal(fetchMain({ run: () => { n++; throw new Error("SSL_ERROR_SYSCALL in connection\nstack"); }, wait: () => {}, log: m => logs.push(m) }), false);
	assert.equal(n, 3); assert.deepEqual(logs, ["red: could not fetch origin/main: SSL_ERROR_SYSCALL in connection"]);
});

test("a release accepts standalone packages and propagates errors from an optional base link", async t => {
	const { linkPackageBase } = await import("../../scripts/release.mjs");
	const pkg = mkdtempSync(join(tmpdir(), "nightly-package-"));
	t.after(() => rmSync(pkg, { recursive: true, force: true }));
	const base = join(pkg, "base");
	linkPackageBase(pkg, base);
	mkdirSync(join(pkg, "scripts"));
	const file = join(pkg, "scripts/link-base.mjs");
	writeFileSync(file, `import {writeFileSync} from 'node:fs'; writeFileSync('linked', process.argv[2]);`);
	linkPackageBase(pkg, base);
	assert.equal(readFileSync(join(pkg, "linked"), "utf8"), base);
	writeFileSync(file, "process.exitCode = 1;");
	assert.throws(() => linkPackageBase(pkg, base), /link-base/);
});

