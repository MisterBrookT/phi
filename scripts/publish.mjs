#!/usr/bin/env node
// Publish a version when the Mac follows the branch `live` (config release.follow; docs/releases.md):
//   node scripts/publish.mjs 0.0.2 [commit]          a commit of main (default: its newest) goes live as v0.0.2
//   node scripts/publish.mjs 0.0.2 <commit> --fix    an urgent fix: a commit made on top of `live`, without the rest of main
//   --dry-run                                        every check, nothing pushed
// Before the push it runs the pair check, stops when that is bad or broken, and waits while it is busy (scripts/pair-check.mjs; --fix: after the push, only said).
// 2026-12-30 (brook: a locked version): merging no longer changes what runs. This moves `live` and makes the
// tag in one push, then the GitHub release; ~/.phi's follower does the usual build, checks, flip and watch.
// main takes only squash merges, so after a fix `live` is no ancestor of main and could not move on without force. Then the
// published commit has the files of the checked main commit and both as parents. Those files replace the ones on `live`, so
// first every fix on `live` must be on main: the same change, or a commit that says "(cherry picked from commit <sha>)".
import { execFileSync } from "node:child_process";

const LIVE = "refs/remotes/origin/live", MAIN = "refs/remotes/origin/main", REQUIRED = "test (locked)";
class Refused extends Error {}
const refuse = why => { throw new Refused(why); };
const line = e => String(e?.stderr || e?.message || e).trim().split("\n")[0];

/** Every session has the same GitHub account, so this list is what keeps a session from publishing by mistake. A person's own terminal has no session. */
export function mayPublish(name, publishers) {
	if (name === undefined || publishers.includes(name)) return "";
	return `session "${name || "unknown"}" may not publish; config release.publishers names ${publishers.length ? publishers.join(", ") : "nobody"}`;
}

/** The fixes on `live` since main's files were last put there, that main does not have. */
export function missingFixes(git, main = MAIN, live = LIVE) {
	const joined = git("rev-list", "--merges", "--first-parent", "-1", live), base = joined || git("merge-base", main, live);
	const fixes = git("rev-list", "--no-merges", `${base}..${live}`).split("\n").filter(Boolean);
	if (!fixes.length) return [];
	const start = git("merge-base", main, live), ids = range => git.patchIds(range);
	const onMain = new Set(ids(`${start}..${main}`).map(([id]) => id)), said = git("log", "--format=%B", `${start}..${main}`);
	const idOf = new Map(ids(`${base}..${live}`).map(([id, sha]) => [sha, id]));
	return fixes.filter(sha => !onMain.has(idOf.get(sha)) && !said.includes(`cherry picked from commit ${sha}`));
}

const isIn = (git, a, b) => { try { git("merge-base", "--is-ancestor", a, b); return true; } catch { return false; } };
const exists = (git, ref) => { try { return git("rev-parse", "-q", "--verify", `${ref}^{commit}`); } catch { return ""; } };

/** Which commit `live` gets for `sha`. Throws Refused. */
export function commitFor(git, { sha, fix, version, author = () => [], main = MAIN, live = LIVE }) {
	const now = exists(git, live);
	if (JSON.parse(git("show", `${sha}:package.json`)).version !== version) refuse(`package.json at ${sha.slice(0, 12)} does not say ${version}; merge that first`);
	if (now && isIn(git, sha, now)) refuse(`${sha.slice(0, 12)} is already in live`);
	if (fix) return now && isIn(git, now, sha) ? sha : refuse("a fix must be made on top of the branch live");
	if (!isIn(git, sha, main)) refuse(`${sha.slice(0, 12)} is not on main; an urgent fix needs --fix`);
	if (!now || isIn(git, now, sha)) return sha;
	const missing = missingFixes(git, sha, live);
	if (missing.length) refuse(`main lacks ${missing.length === 1 ? "a fix that is" : "fixes that are"} in live, so publishing would undo it: ${missing.map(s => s.slice(0, 12)).join(", ")}. Merge it into main first, with "(cherry picked from commit <full sha>)" in the text when it had to be changed`);
	return git(...author(), "commit-tree", `${sha}^{tree}`, "-p", now, "-p", sha, "-m", `v${version}: main at ${sha.slice(0, 12)}`);
}

/** GitHub's no-reply address: the repo is public, and this commit is the only one made on the Mac. */
const authorOf = gh => () => { const { id, login } = gh("api", "user"); return ["-c", `user.name=${login}`, "-c", `user.email=${id}+${login}@users.noreply.github.com`]; };

/** The required check of the commit's own PR head passed. `gh` answers parsed JSON. */
export function checkCi(gh, repo, sha) {
	const heads = new Set([sha, ...gh("api", `repos/${repo}/commits/${sha}/pulls`).filter(p => p.merge_commit_sha === sha || p.head.sha === sha).map(p => p.head.sha)]);
	for (const head of heads) {
		const runs = gh("api", `repos/${repo}/commits/${head}/check-runs?check_name=${encodeURIComponent(REQUIRED)}`).check_runs;
		if (runs.some(r => r.conclusion === "success")) return;
	}
	refuse(`the check "${REQUIRED}" has not passed for ${sha.slice(0, 12)}`);
}

export function gitIn(dir) {
	const run = (args, input) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", input, timeout: 120_000, maxBuffer: 256 << 20, stdio: ["pipe", "pipe", "pipe"] }).trim();
	const git = (...args) => run(args);
	git.patchIds = range => run(["patch-id", "--stable"], run(["log", "-p", "--no-merges", "--format=commit %H", range]) + "\n").split("\n").filter(Boolean).map(l => l.split(" "));
	return git;
}

const PAST = "To publish without it: empty release.pairCheck in ~/.phi/config.json, or --fix for an urgent fix";
const AGAIN_MS = 10 * 60_000, TELL_BUSY_MS = 30 * 60_000;
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Ask until it is not busy. `tell` writes the row phi's release alerts read: the owner hears of a broken check, and once of one that stays busy. */
function askPair({ pair, sha, tell, now, wait }) {
	const short = sha.slice(0, 12), start = now();
	for (let told = false; ;) {
		const got = pair(sha);
		if (got.result !== "busy") { tell(got.result === "broken" ? { result: "broken", sha: short, why: got.why } : ""); return got; }
		if (!told && now() - start >= TELL_BUSY_MS) { told = true; tell({ result: "busy", sha: short }); }
		wait(AGAIN_MS);
	}
}
/** The pair check around a push. Before it, bad and broken stop the publish. An urgent fix does not wait: it is checked after. */
function withPair({ pair = () => ({ result: "off" }), fix, sha, say, tell = () => {}, now = Date.now, wait = sleep }, push) {
	if (!fix) {
		const { result, why } = askPair({ pair, sha, tell, now, wait });
		if (result === "bad") refuse(`this version does not work with the live add-on, asked twice (${why}). ${PAST}`);
		if (result === "broken") refuse(`the pair check is broken, not the commit (${why}). ${PAST}`);
	}
	push();
	if (fix) { say("the pair check was skipped for this fix; it runs now"); pair(sha); }
}

export function publish({ git, gh, repo, version, commit, fix = false, dryRun = false, who, publishers, pair, tell, now, wait, say = console.log }) {
	const no = mayPublish(who, publishers);
	if (no) refuse(no);
	if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) refuse("name the version, as 0.0.2");
	if (fix && !commit) refuse("--fix needs the commit");
	git("fetch", "-q", "--prune", "origin", "+refs/heads/*:refs/remotes/origin/*");
	if (git("ls-remote", "origin", `refs/tags/v${version}`)) refuse(`v${version} exists already`);
	const sha = exists(git, commit ?? MAIN) || refuse(`no commit ${commit}`), to = commitFor(git, { sha, fix, version, author: authorOf(gh) });
	checkCi(gh, repo, sha);
	withPair({ pair, fix, sha, say, tell, now, wait }, () => {
		if (dryRun) { say(`all checks passed; v${version} would be ${to.slice(0, 12)} (nothing pushed)`); return; }
		// One push: never a moved branch without its tag. No force: when live moved in between, GitHub refuses both.
		git("push", "-q", "--atomic", "origin", `${to}:refs/heads/live`, `${to}:refs/tags/v${version}`);
		say(`v${version} is ${to.slice(0, 12)}; the Mac takes it within 15 s when config release.follow is live`);
		try { gh("release", "create", `v${version}`, "-R", repo, "--verify-tag", "--latest", "--generate-notes"); }
		catch (e) { say(`the GitHub page of the release was not made (${line(e)}); run: gh release create v${version} --verify-tag --latest --generate-notes`); }
	});
	return to;
}

/** The board name of the session that runs this; "" when phi's server does not know it, undefined outside a session. */
async function sessionName(id = process.env.PI_SESSION_ID) {
	if (!id) return undefined;
	const { readRemoteToken, remoteDefaultPort, remoteHost } = await import("../plugins/core/hub-paths.ts");
	try {
		const r = await fetch(`http://${remoteHost}:${remoteDefaultPort}/api/sessions`, { headers: { authorization: `Bearer ${await readRemoteToken()}` }, signal: AbortSignal.timeout(5000) });
		const rows = await r.json();
		return (Array.isArray(rows) ? rows : rows.sessions).find(s => s.id === id)?.name ?? "";
	} catch { return ""; }
}

if (import.meta.main) {
	const args = process.argv.slice(2), flags = args.filter(a => a.startsWith("-")), [version, commit] = args.filter(a => !a.startsWith("-"));
	const root = new URL("..", import.meta.url).pathname;
	try {
		const unknown = flags.find(f => !["--fix", "--dry-run"].includes(f));
		if (unknown || !version) refuse("usage: node scripts/publish.mjs <version> [commit] [--fix] [--dry-run]");
		const { releaseKnobs } = await import("./release-gate.mjs"), { publishers, pairCheck: command } = await releaseKnobs(), { pairCheck } = await import("./pair-check.mjs"), { kvSet } = await import("../plugins/core/phidb.ts");
		const gh = (...a) => { const out = execFileSync("gh", a, { encoding: "utf8", timeout: 60_000 }); return a[0] === "api" ? JSON.parse(out) : out; };
		publish({ git: gitIn(root), gh, repo: "MisterBrookT/phi", version, commit, fix: flags.includes("--fix"), dryRun: flags.includes("--dry-run"), who: await sessionName(), publishers, pair: sha => pairCheck(sha, { command, repoDir: root }), tell: row => kvSet("release-pair", row) });
	} catch (e) { console.error(`[publish] ${e instanceof Refused ? "refused, nothing changed: " : "failed: "}${line(e)}`); process.exitCode = 1; }
}
