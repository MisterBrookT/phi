#!/usr/bin/env node
// The nightly full run (brook 11-20, option A): launchd (scripts/dev.brook.phi-nightly.plist, 04:00) runs
// `nice -n 10 npm run ratchet` (launchd's XPC_SERVICE_NAME lets it run; nothing else may). Its result ("N tests broke since
// yesterday; likely commits <shas>", the pi bump, flaky and quarantined files) goes to kv `nightly`; the health runner puts it on 4u.
// It runs main as pinned, then opens a PR for a newer pi and waits for it: the full suite on that PR decides (piUpdate).
// brook 2026-11-22: flaky files (failed in the run, passed alone; .ratchet/last.json `flaky`) are named in the log.
// brook 12-05: the night never runs in the dev checkout (its local main went stale and agents work there): nightlyPlan
// fetches origin, adds a detached worktree at origin/main, `npm ci` there; ratchet, pi update and quarantine run there; the
// .ratchet results are copied back to the checkout's .ratchet (doctor reads them) and the worktree is removed.
// Last night's head and failures live in phi.db kv `nightly`. Log: ~/.phi/logs/nightly.log (launchd stdout/stderr).
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bisect, failureList, failureText, prOf } from "./culprit.mjs";
import { cleanWorktrees, repoList } from "./worktree-cleanup.mjs";
import { linkPackageBase } from "./release.mjs";
import { parseJunit, suiteEnv, suitePreload } from "./ratchet.mjs";
import { BUDGET, FULL_RUN_REFUSED, TEST_FLAGS, TIMINGS, budgetVerdict, fullRunAllowed, logTiming } from "./test-run.mjs";
import { lastPass, pickHandout, sortRed } from "./nightly-breaks.mjs";
import { addQuarantine, closeQuarantinePrs, nightTally, readQuarantine } from "./quarantine.mjs";

// brook 12-05: launchd runs this from the live release (~/.phi/live, kept current by release.mjs), never the dev checkout;
// `--repo <checkout>` names the git repo it fetches and adds worktrees from (default: the dir this file is in).
const ai = process.argv.indexOf("--repo");
const root = ai > 0 ? process.argv[ai + 1] : fileURLToPath(new URL("..", import.meta.url));
const key = t => `${t.file}\0${t.name}`;

/** Failures tonight that were not failing last night (no record: all of them). */
export const newFailures = (tonight, lastFails) => tonight.filter(t => t.status === "fail").map(key).filter(k => !(lastFails ?? []).includes(k));

// brook 2026-12-03 (test tiers): one log line a night with the test-cost numbers, from ~/.phi/timings.jsonl (last 7 days):
// commit and pr tier wall time (p90), flaky rate (flaky files / files run), top 10 heaviest files (median time, peak MB).
const p90 = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(0.9 * s.length) - 1)] : undefined; };
const med = xs => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };
export function tierStats(rows, now = Date.now()) {
	const week = rows.filter(r => now - Date.parse(r.at) <= 7 * 864e5);
	const tier = re => week.filter(r => re.test(r.name)).map(r => r.ms);
	const files = week.filter(r => /\.test\.(mjs|ts|js)$/.test(r.name) && r.ms > 0), by = new Map();
	for (const r of files) (by.get(r.name) ?? by.set(r.name, []).get(r.name)).push(r);
	const flaky = new Set(week.filter(r => r.flaky).map(r => r.name));
	const heavy = [...by].map(([name, rs]) => ({ name, ms: med(rs.map(r => r.ms)), rssMb: Math.max(0, ...rs.map(r => r.rssMb ?? 0)) || undefined })).sort((a, b) => b.ms - a.ms).slice(0, 10);
	return { commitP90: p90(tier(/^tier (staged|changed|commit)$/)), prP90: p90(tier(/^tier pr\b/)), flakyRate: by.size ? flaky.size / by.size : 0, flaky: flaky.size, files: by.size, heavy };
}
export function tierCardText(st) {
	const s = ms => ms == null ? "n/a" : `${(ms / 1000).toFixed(1)} s`;
	return `tests (7 d): commit tier p90 ${s(st.commitP90)} (budget 30 s), pr tier p90 ${s(st.prP90)} (budget 5 min), flaky ${(100 * st.flakyRate).toFixed(1)}% (${st.flaky}/${st.files} files); heaviest: `
		+ st.heavy.map(h => `${h.name.replace(/^tests\//, "")} ${s(h.ms)}${h.rssMb ? ` ${h.rssMb} MB` : ""}`).join(", ");
}

/** The files a package's scripts/test.mjs names as failed in its last line ("[test] FAIL: 300 files; failed: a, b; flaky ..."). */
export const packageFailed = out => /^\[test\] FAIL: .*?; failed: ([^;\n]+)/m.exec(out)?.[1].split(", ").map(f => f.trim()).filter(Boolean) ?? [];
const packageFlaky = out => /^\[test\] (?:FAIL|ok): .*?flaky \(passed alone\): ([^;\n]+)/m.exec(out)?.[1].split(", ").map(f => f.trim()).filter(Boolean) ?? [];
/** A package's run -> its new breaks, known flaky files and quarantine. `quarantined` is its list from before the run. */
export async function packageNight(out, quarantined, failsAlone) {
	const failed = packageFailed(out), flaky = packageFlaky(out), { breaks, known } = await sortRed(failed, quarantined, failsAlone);
	return { failed, breaks, known: [...known, ...quarantined.filter(q => flaky.includes(q.file)).map(({ file, at }) => ({ file, at }))], quarantined: quarantined.map(({ file, at }) => ({ file, at })) };
}
const packageText = head => ({ failed, breaks, ...rest }) => packageLine(head, { ...rest, failed: breaks ?? failed });
const packageLine = (head, p) => `package ${p.name}${p.sha ? ` (${p.sha})` : ""} broke on base ${head}${p.failed?.length ? `: ${p.failed.join(", ")}` : ""}; rerun: cd <its checkout> && node scripts/test.mjs --tier nightly --browser${p.failed?.length ? ` ${p.failed.join(" ")}` : ""}`;

/** One night. deps make it testable; the real ones are below. -> the exit code of main's run.
 *  brook 12-05 (B v2): the night writes no 4u items. Its result goes to phi.db kv `nightly` ({head, fails, ok, at, text,
 *  flaky, quarantined, bump}); the health runner (plugins/health/runner.ts, checks nightly and pi-bump) reads it.
 *  brook 12-06 (baseline first): the suite runs on origin/main as pinned first; red main = "main broke: <tests>".
 *  tools 12-26: then a newer pi goes through its own PR (piUpdate), on a red night too. brook 12-06 (loop): real failures (red when rerun alone) get a culprit (scripts/culprit.mjs) and the record
 *  a failure list; the text is the health item's, self-contained for the session brook hands it to. No auto-revert. */
export async function runNightly(d) {
	const last = d.kvGet("nightly"), baseCode = await d.ratchet(), head = d.head();
	// brook 12-14: a refused or crashed ratchet (red, zero tests) is "did not run": no kv write, no quarantine PR (bogus #18).
	if (baseCode !== 0 && !d.results().length) { d.log(`did not run: ratchet exit ${baseCode} with zero tests; nothing recorded`); return baseCode; }
	const tonight = d.results(), fresh = newFailures(tonight, last?.fails), flakyTonight = d.flaky?.() ?? [], inQuarantine = d.quarantined?.() ?? [];
	const fails = tonight.filter(t => t.status === "fail").map(key), redFiles = [...new Set(fails.map(k => k.split("\0")[0]))];
	// brook 12-10 (repo split): each released package's own tests against tonight's base, also when the base is red
	// (12-25: they ran on green nights only, so pi-x had no night run from 12-15 on).
	const pkgs = await d.packages?.() ?? [], pkgRed = pkgs.filter(p => p.code !== 0 && (!p.breaks || p.breaks.length || !p.failed?.length));
	// tools 12-25: only new breaks turn the night red; a quarantined file that passes a rerun alone does not (nightly-breaks.mjs).
	const { breaks, known } = await sortRed(redFiles.filter(f => !flakyTonight.includes(f)), inQuarantine, d.failsAlone ?? (() => true));
	const otherProblem = !redFiles.length || d.problems().some(p => !p.startsWith("failed: "));
	const baseRed = baseCode !== 0 && (breaks.length > 0 || otherProblem), code = baseRed ? baseCode : pkgRed.length ? 1 : 0;
	const lastGreen = code === 0 ? head : last?.lastGreen, passed = lastPass(breaks, last);
	const inRepo = (repo, rows) => rows.map(r => typeof r === "string" ? { repo, file: r } : { repo, ...r });
	const picked = pickHandout({ handed: last?.handed, breaks: [...inRepo("phi", breaks), ...pkgs.flatMap(p => inRepo(p.name, p.breaks ?? p.failed ?? []))],
		known: [...inRepo("phi", [...known, ...inQuarantine.filter(q => flakyTonight.includes(q.file)).map(({ file, at }) => ({ file, at }))]), ...pkgs.flatMap(p => inRepo(p.name, p.known ?? []))],
		quarantined: [...inRepo("phi", inQuarantine), ...pkgs.flatMap(p => inRepo(p.name, p.quarantined ?? []))] });
	// Only phi's new breaks that are handed out tonight are bisected, each file alone, from where it last passed.
	const culprits = {};
	for (const h of picked.handout) if (h.repo === "phi" && h.kind === "break" && d.culprit) h.culprit = culprits[h.file] = passed[h.file] ? await d.culprit(h.file, passed[h.file], head) : { unknown: "no night where it passed" };
	const pkgText = pkgRed.map(packageText(head)).join("; ");
	let text = "", bump = null, failures;
	if (baseRed && (failures = failureList(tonight.filter(t => breaks.includes(t.file)), [])).length) {
		failures = failures.map(f => ({ ...f, ...(culprits[f.file]?.sha ? { culprit: culprits[f.file].sha } : {}) }));
		text = failureText(failures, culprits);
		d.log(`red: ${text}`);
	} else if (baseRed) {
		const names = fails.map(k => k.replace("\0", " > "));
		const shown = names.length ? `${names.slice(0, 10).join(", ")}${names.length > 10 ? ` (+${names.length - 10} more)` : ""}` : (d.problems().join("; ") || "see ~/.phi/logs/nightly.log");
		text = `main broke: ${shown}; likely commits ${d.commits(last?.head, head).join(" ") || "none (no new commits)"}`;
		d.log(`red: ${text}${fresh.length ? ` (${fresh.length} new since yesterday)` : ""}`);
	} else if (!pkgRed.length) d.log(`green at ${head.slice(0, 7)}`);
	if (pkgText) { d.log(`red: ${pkgText}`); text = [text, pkgText].filter(Boolean).join("; "); }
	if (known.length) d.log(`known flaky, red tonight: ${known.map(k => `${k.file} (in quarantine since ${k.at})`).join(", ")}`);
	if (picked.handout.length) d.log(`handed out: ${picked.handout.map(h => `${h.repo} ${h.file} (${h.kind})`).join(", ")}`);
	try { bump = await d.piUpdate?.() ?? null; } catch (e) { d.log(`pi update: did not run: ${String(e.message ?? e).split("\n")[0]}`); }
	if (bump) d.log(bump.kept ? `pi ${bump.from} -> ${bump.to}: the full suite passed on its PR, merged (${bump.url})` : `red: pi ${bump.to} not merged: ${bump.why}; staying on ${bump.from} (${bump.url})`);
	const flaky = d.flaky?.() ?? [];
	if (flaky.length) d.log(`flaky: ${flaky.join(", ")}`);
	// brook 12-14 (testing.md rule 8): a file flaky tonight is quarantined at once; 3 green nights in a row release one.
	const { added: quarantined = [], released = [] } = d.quarantine?.(flaky, fails.map(k => k.split("\0")[0])) ?? {};
	if (quarantined.length) d.log(`${quarantined.length} test file(s) quarantined (flaky tonight; non-blocking in the gate now): ${quarantined.join(", ")}`);
	if (released.length) d.log(`${released.length} test file(s) out of quarantine (green nights): ${released.join(", ")}`);
	// brook 12-05: files over 500 code lines that shrank get a lower number in tests/file-size-baseline.json.
	if (code === 0) d.fileSize?.();
	// brook 12-19 (perf-bench): scripts/perf.mjs measures each part, appends to ~/.phi/perf.jsonl; a metric >= +20% over its
	// 7-day median is a red line here and in kv nightly `perf` (scripts/perf-rule.mjs).
	let perfRed = [];
	try { const lines = await d.perf?.() ?? []; for (const l of lines) d.log(l); perfRed = lines.filter(l => l.startsWith("red: perf:")).map(l => l.slice(5)); } catch (e) { d.log(`perf: did not run: ${String(e.message ?? e).split("\n")[0]}`); }
	const card = d.card?.();
	if (card) d.log(card);
	// Only the base and configured package checkouts participate in cleanup.
	try { const l = d.cleanWorktrees?.(); if (l) d.log(l); } catch (e) { d.log(`worktree cleanup failed: ${String(e.message ?? e).split("\n")[0]}`); }
	d.kvSet("nightly", { head, fails, ok: code === 0, at: new Date().toISOString(), ...(lastGreen ? { lastGreen } : {}), ...(text ? { text } : {}), ...(pkgs.length ? { packages: pkgs } : {}), ...(failures?.length ? { failures } : {}), ...(known.length ? { known } : {}), ...(Object.keys(passed).length ? { lastPass: passed } : {}), ...(picked.handout.length ? { handout: picked.handout } : {}), ...(picked.handed.length ? { handed: picked.handed } : {}), ...(flaky.length ? { flaky } : {}), ...(quarantined.length ? { quarantined } : {}), ...(bump ? { bump } : {}), ...(perfRed.length ? { perf: perfRed } : {}) });
	return code;
}

function mergeMode(pr, url, run) {
	if (pr.mergeStateStatus === "CLEAN") {
		const required = JSON.parse(run("gh", ["pr", "checks", url, "--required", "--json", "bucket"]));
		if (!Array.isArray(required) || !required.length || required.some(check => check?.bucket !== "pass")) throw Error("Nightly PR required checks are not verified successful");
		return false;
	}
	const waiting = new Set(["QUEUED", "IN_PROGRESS", "PENDING", "REQUESTED", "WAITING", "EXPECTED"]);
	const failed = new Set(["FAILURE", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE", "STALE", "ERROR"]);
	const checks = pr.statusCheckRollup;
	if (["BLOCKED", "UNSTABLE"].includes(pr.mergeStateStatus) && Array.isArray(checks) && checks.some(check => waiting.has(check?.status ?? check?.state)) && !checks.some(check => failed.has(check?.conclusion ?? check?.state))) return true;
	throw Error("Nightly PR is not clean or waiting for checks");
}

const PR_STATUS_READS = 5;
const PR_STATUS_INTERVAL_MS = 1_000;
function readMergeState(run, url, head, wait) {
	for (let attempt = 1; attempt <= PR_STATUS_READS; attempt++) {
		const pr = JSON.parse(run("gh", ["pr", "view", url, "--json", "state,isDraft,baseRefName,headRefOid,mergeStateStatus,statusCheckRollup"]));
		if (pr.headRefOid !== head || pr.baseRefName !== "main" || pr.state !== "OPEN" || pr.isDraft !== false) throw Error("Nightly PR is not open against main at the pushed head");
		const initializing = ["UNKNOWN", "BLOCKED"].includes(pr.mergeStateStatus) && Array.isArray(pr.statusCheckRollup) && !pr.statusCheckRollup.length;
		if (!initializing) return pr;
		if (attempt < PR_STATUS_READS) wait(PR_STATUS_INTERVAL_MS);
	}
	throw Error("Nightly PR status did not settle");
}

/** The signed-in GitHub user's noreply address. Throws rather than let a commit carry this Mac's git email. */
function noreplyEmail(run) {
	let user, why = "unexpected answer";
	try { user = run("gh", ["api", "user", "--jq", '"\\(.id)+\\(.login)"']); } catch (e) { why = String(e.stderr || e.message || e).trim().split("\n")[0]; }
	if (!/^\d+\+[\w-]+(\[bot\])?$/.test(user ?? "")) throw Error(`Cannot read the GitHub noreply address from gh api user (${why}); nothing committed`);
	return `${user}@users.noreply.github.com`;
}

// Nightly writes go to a fresh worktree off origin/main, not the checkout. It pushes a branch and
// opens a PR and requests squash merge only for the exact pushed head. -> the PR url.
export function autoMergePr({ branch, title, files, run = (cmd, a) => execFileSync(cmd, a, { cwd: root, encoding: "utf8" }).trim(),
	copy = (f, wt) => copyFileSync(join(dir, f), join(wt, f)), tmp = () => mkdtempSync(join(tmpdir(), "phi-nightly-")), wait = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) }) {
	run("git", ["fetch", "-q", "origin", "main"]);
	const email = noreplyEmail(run), wt = tmp();
	run("git", ["worktree", "add", "-B", branch, wt, "origin/main"]);
	try {
		for (const f of files) copy(f, wt);
		run("git", ["-C", wt, "add", "--", ...files]);
		// Set in the environment: it outranks every git config.
		run("env", [`GIT_AUTHOR_EMAIL=${email}`, `GIT_COMMITTER_EMAIL=${email}`, "git", "-C", wt, "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", title]);
		const head = run("git", ["-C", wt, "rev-parse", "HEAD"]);
		if (!/^[\da-f]{40}$/.test(head)) throw Error("Cannot verify nightly PR head");
		run("git", ["-C", wt, "push", "-q", "--no-verify", "origin", `${head}:refs/heads/${branch}`]);
		return openUpdate({ branch, title, head, run, wait });
	} finally { run("git", ["worktree", "remove", "--force", wt]); }
}

function openUpdate({ branch, title, head, run, wait }) {
	const url = run("gh", ["pr", "create", "--head", branch, "--base", "main", "--title", title, "--body", "Automated update proposed by scripts/nightly.mjs. GitHub checks apply before merge."]);
	const pr = readMergeState(run, url, head, wait);
	const auto = mergeMode(pr, url, run);
	run("gh", ["pr", "merge", url, "--squash", "--match-head-commit", head, ...(auto ? ["--auto"] : [])]);
	return url;
}

/** brook 12-09: github fetches flake through the Mac proxy (SSL_ERROR_SYSCALL). 3 tries with backoff; then one red line
 * and false (no stack trace). -> true when fetched. */
export function fetchMain({ run = (cmd, a) => execFileSync(cmd, a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 }),
	wait = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms), log = m => console.log(`[nightly ${new Date().toISOString()}] ${m}`) } = {}) {
	let err;
	for (let i = 0; i < 3; i++) {
		if (i) wait(15_000 * 2 ** (i - 1));
		try { run("git", ["fetch", "-q", "origin", "main"]); return true; } catch (e) { err = e; }
	}
	const why = String(err?.stderr || err?.message || err).split("\n").map(l => l.replace(/^(fatal|error): /, "").trim()).find(l => l && !/^Command failed/.test(l)) ?? "unknown";
	log(`red: could not fetch origin/main: ${why}`);
	return false;
}

/** The worktree the night tests: origin/main's sha, never the checkout's branch. -> {sha, dir, header, cleanup}. */
export function nightlyPlan({ run = (cmd, a, o) => execFileSync(cmd, a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 900_000, ...o }).trim(),
	tmp = () => mkdtempSync(join(tmpdir(), "phi-night-")), wait, log } = {}) {
	if (!fetchMain({ run: (cmd, a) => run(cmd, a, { stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 }), wait, log })) return null;
	const sha = run("git", ["rev-parse", "origin/main"]), dir = tmp();
	run("git", ["worktree", "add", "--detach", dir, sha]);
	const cleanup = () => { try { run("git", ["worktree", "remove", "--force", dir]); } catch {} };
	try {
		run("npm", ["ci", "--prefer-offline", "--no-audit", "--no-fund", "--ignore-scripts"], { cwd: dir });
		// brook 12-09: the browsers this worktree's Playwright drives (the shared cache is pruned by any other install).
		run("npx", ["playwright", "install", "chromium", "webkit"], { cwd: dir });
	} catch (e) { cleanup(); throw e; }
	return { sha, dir, header: `testing origin/main ${sha} in ${dir}`, cleanup };
}

let dir = root;
const git = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" }).trim();
const sh = (cmd, a) => execFileSync(cmd, a, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
export const PI_PKGS = ["@earendil-works/pi-ai", "@earendil-works/pi-coding-agent", "@earendil-works/pi-tui", "@earendil-works/pi-agent-core"];
const prFailed = e => console.error(`[nightly] no PR: ${String(e?.message ?? e).split("\n")[0]}`);
const RED = ["FAILURE", "TIMED_OUT", "CANCELLED", "STARTUP_FAILURE"];
const redChecks = pr => (pr.statusCheckRollup ?? []).filter(c => RED.includes(c.conclusion ?? c.state)).map(c => c.name ?? c.context);
/** Why an update's PR will not merge; "" while it still can. */
function stopped(pr) {
	if (pr.state === "CLOSED") return "its PR was closed";
	const red = redChecks(pr);
	return red.includes("test (locked)") ? `red on its PR: ${red.filter(n => n !== "test (locked)").join(", ")}` : "";
}
/** Wait until GitHub merged the PR; red or too late: close it. -> "" when merged, else why not. */
async function mergedOrClosed(url, { run, wait, everyMs, limitMs }) {
	const read = () => { try { return JSON.parse(run("gh", ["pr", "view", url, "--json", "state,statusCheckRollup"])); } catch { return {}; } }; // {}: GitHub cannot be asked now
	let why = "";
	for (let left = limitMs; left > 0 && !why; left -= everyMs) {
		await wait(everyMs);
		const pr = read(); if (pr.state === "MERGED") return "";
		why = stopped(pr);
	}
	try { run("gh", ["pr", "close", url, "--delete-branch"]); } catch { if (read().state === "MERGED") return ""; } // merged just now
	return why || `no result after ${Math.round(limitMs / 60_000)} min`;
}
/** tools 2026-12-26: a newer Pi is a PR like any other. The full suite runs on it on GitHub (pr.yml, job pi-update) and GitHub
 *  merges it only when green; only then is it installed on this Mac. Otherwise the PR is closed and the next night tries again.
 *  -> null when Pi is the newest, else {from, to, url, kept, why?}. */
export async function piUpdate({ run = sh, pin = () => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).devDependencies[PI_PKGS[1]],
	open = autoMergePr, wait = ms => new Promise(r => setTimeout(r, ms)), everyMs = 60_000, limitMs = 90 * 60_000 } = {}) {
	const from = pin(), to = run("npm", ["view", PI_PKGS[1], "version"]);
	if (!to || to === from) return null;
	run("npm", ["install", "--ignore-scripts", "--save-dev", "--save-exact", ...PI_PKGS.map(p => `${p}@${to}`)]);
	const url = open({ branch: `nightly/pi-${to}`, title: `deps: pi ${to} (nightly update, full suite on this PR)`, files: ["package.json", "package-lock.json"] });
	const why = await mergedOrClosed(url, { run, wait, everyMs, limitMs });
	if (why) return { from, to, url, kept: false, why };
	run("npm", ["install", "-g", `${PI_PKGS[1]}@${to}`]);
	return { from, to, url, kept: true };
}
const timings = () => { try { return readFileSync(TIMINGS, "utf8").split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch {} }).filter(Boolean); } catch { return []; } };
/** One test file run alone in the night's worktree. -> true when it fails. */
const runAlone = file => spawnSync(process.execPath, [...suitePreload(dir), ...TEST_FLAGS, "--test", file], { cwd: dir, env: suiteEnv(process.env, ""), stdio: "ignore", timeout: BUDGET.hangMs }).status !== 0;
const realDeps = async () => {
	const { kvGet, kvSet } = await import("../plugins/core/phidb.ts");
	const { readConfig } = await import("../plugins/core/config.ts");
	const packages = readConfig().release.packages;
	return {
		piUpdate,
		ratchet: () => new Promise(done => {
			// brook 2026-12-03: the nightly tier's wall time against BUDGET.nightlyMs (over = warning, over 2x = red).
			const t0 = Date.now(), p = spawn("nice", ["-n", "10", "npm", "run", "ratchet"], { cwd: dir, env: process.env, stdio: ["ignore", "inherit", "inherit"] });
			const end = c => { const ms = Date.now() - t0, v = budgetVerdict("nightly", ms); logTiming([{ name: "tier nightly", ms, ok: c === 0, ...(v.level !== "ok" ? { over: v.level } : {}) }]); if (v.message) console.log(v.message); done(v.level === "fail" ? c || 1 : c); };
			p.on("close", c => end(c ?? 1)); p.on("error", () => end(1));
		}),
		// brook 12-14 (audit): files relative to the night's worktree, not this release; absolute paths never matched the
		// flaky list, so every flaky file was reported as "main broke" and bisected (the bogus "red since #260").
		results: () => { try { return parseJunit(readFileSync(join(dir, ".ratchet/junit.xml"), "utf8"), dir); } catch { return []; } },
		problems: () => { try { return JSON.parse(readFileSync(join(dir, ".ratchet/last.json"), "utf8")).problems ?? []; } catch { return []; } },
		flaky: () => { try { return JSON.parse(readFileSync(join(dir, ".ratchet/last.json"), "utf8")).flaky ?? []; } catch { return []; } },
		cleanWorktrees: () => cleanWorktrees(repoList(root, packages)),
		card: () => tierCardText(tierStats(timings())),
		perf: async () => {
			const r = spawnSync("nice", ["-n", "10", process.execPath, "scripts/perf.mjs", "--append"], { cwd: dir, encoding: "utf8", timeout: 900_000 });
			return (r.stdout ?? "").split("\n").filter(l => /^(red: )?perf:/.test(l));
		},
		quarantine: (flaky, failed) => {
			const at = new Date().toISOString().slice(0, 10);
			const added = addQuarantine(flaky.map(file => ({ file, at, why: "flaky in the nightly (failed, then passed alone)" })), dir);
			const { released, changed } = nightTally([...flaky, ...failed].filter(f => !added.includes(f)), dir);
			if (added.length || changed) try { autoMergePr({ branch: `nightly/quarantine-${at}`, title: `tests: quarantine${added.length ? ` +${added.join(", ")}` : ""}${released.length ? ` -${released.join(", ")} (green nights)` : ""}${!added.length && !released.length ? " green-night counts" : ""}`, files: ["tests/quarantine.json"] }); } catch (e) { prFailed(e); }
			// brook 12-20 (quarantine-prs): the gate's quarantine PRs that conflict or whose files are no longer flaky close.
			try { for (const p of closeQuarantinePrs([...flaky, ...failed], { root: dir, log: console.error })) console.error(`quarantine: closed ${p.url} (${p.why})`); }
			catch (e) { console.error(`quarantine: could not list the quarantine PRs (${String(e.message ?? e).split("\n")[0]})`); }
			return { added, released };
		},
		fileSize: () => {
			try {
				execFileSync(process.execPath, ["scripts/file-size.mjs", "--write"], { cwd: dir, stdio: "inherit" });
				if (git("status", "--porcelain", "tests/file-size-baseline.json")) autoMergePr({ branch: `nightly/file-size-${new Date().toISOString().slice(0, 10)}`, title: "tests: lower tests/file-size-baseline.json (files shrank)", files: ["tests/file-size-baseline.json"] });
			} catch (e) { prFailed(e); }
		},
		quarantined: () => readQuarantine(dir).files,
		failsAlone: file => runAlone(file) && runAlone(file),
		// brook 12-06, 12-25 one file at a time: bisect it over from..head in this worktree, then back to head. A commit without
		// the file counts as passing.
		culprit: async (file, from, to) => {
			let commits; try { commits = git("rev-list", "--reverse", "--first-parent", `${from}..${to}`).split("\n").filter(Boolean); } catch { return { unknown: "the commit where it last passed is not found" }; }
			try {
				const r = await bisect({ commits, good: from, failsAt: sha => { git("checkout", "-q", "--detach", sha); return existsSync(join(dir, file)) && runAlone(file); } });
				return r.sha ? { sha: r.sha, ...prOf(git("log", "-1", "--format=%s", r.sha)) } : r;
			} catch (e) { return { unknown: String(e.message ?? e).split("\n")[0] }; } finally { try { git("checkout", "-q", "--detach", to); } catch {} }
		},
		// Each package runs its own suite, with base links only if it requests them.
		packages: async () => {
			const rows = [];
			for (const { name, repo: url } of packages) rows.push(await (async () => {
				const pd = join(dir, ".packages", name);
				try {
					execFileSync("git", ["clone", "-q", "--depth", "1", url, pd], { stdio: "inherit", timeout: 300_000 });
					const sha = execFileSync("git", ["-C", pd, "rev-parse", "--short=12", "HEAD"], { encoding: "utf8" }).trim();
					execFileSync("npm", ["ci", "--prefer-offline", "--no-audit", "--no-fund", "--ignore-scripts"], { cwd: pd, stdio: "inherit", timeout: 900_000 });
					linkPackageBase(pd, dir);
					const quarantined = readQuarantine(pd).files; // before the run: it adds tonight's own flaky files
					const failsAlone = file => [1, 2].every(() => spawnSync(process.execPath, ["scripts/test.mjs", "--browser", file], { cwd: pd, stdio: "ignore", timeout: 2 * BUDGET.hangMs }).status !== 0);
					const r = spawnSync("nice", ["-n", "10", process.execPath, "scripts/test.mjs", "--tier", "nightly", "--browser"], { cwd: pd, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", maxBuffer: 256 << 20, timeout: 3_600_000 });
					process.stdout.write(r.stdout ?? "");
					console.log(`[nightly] package ${name} ${sha}: exit ${r.status}`);
					return { name, sha, code: r.status ?? 1, ...await packageNight(r.stdout ?? "", quarantined, failsAlone) };
				} catch (e) { console.log(`[nightly] package ${name}: ${String(e.message ?? e).split("\n")[0]}`); return { name, code: 1 }; }
			})());
			return rows;
		},
		head: () => { try { return git("rev-parse", "HEAD"); } catch { return "unknown"; } },
		commits: (from, to) => { if (!from || from === to) return []; try { return git("log", "--format=%h", "--no-merges", `${from}..${to}`).split("\n").filter(Boolean).slice(0, 12); } catch { return []; } },
		kvGet: k => kvGet(k), kvSet: (k, v) => kvSet(k, v),
		log: m => console.log(`[nightly ${new Date().toISOString()}] ${m}`),
	};
};

// brook 12-05: launchd starts it through the ~/.phi/live symlink, so compare real paths (a plain === silently ran nothing).
export const isMain = (argv1, url) => { try { return realpathSync(argv1) === realpathSync(fileURLToPath(url)); } catch { return false; } };
if (isMain(process.argv[1], import.meta.url)) {
	// brook 12-14: a hand start was refused by test-run, yet the night recorded red and opened a quarantine PR (#18).
	if (!fullRunAllowed()) { console.error(FULL_RUN_REFUSED); process.exit(2); }
	const plan = nightlyPlan(); if (!plan) process.exit(1); dir = plan.dir;
	console.log(`[nightly ${new Date().toISOString()}] ${plan.header}`);
	let code = 1;
	try { code = await runNightly(await realDeps()); }
	finally {
		try { mkdirSync(join(root, ".ratchet"), { recursive: true }); cpSync(join(dir, ".ratchet"), join(root, ".ratchet"), { recursive: true }); } catch {}
		plan.cleanup();
	}
	process.exit(code);
}
