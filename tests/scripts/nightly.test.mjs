// @area tools @speed pr
// @passes-on-base 2026-12-26 it failed only inside the GitHub workflow nightly, whose name the refused runs inherited
// @passes-on-base no-pin (2026-12-24): only the cases of the removed pin bump went; the other cases are unchanged
// @passes-on-base 12-24: the PI_PKGS[1] line guards the list's order, which main already has right; adding pi-agent-core at the front would have made the nightly install another package as Pi
// @passes-on-base only the gh mock changed (it answers `gh api user`); flow-nightly-noreply.test.mjs checks the new rule
// brook 2026-11-20 (option A, approved): "a launchd agent runs `nice -n 10 npm run ratchet` at 04:00 daily, logs to
// ~/.phi/logs/. On failure it adds an item to brook's 4u list (source 'phi nightly', text: 'N tests broke since
// yesterday; likely commits <shas>')."
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { autoMergePr, newFailures, PI_PKGS, piUpdate, runNightly } from "../../scripts/nightly.mjs";
import { fullRunAllowed, FULL_RUN_REFUSED, NIGHTLY_JOB } from "../../scripts/test-run.mjs";

const root = new URL("../..", import.meta.url).pathname;

// brook 2026-12-03 (dev loop redesign): "The full suite and coverage ratchet run only in the nightly; outside the
// nightly job a full run is refused deterministically (no env bypass; the nightly job identifies itself in a way agents
// don't type, e.g. launchd sets it)." launchd sets XPC_SERVICE_NAME to the job label; no PHI_FULL_RUN, no TTY exception.
test("guard: a full run is allowed only in the nightly launchd job, the GitHub workflow nightly and a Pi update's PR", () => {
	assert.equal(NIGHTLY_JOB, "dev.brook.phi-nightly");
	assert.equal(fullRunAllowed({}), false);
	assert.equal(fullRunAllowed({ PHI_FULL_RUN: "1" }), false, "the old env bypass is gone");
	assert.equal(fullRunAllowed({ XPC_SERVICE_NAME: "dev.brook.phi-proactive" }), false);
	assert.equal(fullRunAllowed({ XPC_SERVICE_NAME: NIGHTLY_JOB }), true);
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
	for (const args of [["scripts/ratchet.mjs"], ["scripts/test-run.mjs", "--tier", "nightly"], ["scripts/nightly.mjs"]]) {
		const r = spawnSync(process.execPath, args.map((a, i) => i ? a : join(root, a)), { cwd: root, env: outside(), stdio: ["pipe", "pipe", "pipe"], encoding: "utf8", timeout: 20_000 });
		assert.equal(r.status, 2, args.join(" "));
		assert.equal(r.stderr.trim(), FULL_RUN_REFUSED, args.join(" "));
		assert.doesNotMatch(r.stderr + r.stdout, /running the full suite/);
	}
});

test("the nightly runs the full suite (npm run ratchet) and tries the latest pi", () => {
	const src = readFileSync(join(root, "scripts/nightly.mjs"), "utf8");
	assert.match(src, /npm", \["view", PI_PKGS\[1\], "version"\]/);
	assert.equal(PI_PKGS[1], "@earendil-works/pi-coding-agent", "the version read and the global install are Pi itself");
	assert.match(src, /"npm", "run", "ratchet"/);
	assert.doesNotMatch(src, /PHI_FULL_RUN/);
});

test("--from (re-reading saved results) is not a full run and is never refused", () => {
	const env = outside();
	const r = spawnSync(process.execPath, [join(root, "scripts/ratchet.mjs"), "--from", mkdtempSync(join(tmpdir(), "nightly-from-"))], { cwd: root, env, encoding: "utf8", timeout: 20_000 });
	assert.doesNotMatch(r.stderr, /full run is nightly only/);
});

test("new failures: failing tonight and not failing last night, by file + name", () => {
	const tonight = [{ file: "a", name: "x", status: "fail" }, { file: "b", name: "y", status: "fail" }, { file: "c", name: "z", status: "pass" }];
	assert.deepEqual(newFailures(tonight, ["a\0x"]), ["b\0y"]);
	assert.deepEqual(newFailures(tonight, undefined), ["a\0x", "b\0y"], "no record yet: every failure is new");
});

// brook 2026-12-05 (B v2): "phi nightly (scripts/nightly.mjs writes its result; the runner reads it)": the night writes
// no 4u item; kv nightly carries ok, the text and the failures, and the health runner turns that into one item.
test("runNightly: red and green only record the result in kv nightly (text, head, failures), no 4u item", async () => {
	const kv = new Map();
	const deps = (code, fails, head) => ({
		ratchet: async () => code,
		results: () => [{ file: "tests/ok.test.mjs", name: "ok", status: "pass" }, ...fails.map(([file, name]) => ({ file, name, status: "fail" }))],
		problems: () => code ? ["failed: x"] : [],
		head: () => head, commits: (from, to) => from ? [`${to.slice(0, 7)}`] : [],
		kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: () => {},
	});
	assert.equal(await runNightly(deps(0, [], "aaaaaaa111")), 0);
	assert.equal(kv.get("nightly").ok, true);
	assert.equal(await runNightly(deps(1, [["tests/a.test.mjs", "x"], ["tests/a.test.mjs", "y"]], "bbbbbbb222")), 1);
	assert.equal(kv.get("nightly").text, "main broke: a x2 (culprit unknown); first: tests/a.test.mjs > x; rerun: node --test tests/a.test.mjs");
	assert.equal(await runNightly(deps(1, [], "ccccccc333")), 1);
	assert.match(kv.get("nightly").text, /^main broke: failed: x/);
	const n = kv.get("nightly");
	assert.deepEqual({ ...n, at: 0 }, { head: "ccccccc333", fails: [], ok: false, at: 0, lastGreen: "aaaaaaa111", text: n.text });
	assert.doesNotMatch(readFileSync(join(root, "scripts/nightly.mjs"), "utf8"), /addItem/, "the night never writes 4u items");
});

// brook 12-14: a hand-started night was refused by test-run, yet recorded red ("main broke", fails: []) and opened
// quarantine PR #18 that bumped every green count. A red ratchet with zero tests did not run: nothing recorded, no PR.
test("runNightly: a red run with zero tests did not run: no kv write, no quarantine", async () => {
	const kv = new Map(), q = [];
	const code = await runNightly({ ratchet: async () => 2, results: () => [], problems: () => [], head: () => "h", commits: () => [],
		quarantine: (...a) => q.push(a), kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: () => {} });
	assert.equal(code, 2);
	assert.equal(kv.size, 0);
	assert.equal(q.length, 0);
});

// brook 12-14 (testing.md rule 8): a file flaky tonight is quarantined at once (not after twice in 7 days); the night hands
// the quarantine step tonight's flaky and failed files (for the green-night count) and records what moved.
test("runNightly: a file flaky tonight is quarantined at once and recorded for the health runner", async () => {
	const kv = new Map(), calls = [], logs = [];
	const code = await runNightly({ ratchet: async () => 0, results: () => [], problems: () => [], head: () => "h", commits: () => [],
		flaky: () => ["tests/a.test.mjs"], kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: m => logs.push(m),
		quarantine: (flaky, failed) => { calls.push([flaky, failed]); return { added: ["tests/a.test.mjs"], released: ["tests/b.test.mjs"] }; } });
	assert.equal(code, 0);
	assert.deepEqual(calls, [[["tests/a.test.mjs"], []]]);
	assert.deepEqual(kv.get("nightly").quarantined, ["tests/a.test.mjs"]);
	assert.match(logs.join("\n"), /out of quarantine \(green nights\): tests\/b\.test\.mjs/);
});

test("the launchd agent source runs the nightly at 04:00, nice 10, logs under ~/.phi/logs", () => {
	const p = readFileSync(join(root, "scripts/dev.brook.phi-nightly.plist"), "utf8");
	assert.match(p, /<string>dev\.brook\.phi-nightly<\/string>/);
	assert.match(p, /<key>Hour<\/key>\s*<integer>4<\/integer>\s*<key>Minute<\/key>\s*<integer>0<\/integer>/);
	assert.match(p, /scripts\/nightly\.mjs/);
	assert.match(p, /\.phi\/logs\/nightly\.log/);
	assert.match(readFileSync(join(root, "scripts/nightly.mjs"), "utf8"), /"nice", \["-n", "10"/);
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
test("the full suite runs on a Pi update's PR and on no other, and the merge waits for it", () => {
	const pr = parse(readFileSync(join(root, ".github/workflows/pr.yml"), "utf8")).jobs, night = parse(readFileSync(join(root, ".github/workflows/nightly.yml"), "utf8")).jobs;
	const suite = "./.github/actions/full-suite";
	assert.deepEqual(Object.keys(pr).filter(k => pr[k].steps.some(s => s.uses === suite)), ["pi-update"]);
	assert.match(pr["pi-update"].if, /startsWith\(github\.head_ref, 'nightly\/pi-'\)/);
	assert.ok(pr.test.needs.includes("pi-update"));
	assert.ok(night.suite.steps.some(s => s.uses === suite), "the same suite as the night's");
});
test("runNightly: the pi update's result is in kv nightly for the health check; a crash in it only logs", async () => {
	const night = async piUpdate => {
		const kv = new Map(), logs = [];
		const code = await runNightly({ piUpdate, ratchet: async () => 0, results: () => [{ file: "f", name: "t", status: "pass" }], problems: () => [], head: () => "aaaaaaa", commits: () => [],
			kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: m => logs.push(m) });
		return { code, bump: kv.get("nightly").bump, logs: logs.join("\n") };
	};
	const red = await night(async () => ({ from: "1.5.2", to: "1.6.0", url: "u", kept: false, why: "red on its PR: x" }));
	assert.deepEqual([red.code, red.bump.kept, red.bump.to], [0, false, "1.6.0"], "main itself was green");
	assert.match(red.logs, /red: pi 1\.6\.0 not merged: red on its PR: x; staying on 1\.5\.2/);
	const crash = await night(async () => { throw Error("npm is down\nmore"); });
	assert.deepEqual([crash.code, crash.bump], [0, undefined]);
	assert.match(crash.logs, /pi update: did not run: npm is down$/m);
});

// brook 2026-11-22: flaky files (failed in the full run, passed alone) are named in the log (B v2, 12-05: and kept in
// kv nightly; no 4u item of their own).
test("flaky files: the log names them and kv nightly keeps them", async () => {
	const kv = new Map(), logs = [];
	const d = code => ({ ratchet: async () => code, results: () => [{ file: "tests/ok.test.mjs", name: "ok", status: "pass" }], problems: () => ["failed: x"], flaky: () => ["tests/a.test.mjs", "tests/b.test.mjs"],
		head: () => "aaaaaaa", commits: () => [], kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: m => logs.push(m) });
	await runNightly(d(0));
	assert.deepEqual(kv.get("nightly").flaky, ["tests/a.test.mjs", "tests/b.test.mjs"]);
	await runNightly(d(1));
	assert.match(logs.join("\n"), /red: .*\n?.*flaky: tests\/a\.test\.mjs, tests\/b\.test\.mjs/);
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

// brook 2026-12-03 (test tiers): "Nightly 4u card: 3 numbers: commit and pr tier wall time (p90 over last 7 days), flaky
// rate (flaky files / files run), top 10 heaviest files (time, peak MB)."
test("test-cost card: tier p90s over 7 days, flaky rate, the 10 heaviest files with peak MB", async () => {
	const { tierStats, tierCardText } = await import("../../scripts/nightly.mjs");
	const now = Date.parse("2026-12-03T04:00:00Z"), at = d => new Date(now - d * 864e5).toISOString();
	const rows = [
		...Array.from({ length: 10 }, (_, i) => ({ at: at(1), name: "tier staged", ms: (i + 1) * 1000 })),
		{ at: at(9), name: "tier staged", ms: 999_000 }, // older than 7 days
		{ at: at(2), name: "tier pr", ms: 200_000 }, { at: at(2), name: "deploy relay", ms: 99_000 },
		...Array.from({ length: 12 }, (_, i) => ({ at: at(1), name: `tests/f${i}.test.mjs`, ms: 100 * (i + 1), rssMb: 10 * i })),
		{ at: at(1), name: "tests/f0.test.mjs", ms: 50, ok: true, flaky: true },
	];
	const st = tierStats(rows, now);
	assert.equal(st.commitP90, 9000);
	assert.equal(st.prP90, 200_000);
	assert.deepEqual([st.flaky, st.files], [1, 12]);
	assert.equal(st.heavy.length, 10);
	assert.deepEqual(st.heavy[0], { name: "tests/f11.test.mjs", ms: 1200, rssMb: 110 });
	assert.ok(!st.heavy.some(h => h.name === "deploy relay"), "only test files");
	assert.match(tierCardText(st), /commit tier p90 9\.0 s .*pr tier p90 200\.0 s .*flaky 8\.3% \(1\/12 files\); heaviest: f11\.test\.mjs 1\.2 s 110 MB/);
	const kv = new Map(), logs = [];
	await runNightly({ ratchet: async () => 0, results: () => [], head: () => "h", commits: () => [], kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: m => logs.push(m), card: () => "CARD" });
	assert.ok(logs.includes("CARD"), "the card is a log line (B v2: the night writes no 4u items)");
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
	assert.match(p.header, new RegExp(`testing origin/main ${"a".repeat(40)}`));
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

// brook 2026-12-10 (repo split 3b): "the nightly tests both." Each released package (config release.packages,
// phi-personal) runs its own tests against tonight's base; a red package makes the night red and is named.
test("runNightly: released packages' tests run against tonight's base; a red one is named and the night is red", async () => {
	const kv = new Map(), base = { results: () => [], problems: () => [], head: () => "h1", commits: () => [], kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: () => {} };
	assert.equal(await runNightly({ ...base, ratchet: async () => 0, packages: async () => [{ name: "personal", code: 0 }] }), 0);
	assert.equal(kv.get("nightly").ok, true);
	assert.equal(await runNightly({ ...base, ratchet: async () => 0, packages: async () => [{ name: "personal", code: 1, sha: "abc" }] }), 1);
	assert.equal(kv.get("nightly").ok, false);
	assert.match(kv.get("nightly").text, /^package personal \(abc\) broke on base h1; rerun: cd <its checkout> && node scripts\/test.mjs --tier nightly --browser$/);
});

// 2026-12-25 (tools, nightly owners): the packages ran only on nights the base was green, so pi-x had no run from 12-15 on.
test("runNightly: a red base still runs the packages; both breaks are in the text, with the package's failing files", async () => {
	const kv = new Map(); let ran = 0;
	const night = pkg => runNightly({ ratchet: async () => 1, results: () => [{ file: "tests/a.test.mjs", name: "x", status: "fail" }], problems: () => [], head: () => "h1", commits: () => [],
		kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: () => {}, packages: async () => { ran++; return [pkg]; } });
	assert.equal(await night({ name: "personal", sha: "abc", code: 1, failed: ["tests/p.test.mjs"] }), 1);
	assert.equal(ran, 1);
	const n = kv.get("nightly");
	assert.match(n.text, /^main broke: a x1 \(culprit unknown\).*; package personal \(abc\) broke on base h1: tests\/p\.test\.mjs; rerun: .* --browser tests\/p\.test\.mjs$/);
	assert.deepEqual(n.failures.map(f => f.file), ["tests/a.test.mjs"], "a package's file is not listed as phi's");
	assert.deepEqual(n.packages, [{ name: "personal", sha: "abc", code: 1, failed: ["tests/p.test.mjs"] }]);
	assert.equal(await night({ name: "personal", sha: "abc", code: 0, failed: [] }), 1);
	assert.doesNotMatch(kv.get("nightly").text, /package/, "a green package is not named");
});

test("packageFailed reads the failing files from the package runner's last line", async () => {
	const { packageFailed } = await import("../../scripts/nightly.mjs");
	assert.deepEqual(packageFailed("x\n[test] FAIL: 300 files; failed: tests/a.test.mjs, tests/b.test.mjs; flaky (passed alone): tests/c.test.mjs\n"), ["tests/a.test.mjs", "tests/b.test.mjs"]);
	assert.deepEqual(packageFailed("[test] ok: 300 files; flaky (passed alone): tests/c.test.mjs\n"), []);
});

test("nightly accepts standalone packages and propagates errors from an optional base link", async t => {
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

// brook 2026-12-19 (perf-bench): the night runs the perf step; a metric +20% over its 7-day median is a red log line
// ("perf: <metric> <now> vs 7d median <m> (+x%)") and lands in kv nightly `perf`; a crashed step is one line, not a red night.
test("runNightly: perf red lines go to the log and kv nightly; a perf crash only logs", async () => {
	const kv = new Map(), logs = [];
	const deps = perf => ({ ratchet: async () => 0, results: () => [{ file: "tests/ok.test.mjs", name: "ok", status: "pass" }], problems: () => [], head: () => "aaaaaaa111", commits: () => [],
		kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v), log: l => logs.push(l), perf });
	assert.equal(await runNightly(deps(async () => ["red: perf: hub.startMs 60 vs 7d median 40 (+50%)", "perf: 2/2 metrics measured, 1 red"])), 0);
	assert.ok(logs.includes("red: perf: hub.startMs 60 vs 7d median 40 (+50%)"));
	assert.deepEqual(kv.get("nightly").perf, ["perf: hub.startMs 60 vs 7d median 40 (+50%)"]);
	logs.length = 0;
	assert.equal(await runNightly(deps(async () => { throw new Error("chromium missing"); })), 0);
	assert.ok(logs.includes("perf: did not run: chromium missing"));
	assert.equal(kv.get("nightly").perf, undefined);
});
