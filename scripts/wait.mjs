#!/usr/bin/env node
// brook 2026-12-21 (dev-loop): sessions polled `gh pr view` and release.log with `sleep 60-570` in bash, blocking their turn,
// and each wait was a one-off script (after-pr.sh, release-1220.sh). One way instead: start this as a background job (the
// job tool); it exits when the condition holds, and the job's end wakes the session. It never sleeps in the agent's turn.
//   node scripts/wait.mjs pr <n|url> [<n|url> ...] [--repo owner/name] [--then "<cmd>"]
//        exits 0 when every PR merged, 1 at once when one closes unmerged or its required check fails
//   node scripts/wait.mjs live [<pr> ...] [--repo owner/name]
//        (with PRs: first they merge) exits 0 when ~/.phi/live holds main's head of every release package
//        (config.json release.packages) on the phi commit they pin (phi main's head when none pins one), 1 at once when
//        release.log says that release was NOT released. Runs from a release too: it needs no phi checkout.
//   --then "<cmd>"   run a shell command after success (e.g. `wt rm <name>`); its exit code is the script's
//   --every <s>      seconds between checks (default 30); --max <min> gives up after (default 180), exit 2
// One line per change of state, so a job's output stays short.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { failedChecks, recordOwner } from './build-alert.mjs';
import { packageBasePin, pinnedBaseSha } from './release.mjs';
export { scanBuilds } from './build-alert.mjs';
const phiHome = process.env.PHI_HOME ?? join(homedir(), ".phi");
const sh = (cmd, args, opt = {}) => execFileSync(cmd, args, { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe"], ...opt }).trim();

/** A PR's state from gh: {state: MERGED|CLOSED|OPEN, failed: names of failed required checks}. */
export function prState(pr, repo, run = sh) {
	const j = JSON.parse(run("gh", ["pr", "view", String(pr), ...(repo ? ["-R", repo] : []), "--json", "state,statusCheckRollup,url"]));
	const failed = failedChecks(j).map(c => c.name ?? c.context);
	return { state: j.state, failed, url: j.url };
}

/** -> "wait" | "ok" | "fail: <why>" for a set of PR states. A failed check fails only when nothing reruns it (auto-merge off). */
export function prVerdict(states) {
	const closed = states.find(s => s.state === "CLOSED");
	if (closed) return `fail: ${closed.url} closed unmerged`;
	const red = states.find(s => s.state === "OPEN" && s.failed.length);
	if (red) return `fail: ${red.url} check failed: ${red.failed.join(", ")}`;
	return states.every(s => s.state === "MERGED") ? "ok" : "wait";
}

/** The release id main's heads make (the same as release.mjs): <phi sha 12>+<pkg>-<sha 8>... The phi sha is the commit the
 * packages pin (pkgs[].basePin), which can be behind phi main; without a pin it is phi main's head. */
export function wantedId(phiSha, pkgs) { return [pinnedBaseSha(phiSha.slice(0, 12), pkgs), ...pkgs.map(p => `${p.name}-${p.sha.slice(0, 8)}`)].join("+"); }

/** The release id to wait for, read without a phi checkout (a release is an archive, not a git repo): phi's url comes from
 * the package.json beside this script, each package's head from its remote, and its pin from the mirror release.mjs keeps
 * (~/.phi/packages/<name>.git). A head the mirror does not hold yet throws: the release has not fetched it, so not known. */
export function liveWant({ manifest, list, head, show }) {
	const pkgs = list.map(p => { const sha = head(p.repo), basePin = packageBasePin(show(p.name, sha), manifest.name); return { name: p.name, sha, ...(basePin ? { basePin } : {}) }; });
	return wantedId(head(manifest.repository.url.replace(/^git\+/, "")), pkgs);
}

/** -> "wait" | "ok" | "fail: <why>": live is `want`, or release.log's last line about `want` says NOT released. */
export function liveVerdict({ want, live, log = "" }) {
	if (live === want) return "ok";
	const last = log.split("\n").filter(l => l.includes(want)).at(-1) ?? "";
	return /NOT released/.test(last) ? `fail: ${last.replace(/^\[release\] /, "")}` : "wait";
}

const mainHead = url => sh("git", ["ls-remote", url, "refs/heads/main"]).split(/\s/)[0];
function releasePackages() {
	try { return JSON.parse(readFileSync(join(phiHome, "config.json"), "utf8")).release?.packages ?? []; } catch { return []; }
}
const manifest = () => JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"));
const mirrorShow = (name, sha) => sh("git", ["-C", join(phiHome, "packages", `${name}.git`), "show", `${sha}:package.json`]);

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
	if (prs.length) {
		const v = await loop(() => { const s = prs.map(p => prState(p, opt.repo)); say(s.map(x => `${basename(x.url)} ${x.state}${x.failed.length ? " red" : ""}`).join(", ")); return prVerdict(s); });
		if (v !== "ok") return done(v);
		say(`merged: ${prs.join(" ")}`);
	}
	if (what === "live") {
		const v = await loop(() => {
			const want = liveWant({ manifest: manifest(), list: releasePackages(), head: mainHead, show: mirrorShow });
			let live = ""; try { live = basename(readlinkSync(join(phiHome, "live"))); } catch {}
			let log = ""; const f = join(phiHome, "logs/release.log"); if (existsSync(f)) log = readFileSync(f, "utf8").slice(-200_000);
			say(`want ${want}, live ${live}`);
			return liveVerdict({ want, live, log });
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
