#!/usr/bin/env node
// The nightly full run (brook 11-20, option A): launchd (scripts/dev.brook.phi-nightly.plist, 04:00) runs
// `nice -n 10 npm run ratchet` (launchd's XPC_SERVICE_NAME lets it run; nothing else may). Its result ("N tests broke since
// yesterday; likely commits <shas>", the pi bump, flaky and quarantined files) goes to kv `nightly`; the health runner puts it on 4u.
// It runs main as pinned first (brook 12-06), then auto-updates pi (the latest-pi run, not a PR check), green or red night
// (brook 12-14), runs again and keeps the new pi (commit + global install) unless a test green on main fails; that reverts.
// brook 2026-11-22: flaky files (failed in the run, passed alone; .ratchet/last.json `flaky`) are named in the log.
// brook 12-05: the night never runs in the dev checkout (its local main went stale and agents work there): nightlyPlan
// fetches origin, adds a detached worktree at origin/main, `npm ci` there; ratchet, pi bump and quarantine run there; the
// .ratchet results are copied back to the checkout's .ratchet (doctor reads them) and the worktree is removed.
// Last night's head and failures live in phi.db kv `nightly`. Log: ~/.phi/logs/nightly.log (launchd stdout/stderr).
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, realpathSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bisect, failureList, failureText, prOf } from "./culprit.mjs";
import { cleanWorktrees, repoList } from "./worktree-cleanup.mjs";
import { linkPackageBase, metadataBasePin } from "./release.mjs";
import { parseJunit, suiteEnv, suitePreload } from "./ratchet.mjs";
import { FULL_RUN_REFUSED, TEST_FLAGS, TIMINGS, budgetVerdict, fullRunAllowed, logTiming } from "./test-run.mjs";
import { addQuarantine, closeQuarantinePrs, nightTally } from "./quarantine.mjs";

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

/** One night. deps make it testable; the real ones are below. -> the exit code of main's run.
 *  brook 12-05 (B v2): the night writes no 4u items. Its result goes to phi.db kv `nightly` ({head, fails, ok, at, text,
 *  flaky, quarantined, bump}); the health runner (plugins/health/runner.ts, checks nightly and pi-bump) reads it.
 *  brook 12-06 (baseline first): the suite runs on origin/main as pinned first; red main = "main broke: <tests>".
 *  brook 12-14: then pi is bumped and the suite runs again in the same worktree (at most two full runs), on a red night
 *  too; the bump fails only on tests that passed on main and fail on the new pi (tests red before never count against pi). brook 12-06 (loop): real failures (red when rerun alone) get a culprit (scripts/culprit.mjs) and the record
 *  a failure list; the text is the health item's, self-contained for the session brook hands it to. No auto-revert. */
export async function runNightly(d) {
	const last = d.kvGet("nightly"), baseCode = await d.ratchet(), head = d.head();
	// brook 12-14: a refused or crashed ratchet (red, zero tests) is "did not run": no kv write, no quarantine PR (bogus #18).
	if (baseCode !== 0 && !d.results().length) { d.log(`did not run: ratchet exit ${baseCode} with zero tests; nothing recorded`); return baseCode; }
	// brook 12-10 (repo split): each released package's own tests against tonight's base.
	const pkgs = baseCode === 0 ? await d.packages?.() ?? [] : [], pkgRed = pkgs.filter(p => p.code !== 0);
	const code = baseCode || (pkgRed.length ? 1 : 0);
	// brook 12-10: a package green on tonight's base but pinned to an older one gets an auto-merge PR moving its pin here.
	if (baseCode === 0) for (const p of pkgs) if (p.code === 0 && p.pin && p.pin !== head) { try { d.log(`package ${p.name}: pin ${p.pin.slice(0, 7)} -> ${head.slice(0, 7)}: ${await d.bumpPin?.(p)}`); } catch (e) { d.log(`package ${p.name}: pin bump failed: ${String(e.message ?? e).split("\n")[0]}`); } }
	const tonight = d.results(), fresh = newFailures(tonight, last?.fails);
	const fails = tonight.filter(t => t.status === "fail").map(key);
	let text = "", bump = null, failures, culprit;
	const lastGreen = code === 0 ? head : last?.lastGreen;
	if (pkgRed.length) {
		text = pkgRed.map(p => `package ${p.name}${p.sha ? ` (${p.sha})` : ""} broke on base ${head}; rerun: cd <its checkout> && node scripts/test.mjs --tier nightly --browser`).join("; ");
		d.log(`red: ${text}`);
	} else if (code !== 0 && (failures = failureList(tonight, d.flaky?.() ?? [])).length) {
		// brook 12-06: real failures (red when rerun alone) -> bisect only their files since the last green night.
		const files = [...new Set(failures.map(f => f.file))];
		culprit = lastGreen && d.culprit ? await d.culprit(files, lastGreen, head) : { unknown: "no green night recorded" };
		failures = failures.map(f => ({ ...f, ...(culprit.sha ? { culprit: culprit.sha } : {}) }));
		text = failureText(failures, culprit);
		d.log(`red: ${text}`);
	} else if (code !== 0) {
		const names = fails.map(k => k.replace("\0", " > "));
		const shown = names.length ? `${names.slice(0, 10).join(", ")}${names.length > 10 ? ` (+${names.length - 10} more)` : ""}` : (d.problems().join("; ") || "see ~/.phi/logs/nightly.log");
		text = `main broke: ${shown}; likely commits ${d.commits(last?.head, head).join(" ") || "none (no new commits)"}`;
		d.log(`red: ${text}${fresh.length ? ` (${fresh.length} new since yesterday)` : ""}`);
	} else d.log(`green at ${head.slice(0, 7)}`);
	bump = d.bump ? await d.bump() : null; // {from, to} when a newer pi was installed
	if (bump) {
		const bumpCode = await d.ratchet(), green = new Set(tonight.filter(t => t.status === "pass").map(key));
		const broke = d.results().filter(t => t.status === "fail" && green.has(key(t))).map(key);
		if (!broke.length) { await d.keepBump(bump); bump = { ...bump, kept: true }; d.log(`pi ${bump.from} -> ${bump.to}: no test broke (exit ${bumpCode}), kept`); }
		else {
			let revertError;
			try { await d.revertBump(bump); } catch (e) { revertError = String(e.message ?? e).split("\n").slice(0, 2).join(" "); d.log(`could not revert pi ${bump.to}: ${revertError}`); }
			d.log(`pi ${bump.to} broke ${broke.length} test(s) green on main: ${broke.slice(0, 10).map(k => k.replace("\0", " > ")).join(", ")}; staying on ${bump.from}`);
			bump = { ...bump, kept: false, broke: broke.slice(0, 20), ...(revertError ? { revertError } : {}) };
		}
	}
	const flaky = d.flaky?.() ?? [];
	if (flaky.length) d.log(`flaky: ${flaky.join(", ")}`);
	// brook 12-14 (testing.md rule 8): a file flaky tonight is quarantined at once; 3 green nights in a row release one.
	const { added: quarantined = [], released = [] } = d.quarantine?.(flaky, fails.map(k => k.split("\0")[0])) ?? {};
	if (quarantined.length) d.log(`${quarantined.length} test file(s) quarantined (flaky tonight; non-blocking in the gate now): ${quarantined.join(", ")}`);
	if (released.length) d.log(`${released.length} test file(s) out of quarantine (green nights): ${released.join(", ")}`);
	// brook 11-27 (test audit step 8): mutation score of the pure modules (scripts/stryker.config.json), logged, no gate.
	const mutation = d.mutation?.();
	if (mutation != null) d.log(`mutation score ${mutation}% (stryker, pure modules; no gate)`);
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
	d.kvSet("nightly", { head, fails, ok: code === 0, at: new Date().toISOString(), ...(lastGreen ? { lastGreen } : {}), ...(text ? { text } : {}), ...(failures?.length ? { failures, culprit } : {}), ...(flaky.length ? { flaky } : {}), ...(quarantined.length ? { quarantined } : {}), ...(bump ? { bump } : {}), ...(perfRed.length ? { perf: perfRed } : {}) });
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

// Both pin producers compete for one ref derived from the *installed* pin. A normal
// push cannot replace another candidate. Never copy files onto a newer package snapshot.
function pinClaim(run) {
	const base = run("git", ["rev-parse", "HEAD"]);
	if (run("git", ["rev-parse", "origin/main"]) !== base) throw Error("Package main moved; retry with fresh inputs");
	const text = run("git", ["show", "HEAD:package.json"]);
	const old = pinned(text);
	if (!/^[a-f0-9]{40}$/.test(old.sha ?? "")) throw Error("Cannot verify previous package pin");
	const branch = "nightly/base-from-" + old.sha.slice(0, 12);
	const rows = JSON.parse(run("gh", ["pr", "list", "--state", "open", "--limit", "100", "--json", "headRefName,url"]));
	const open = rows.find(p => p.headRefName.startsWith("nightly/base-"));
	if (open) throw Error(`Pin update already open: ${open.url}`);
	const ref = "refs/heads/" + branch;
	const head = run("git", ["ls-remote", "origin", ref]).split(/\s/)[0];
	if (!head) return { branch };
	return recoverPin({ run, branch, ref, base, old, head });
}

// A producer can die after pushing and before opening its PR. Only adopt an exact
// metadata-only edit from this package snapshot, with no prior PR or unrelated changes.
function recoverPin({ run, branch, ref, base, old, head }) {
	const refuse = () => { throw Error(`Cannot adopt unverified pin branch ${branch}`); };
	if (!/^[a-f0-9]{40}$/.test(head) || old.files.length !== 1) refuse();
	const history = JSON.parse(run("gh", ["pr", "list", "--state", "all", "--head", branch, "--json", "url"]));
	if (history.length) refuse();
	run("git", ["fetch", "-q", "origin", ref]);
	if (run("git", ["rev-parse", head + "^"]) !== base || run("git", ["diff", "--name-only", base, head]) !== "package.json") refuse();
	const text = run("git", ["show", head + ":package.json"]), next = pinned(text).sha;
	if (!next || old.to(next).trim() !== text || next === old.sha) refuse();
	// Reject a downgrade or an unrelated commit, even on a branch with the expected name.
	const slug = /^git\+https:\/\/github\.com\/(.+)\.git#/.exec(JSON.parse(text).phi?.base)?.[1];
	if (!slug) refuse();
	const compare = (base, tip) => run("gh", ["api", `repos/${slug}/compare/${base}...${tip}`, "--jq", ".status"]);
	if (compare(old.sha, next) !== "ahead" || !["ahead", "identical"].includes(compare(next, "main"))) refuse();
	return { branch, head, title: `deps: base ${next.slice(0, 12)} (recovered pin update)` };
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
	if (branch.startsWith("nightly/base-")) {
		const claim = pinClaim(run);
		branch = claim.branch;
		if (claim.head) return openUpdate({ ...claim, run, wait });
	}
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

/** Read a package's base pin and describe the files a bump needs to update. */
export function pinned(text) {
	const j = JSON.parse(text), base = j.phi?.base, sha = metadataBasePin(base);
	const json = value => JSON.stringify(value, null, 2) + "\n";
	const move = (value, next) => value.replace(/#.*$/, `#${next}`);
	if (sha) return { sha, files: ["package.json"], to: next => json({ ...j, phi: { ...j.phi, base: move(base, next) } }) };
	const section = ["devDependencies", "dependencies"].find(k => Object.values(j[k] ?? {}).some(v => /\/phi\.git#/.test(v)));
	const deps = j[section] ?? {}, dep = Object.keys(deps).find(k => /\/phi\.git#/.test(deps[k]));
	return { dep, sha: dep ? deps[dep].split("#")[1] : undefined, files: ["package.json", "package-lock.json"], to: next => json({ ...j, [section]: { ...deps, [dep]: move(deps[dep], next) } }) };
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
const piBump = async () => {
	const from = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).devDependencies[PI_PKGS[1]];
	let to; try { to = sh("npm", ["view", PI_PKGS[1], "version"]); } catch { return null; }
	if (!to || to === from) return null;
	sh("npm", ["install", "--save-dev", "--save-exact", ...PI_PKGS.map(p => `${p}@${to}`)]);
	return { from, to };
};
const prFailed = e => console.error(`[nightly] no PR: ${String(e?.message ?? e).split("\n")[0]}`);
const keepBump = async ({ to }) => {
	try { autoMergePr({ branch: `nightly/pi-${to}`, title: `deps: pi ${to} (nightly auto-update, full run green)`, files: ["package.json", "package-lock.json"] }); } catch (e) { prFailed(e); }
	try { sh("npm", ["install", "-g", `${PI_PKGS[1]}@${to}`]); } catch {}
};
// brook 12-01: a git error here (once: core.bare = true on the checkout) crashed the night; it is reported instead.
const revertBump = async () => { git("checkout", "--", "package.json", "package-lock.json"); sh("npm", ["install"]); };
const timings = () => { try { return readFileSync(TIMINGS, "utf8").split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch {} }).filter(Boolean); } catch { return []; } };
const realDeps = async () => {
	const { kvGet, kvSet } = await import("../plugins/core/phidb.ts");
	const { readConfig } = await import("../plugins/core/config.ts");
	const packages = readConfig().release.packages;
	return {
		bump: piBump, keepBump, revertBump,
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
		mutation: () => {
			try { execFileSync("nice", ["-n", "15", join(dir, "node_modules/.bin/stryker"), "run", "scripts/stryker.config.json"], { cwd: dir, stdio: "inherit", timeout: 3_600_000 }); } catch { return null; }
			try { const r = JSON.parse(readFileSync(join(dir, ".ratchet/mutation.json"), "utf8")); let k = 0, n = 0;
				for (const f of Object.values(r.files)) for (const m of f.mutants) { if (["Killed", "Timeout"].includes(m.status)) k++; if (!["CompileError", "RuntimeError", "Ignored"].includes(m.status)) n++; }
				return n ? Math.round(1000 * k / n) / 10 : null; } catch { return null; }
		},
		fileSize: () => {
			try {
				execFileSync(process.execPath, ["scripts/file-size.mjs", "--write"], { cwd: dir, stdio: "inherit" });
				if (git("status", "--porcelain", "tests/file-size-baseline.json")) autoMergePr({ branch: `nightly/file-size-${new Date().toISOString().slice(0, 10)}`, title: "tests: lower tests/file-size-baseline.json (files shrank)", files: ["tests/file-size-baseline.json"] });
			} catch (e) { prFailed(e); }
		},
		// brook 12-06: bisect the real failures' files over lastGreen..head in this worktree, then back to head.
		culprit: async (files, from, to) => {
			let commits; try { commits = git("rev-list", "--reverse", "--first-parent", `${from}..${to}`).split("\n").filter(Boolean); } catch { return { unknown: "last green commit not found" }; }
			try {
				const r = await bisect({ commits, failsAt: sha => { git("checkout", "-q", "--detach", sha); return spawnSync(process.execPath, [...suitePreload(dir), ...TEST_FLAGS, "--test", ...files], { cwd: dir, env: suiteEnv(process.env, ""), stdio: "ignore", timeout: 300_000 }).status !== 0; } });
				return r.sha ? { sha: r.sha, ...prOf(git("log", "-1", "--format=%s", r.sha)) } : r;
			} catch (e) { return { unknown: String(e.message ?? e).split("\n")[0] }; } finally { try { git("checkout", "-q", "--detach", to); } catch {} }
		},
		// Each package runs its own suite, with base links only if it requests them.
		packages: async () => {
			return packages.map(({ name, repo: url }) => {
				const pd = join(dir, ".packages", name);
				try {
					execFileSync("git", ["clone", "-q", "--depth", "1", url, pd], { stdio: "inherit", timeout: 300_000 });
					const sha = execFileSync("git", ["-C", pd, "rev-parse", "--short=12", "HEAD"], { encoding: "utf8" }).trim();
					execFileSync("npm", ["ci", "--prefer-offline", "--no-audit", "--no-fund", "--ignore-scripts"], { cwd: pd, stdio: "inherit", timeout: 900_000 });
					linkPackageBase(pd, dir);
					const r = spawnSync("nice", ["-n", "10", process.execPath, "scripts/test.mjs", "--tier", "nightly", "--browser"], { cwd: pd, stdio: "inherit", timeout: 3_600_000 });
					console.log(`[nightly] package ${name} ${sha}: exit ${r.status}`);
					return { name, sha, code: r.status ?? 1, dir: pd, pin: pinned(readFileSync(join(pd, "package.json"), "utf8")).sha };
				} catch (e) { console.log(`[nightly] package ${name}: ${String(e.message ?? e).split("\n")[0]}`); return { name, code: 1 }; }
			});
		},
		// brook 12-10: the package's pin moves to tonight's base (its tests just passed on it) through an auto-merge PR in its repo.
		bumpPin: async ({ name, dir: pd }) => {
			const to = git("rev-parse", "HEAD"), pj = join(pd, "package.json"), { to: next, files } = pinned(readFileSync(pj, "utf8"));
			writeFileSync(pj, next(to));
			if (files.includes("package-lock.json")) execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: pd, stdio: "inherit", timeout: 600_000 });
			return autoMergePr({ branch: `nightly/base-${to.slice(0, 12)}`, title: `deps: base ${to.slice(0, 12)} (nightly pin bump, ${name} tests green on it)`, files,
				run: (cmd, a) => execFileSync(cmd, a, { cwd: pd, encoding: "utf8" }).trim(), copy: (f, wt) => copyFileSync(join(pd, f), join(wt, f)) });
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
