#!/usr/bin/env node
// The Mac's 04:00 job (launchd, scripts/dev.brook.phi-nightly.plist). The full suite runs on GitHub (nightly.yml); this keeps
// only what needs this Mac:
//   Pi update          Pi is installed here, once its PR is merged
//   perf               the numbers are this Mac's, compared with its own last 7 days
//   worktree cleanup   the worktrees are on this disk
// It works in a fresh worktree at origin/main, never in the checkout, and removes it after. kv `nightly` = {head, at, bump?,
// perf?}, read by the health runner. Log: ~/.phi/logs/nightly.log (launchd stdout/stderr).
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, realpathSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanWorktrees, repoList } from "./worktree-cleanup.mjs";

// brook 12-05: launchd runs this from the live release (~/.phi/live, kept current by release.mjs), never the dev checkout;
// `--repo <checkout>` names the git repo it fetches and adds worktrees from (default: the dir this file is in).
const ai = process.argv.indexOf("--repo");
const root = ai > 0 ? process.argv[ai + 1] : fileURLToPath(new URL("..", import.meta.url));
export const NIGHTLY_JOB = "dev.brook.phi-nightly";
const line = e => String(e?.message ?? e).split("\n")[0];

/** One night: each step alone, a crash in one is a log line and the next still runs. deps make it testable. */
export async function runNightly(d) {
	const step = async (name, f) => { try { return await f(); } catch (e) { d.log(`${name}: did not run: ${line(e)}`); } };
	const bump = await step("pi update", d.piUpdate);
	if (bump) d.log(bump.kept ? `pi ${bump.from} -> ${bump.to}: the full suite passed on its PR, merged (${bump.url})` : `red: pi ${bump.to} not merged: ${bump.why}; staying on ${bump.from} (${bump.url})`);
	const lines = await step("perf", d.perf) ?? [], perf = lines.filter(l => l.startsWith("red: perf:")).map(l => l.slice(5));
	for (const l of lines) d.log(l);
	const cleaned = await step("worktree cleanup", d.cleanWorktrees);
	if (cleaned) d.log(cleaned);
	d.kvSet("nightly", { head: d.head, at: new Date().toISOString(), ...(bump ? { bump } : {}), ...(perf.length ? { perf } : {}) });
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

/** The worktree the night works in: origin/main's sha, never the checkout's branch. -> {sha, dir, header, cleanup}. */
export function nightlyPlan({ run = (cmd, a, o) => execFileSync(cmd, a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 900_000, ...o }).trim(),
	tmp = () => mkdtempSync(join(tmpdir(), "phi-night-")), wait, log } = {}) {
	if (!fetchMain({ run: (cmd, a) => run(cmd, a, { stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 }), wait, log })) return null;
	const sha = run("git", ["rev-parse", "origin/main"]), dir = tmp();
	run("git", ["worktree", "add", "--detach", dir, sha]);
	const cleanup = () => { try { run("git", ["worktree", "remove", "--force", dir]); } catch {} };
	try {
		run("npm", ["ci", "--prefer-offline", "--no-audit", "--no-fund", "--ignore-scripts"], { cwd: dir });
		// brook 12-09: the browser perf drives (the shared cache is pruned by any other install).
		run("npx", ["playwright", "install", "chromium"], { cwd: dir });
	} catch (e) { cleanup(); throw e; }
	return { sha, dir, header: `at origin/main ${sha} in ${dir}`, cleanup };
}

let dir = root;
const sh = (cmd, a) => execFileSync(cmd, a, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
export const PI_PKGS = ["@earendil-works/pi-ai", "@earendil-works/pi-coding-agent", "@earendil-works/pi-tui", "@earendil-works/pi-agent-core"];
const RED = ["FAILURE", "TIMED_OUT", "CANCELLED", "STARTUP_FAILURE"];
const nameOf = c => c.name ?? c.context;
/** A red check's name, with what it says itself: its first titled annotation (a job prints `::error title=...::...`). */
function redCheck(c, run) {
	const id = /\/job\/(\d+)/.exec(c.detailsUrl ?? "")?.[1];
	try { const said = JSON.parse(run("gh", ["api", `repos/{owner}/{repo}/check-runs/${id}/annotations`])).find(a => a.title); if (said) return `${nameOf(c)} (${said.message})`; } catch { /* the name alone */ }
	return nameOf(c);
}
/** Why an update's PR will not merge; "" while it still can. */
function stopped(pr, run) {
	if (pr.state === "CLOSED") return "its PR was closed";
	const red = (pr.statusCheckRollup ?? []).filter(c => RED.includes(c.conclusion ?? c.state));
	return red.some(c => nameOf(c) === "test (locked)") ? `red on its PR: ${red.filter(c => nameOf(c) !== "test (locked)").map(c => redCheck(c, run)).join(", ")}` : "";
}
/** Wait until GitHub merged the PR; red or too late: close it. -> "" when merged, else why not. */
async function mergedOrClosed(url, { run, wait, everyMs, limitMs }) {
	const read = () => { try { return JSON.parse(run("gh", ["pr", "view", url, "--json", "state,statusCheckRollup"])); } catch { return {}; } }; // {}: GitHub cannot be asked now
	let why = "";
	for (let left = limitMs; left > 0 && !why; left -= everyMs) {
		await wait(everyMs);
		const pr = read(); if (pr.state === "MERGED") return "";
		why = stopped(pr, run);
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
const realDeps = async head => {
	const { kvSet } = await import("../plugins/core/phidb.ts");
	const { readConfig } = await import("../plugins/core/config.ts");
	return {
		head, piUpdate, kvSet,
		// scripts/perf.mjs appends to ~/.phi/perf.jsonl; a metric 20% over its 7-day median is a red line (scripts/perf-rule.mjs).
		perf: () => (spawnSync("nice", ["-n", "10", process.execPath, "scripts/perf.mjs", "--append"], { cwd: dir, encoding: "utf8", timeout: 900_000 }).stdout ?? "").split("\n").filter(l => /^(red: )?perf:/.test(l)),
		cleanWorktrees: () => cleanWorktrees(repoList(root, readConfig().release.packages)),
		log: m => console.log(`[nightly ${new Date().toISOString()}] ${m}`),
	};
};

// brook 12-05: launchd starts it through the ~/.phi/live symlink, so compare real paths (a plain === silently ran nothing).
export const isMain = (argv1, url) => { try { return realpathSync(argv1) === realpathSync(fileURLToPath(url)); } catch { return false; } };
if (isMain(process.argv[1], import.meta.url)) {
	// It opens PRs and installs Pi: only launchd starts it (it sets XPC_SERVICE_NAME to the job's label).
	if (process.env.XPC_SERVICE_NAME !== NIGHTLY_JOB) { console.error(`only launchd starts this (${NIGHTLY_JOB})`); process.exit(2); }
	const plan = nightlyPlan(); if (!plan) process.exit(1); dir = plan.dir;
	console.log(`[nightly ${new Date().toISOString()}] ${plan.header}`);
	try { await runNightly(await realDeps(plan.sha)); } finally { plan.cleanup(); }
}
