#!/usr/bin/env node
// brook 2026-12-21 (dev-loop): sessions polled `gh pr view` and release.log with `sleep 60-570` in bash, blocking their turn,
// and each wait was a one-off script (after-pr.sh, release-1220.sh). One way instead: start this as a background job (the
// job tool); it exits when the condition holds, and the job's end wakes the session. It never sleeps in the agent's turn.
//   node scripts/wait.mjs pr <n|url> [<n|url> ...] [--repo owner/name] [--then "<cmd>"]
//        exits 0 when every PR merged, 1 at once when one closes unmerged or its required check fails, and 1 with "green, not
//        merged: merge it" when only a merge by hand is missing (all checks done, auto-merge off)
//   node scripts/wait.mjs live [<pr> ...] [--repo owner/name]
//        With PRs: wait for proof their merge commits are in the stable live release. Without: track the newest pair, both mains.
//        Runs from a release too: it needs no phi checkout.
//   --then "<cmd>"   run a shell command after success (e.g. `wt rm <name>`); its exit code is the script's
//   --every <s>      seconds between checks (default 30); --max <min> gives up after (default 180), exit 2
// One line per change of state, so a job's output stays short.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { kvGet, kvSet } from "../plugins/core/phidb.ts";
import { releaseStatus } from "./release-status.ts";
import { NO_RELEASE, releaseId } from './release.mjs';

/** As in test-run.mjs, which needs a checkout; this script runs from a release too. */
const RED_TWICE = "Quarantined test red twice";
const phiHome = process.env.PHI_HOME ?? join(homedir(), ".phi");
const sh = (cmd, args, opt = {}) => execFileSync(cmd, args, { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe"], ...opt }).trim();

/** Which session opened a PR (`wait.mjs owner <url>`, called by `pr`): pi-x's health tells it when the PR stays red. */
export function recordOwner(url, session = process.env.PI_SESSION_ID) {
	const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)$/.exec(url);
	if (!match || !session) return;
	const id = `pr-owner:${match[1].toLowerCase()}#${match[2]}`;
	if (!kvGet(id)) kvSet(id, session);
}
const failedChecks = pr => (pr.statusCheckRollup ?? []).filter(c => ["FAILURE", "TIMED_OUT", "CANCELLED", "ERROR"].includes(c.conclusion ?? c.state));
const checksDone = pr => (pr.statusCheckRollup ?? []).every(c => ["SUCCESS", "SKIPPED", "NEUTRAL"].includes(c.conclusion ?? c.state));
/** GitHub would merge it now (CLEAN: the required checks passed), nothing runs any more, and nobody told it to. */
const isGreen = pr => pr.state === "OPEN" && pr.mergeStateStatus === "CLEAN" && !pr.autoMergeRequest && checksDone(pr);
/** A PR's state from gh: {state: MERGED|CLOSED|OPEN, failed: names of failed required checks, green: waits only for a merge by hand}. */
export function prState(pr, repo, run = sh) {
	const j = JSON.parse(run("gh", ["pr", "view", String(pr), ...(repo ? ["-R", repo] : []), "--json", "state,statusCheckRollup,url,mergeCommit,mergeStateStatus,autoMergeRequest"]));
	const failed = failedChecks(j).map(c => c.name ?? c.context);
	return { state: j.state, failed, url: j.url, ...(isGreen(j) ? { green: true } : {}), ...(j.mergeCommit?.oid ? { merge: j.mergeCommit.oid } : {}) };
}

/** The PR's warnings: quarantined tests that were red twice (test-run.mjs RED_TWICE). They do not block, so whoever merges reads them here. */
export function prWarnings(pr, repo, run = sh) {
	const { url, headRefOid } = JSON.parse(run("gh", ["pr", "view", String(pr), ...(repo ? ["-R", repo] : []), "--json", "url,headRefOid"])), at = `repos/${slug(url)}`;
	const ids = run("gh", ["api", "--paginate", `${at}/commits/${headRefOid}/check-runs`, "--jq", ".check_runs[] | select(.output.annotations_count > 0) | .id"]).split("\n").filter(Boolean);
	return [...new Set(ids.flatMap(id => JSON.parse(run("gh", ["api", `${at}/check-runs/${id}/annotations`]))).filter(a => a.title === RED_TWICE).map(a => a.message))];
}

/** -> "wait" | "ok" | "green, not merged: ..." | "fail: <why>" for a set of PR states. A failed check fails only when nothing reruns it (auto-merge off). */
export function prVerdict(states) {
	const closed = states.find(s => s.state === "CLOSED");
	if (closed) return `fail: ${closed.url} closed unmerged`;
	const red = states.find(s => s.state === "OPEN" && s.failed.length);
	if (red) return `fail: ${red.url} check failed: ${red.failed.join(", ")}`;
	const green = states.filter(s => s.green);
	if (states.some(s => s.state !== "MERGED" && !s.green)) return "wait";
	return green.length ? `green, not merged: merge it: ${green.map(s => s.url).join(" ")}` : "ok";
}

/** The release id main's heads make (the same as release.mjs): <phi sha 12>+<pkg>-<sha 8>... */
export const wantedId = (phiSha, pkgs) => releaseId(phiSha.slice(0, 12), pkgs);

/** The release id to wait for, read without a phi checkout (a release is an archive, not a git repo): phi's url comes from
 * the package.json beside this script, each package's head from its remote. */
export function liveWant({ manifest, list, head }) {
	const pkgs = list.map(p => ({ name: p.name, sha: head(p.repo) }));
	return wantedId(head(manifest.repository.url.replace(/^git\+/, "")), pkgs);
}

export function liveVerdict(want, status) {
	if (status.live === want) return stable(status);
	if (want === status.candidate && status.reason === NO_RELEASE) return stable(status);
	if (want === status.held) return `fail: ${want} rolled back`;
	if (want === status.failed) return `fail: NOT released: ${want}`;
	return "wait";
}

// Compare immutable commits, not branches. GitHub resolves abbreviated RELEASE files and
// rejects ambiguity. A missing object, unconfigured repo or failed lookup is never proof.
const slug = url => /github\.com[/:]([^/]+\/[^/]+)/i.exec(url)?.[1]?.replace(/\.git$/i, "").toLowerCase();
const compared = new Map();
function compareCommits(repo, merge, sha) {
	const path = `repos/${repo}/compare/${merge}...${sha}`;
	if (!compared.has(path)) compared.set(path, sh("gh", ["api", path, "--jq", ".status"]));
	return compared.get(path);
}
function component(pr, manifest, list) {
	const repo = slug(pr.url);
	if (!repo) return;
	if (repo === slug(manifest.repository.url)) return { repo, name: "" };
	const pkg = list.find(p => slug(p.repo) === repo);
	if (pkg) return { repo, name: pkg.name };
}
function part(id, name) {
	const [base, ...pkgs] = id.split("+");
	return name ? pkgs.find(p => p.startsWith(name + "-"))?.slice(name.length + 1) : base;
}
function checkMerge(pr, ref, status, read, compare) {
	if (!ref || !/^[a-f0-9]{40}$/.test(pr.merge ?? "")) return `fail: unknown release component or merge for ${pr.url}`;
	const sha = read(ref.name), prefix = part(status.live, ref.name);
	if (!prefix || !/^[a-f0-9]{12,40}$/.test(sha) || !sha.startsWith(prefix)) return "unknown";
	const relation = compare(ref.repo, pr.merge, sha);
	if (relation === "ahead" || relation === "identical") return "included";
	if (relation === "diverged") return `fail: ${pr.url} superseded (diverged from live)`;
	if (relation !== "behind") return "unknown";
	return missingMerge(pr, ref.name, status);
}
function missingMerge(pr, name, { candidate, held, failed }) {
	for (const [id, why] of [[held, "rolled back"], [failed, "NOT released"]]) {
		const sha = part(id ?? "", name);
		if (sha && pr.merge.startsWith(sha) && (!candidate || candidate === id)) return `fail: ${id} ${why}`;
	}
	return "awaiting inclusion";
}
/** `locked`: only published versions go live (config release.follow = live), so a merge alone is never awaited. */
export function checkLive({ prs, status, manifest, list, read, compare = compareCommits, say = () => {}, locked = false }) {
	const { live, candidate, reason, stability } = status;
	const pending = candidate ? `; candidate ${candidate}: ${reason}` : "";
	const results = live ? prs.map(pr => checkMerge(pr, component(pr, manifest, list), status, read, compare)) : ["unknown"];
	const summary = results.map((r, i) => `#${basename(prs[i].url)} ${r}`).join(", ");
	say(`live ${live || "unknown"} (${stability})${pending}; ${summary}`);
	if (locked && results.some(r => r === "awaiting inclusion" || r.includes("superseded"))) return "fail: merged, but it goes live only with the next published version (scripts/publish.mjs)";
	const failure = results.find(r => r.startsWith("fail:"));
	if (failure) return failure;
	return results.every(r => r === "included") ? stable(status) : "wait";
}
function stable({ live, stability }) {
	if (stability === "failed") return `fail: ${live} failed its stability watch`;
	return stability === "stable" ? "ok" : "wait";
}

const releaseConfig = () => { try { return JSON.parse(readFileSync(join(phiHome, "config.json"), "utf8")).release ?? {}; } catch { return {}; } };
const releasePackages = () => releaseConfig().packages ?? [];
const followed = url => sh("git", ["ls-remote", url, `refs/heads/${releaseConfig().follow ?? "main"}`]).split(/\s/)[0];
const manifest = () => JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"));

function sayWarnings(prs, repo, say) {
	for (const p of prs) try { for (const w of prWarnings(p, repo)) say(`WARNING #${basename(p)} ${w}`); }
	catch (e) { say(`warnings of ${p} not read (${String(e.message).split("\n")[0]})`); }
}

async function main(argv) {
	const [what, ...rest] = argv, opt = {}, prs = [];
	for (let i = 0; i < rest.length; i++) {
		if (["--repo", "--then", "--every", "--max"].includes(rest[i])) opt[rest[i].slice(2)] = rest[++i];
		else if (rest[i].startsWith("-")) return usage(`unknown flag ${rest[i]}`);
		else prs.push(rest[i]);
	}
	if (!["pr", "live"].includes(what) || (what === "pr" && !prs.length)) return usage();
	const every = Number(opt.every ?? 30) * 1000, until = Date.now() + Number(opt.max ?? 180) * 60_000;
	let said = "";
	const say = m => { if (m !== said) console.log(`[wait] ${new Date().toTimeString().slice(0, 8)} ${m}`); said = m; };
	const loop = async check => {
		for (;;) {
			let v; try { v = await check(); } catch (e) { v = "wait"; say(`not known yet (${String(e.message).split("\n")[0]})`); }
			if (v !== "wait") return v;
			if (Date.now() > until) return "timeout";
			await new Promise(r => setTimeout(r, every));
		}
	};
	let merged = [];
	if (prs.length) {
		const v = await loop(() => {
			merged = prs.map(p => prState(p, opt.repo));
			say(merged.map(x => `${basename(x.url)} ${x.state}${x.failed.length ? " red" : x.green ? " green" : ""}`).join(", "));
			return prVerdict(merged);
		});
		sayWarnings(prs, opt.repo, say);
		if (v !== "ok") return done(v);
		say(`merged: ${prs.join(" ")}`);
	}
	if (what === "live") {
		const v = await loop(() => {
			const status = releaseStatus(phiHome), { live, stability, candidate, reason } = status;
			const list = releasePackages();
			let verdict;
			if (merged.length) {
				const read = name => readFileSync(join(phiHome, "live", name, "RELEASE"), "utf8").trim();
				verdict = checkLive({ prs: merged, status, manifest: manifest(), list, read, say, locked: releaseConfig().follow === "live" });
			} else {
				const want = liveWant({ manifest: manifest(), list, head: followed });
				say(`want ${want}, live ${live} (${stability})${candidate ? `; candidate ${candidate}: ${reason}` : ""}`);
				verdict = liveVerdict(want, status);
			}
			// A flip or rollback during a remote compare invalidates the observation.
			if (verdict === "ok") {
				const current = releaseStatus(phiHome);
				if (current.live !== live || current.stability !== "stable") return "wait";
			}
			return verdict;
		});
		if (v !== "ok") return done(v);
		say("live");
	}
	if (opt.then) { const r = spawnSync("sh", ["-c", opt.then], { stdio: "inherit" }); return r.status ?? 1; }
	return 0;
}
function done(v) { console.log(`[wait] ${v}`); return v === "timeout" ? 2 : 1; }
function usage(m) { if (m) console.error(m); console.error("usage: wait.mjs pr <n|url>... [--repo o/r] [--then cmd] | wait.mjs live [<pr>...] [--repo o/r]"); return 2; }

if (import.meta.main) {
	if (process.argv[2] === 'owner') recordOwner(process.argv[3]);
	else process.exit(await main(process.argv.slice(2)));
}
