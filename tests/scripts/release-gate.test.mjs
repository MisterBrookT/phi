// @area relay/pins @speed commit
// brook 2026-12-14 ("sessions vanish on my iPad during dev"): 6 releases in ~3 h, each one reloading every session and
// handing the hub over, two rolled back on a hub timeout at load 30-36 on 10 cores. Rule: the Mac is a stable channel.
// While brook is active (a Pi session written in the last release.activeMin = 30 min) live moves at most once per
// release.everyMin (180); at night (release.night 02:00-08:00) and when brook is away it moves freely; a commit, PR title
// or PR label with the word `urgent` skips the wait; and nothing flips while the 1-min load is over release.loadPerCpu (2)
// x the CPUs (retried next tick).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as gate from "../../scripts/release-gate.mjs";
import { gateWhy, inWindow, isReleaseUrgent, isUrgent, lastActivity, URGENT } from "../../scripts/release-gate.mjs";

const knobs = { everyMin: 180, activeMin: 30, night: { from: "02:00", until: "08:00" }, loadPerCpu: 2 };
const at = (h, m = 0) => new Date(2026, 11, 14, h, m).getTime();
const calm = { load: 3, cpus: 10, knobs };

test("active brook: one flip per 3 h; away, at night or urgent: no wait", () => {
	const now = at(15), active = now - 5 * 60_000;
	assert.match(gateWhy({ ...calm, now, lastFlipAt: at(14), activeAt: active }), /brook is active; live moved at 14:00, next flip after 17:00/);
	assert.equal(gateWhy({ ...calm, now, lastFlipAt: at(11, 59), activeAt: active }), "", "3 h passed");
	assert.equal(gateWhy({ ...calm, now, lastFlipAt: at(14), activeAt: now - 31 * 60_000 }), "", "away 31 min");
	assert.equal(gateWhy({ ...calm, now, lastFlipAt: at(14), activeAt: active, urgent: true }), "", "urgent");
	assert.equal(gateWhy({ ...calm, now: at(3), lastFlipAt: at(2, 50), activeAt: at(2, 59) }), "", "night");
	assert.equal(gateWhy({ ...calm, now, lastFlipAt: at(14), activeAt: active, knobs: { ...knobs, everyMin: 0 } }), "", "everyMin 0 = no limit");
});

test("over 2x the CPUs in 1-min load nothing flips, urgent or not", () => {
	for (const urgent of [false, true]) assert.match(gateWhy({ now: at(3), load: 21, cpus: 10, knobs, urgent }), /load 21.0 over 2 x 10 CPUs; retrying next tick/);
	assert.equal(gateWhy({ now: at(3), load: 19.9, cpus: 10, knobs }), "");
});

test("the night window may cross midnight", () => {
	const d = (h, m) => new Date(2026, 11, 14, h, m);
	assert.equal(inWindow(d(2, 0), knobs.night), true); assert.equal(inWindow(d(8, 0), knobs.night), false);
	const late = { from: "23:00", until: "07:00" };
	assert.equal(inWindow(d(23, 30), late), true); assert.equal(inWindow(d(6, 59), late), true); assert.equal(inWindow(d(12, 0), late), false);
});

test("urgent: the word in a commit, a PR title or a PR label; not inside another word", () => {
	assert.ok(URGENT.test("fix: hub down (urgent)")); assert.ok(!URGENT.test("insurgent"));
	const repo = mkdtempSync(join(tmpdir(), "phi-gate-repo-"));
	try {
		const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
		git("init", "-q"); git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "base");
		const base = git("rev-parse", "HEAD").trim();
		git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "plain change");
		const plain = git("rev-parse", "HEAD").trim();
		const none = () => "[]";
		assert.equal(isUrgent({ repo, liveSha: base, sha: plain, gh: none }), false);
		assert.equal(isUrgent({ repo, liveSha: base, sha: plain, gh: () => JSON.stringify([{ title: "x", labels: [{ name: "urgent" }] }]) }), true, "a PR label");
		assert.equal(isUrgent({ repo, liveSha: base, sha: plain, gh: () => { throw Error("offline"); } }), false, "gh failing is not urgent");
		git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "fix the hub\n\nurgent: phone down");
		assert.equal(isUrgent({ repo, liveSha: base, sha: git("rev-parse", "HEAD").trim(), gh: none }), true, "a commit body");
	} finally { rmSync(repo, { recursive: true, force: true }); }
});

test("brook's activity is the newest Pi session file write", () => {
	const dir = mkdtempSync(join(tmpdir(), "phi-gate-sessions-"));
	try {
		mkdirSync(join(dir, "--a--")); mkdirSync(join(dir, "--b--"));
		writeFileSync(join(dir, "--a--", "1.jsonl"), ""); writeFileSync(join(dir, "--b--", "2.jsonl"), ""); writeFileSync(join(dir, "--b--", "x.md"), "");
		utimesSync(join(dir, "--a--", "1.jsonl"), new Date(at(10)), new Date(at(10)));
		utimesSync(join(dir, "--b--", "2.jsonl"), new Date(at(12)), new Date(at(12)));
		utimesSync(join(dir, "--b--", "x.md"), new Date(at(13)), new Date(at(13)));
		assert.equal(lastActivity(dir), at(12));
		assert.equal(lastActivity(join(dir, "missing")), 0);
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

// brook 12-20 (via tools): an urgent phi-personal PR (pp #120) stayed held while brook was active, because only the base
// repo's commits were asked. Rule: urgent in any repo of the pending release opens the gate; a package that did not change
// since live is not asked; a package new since live counts by its newest commit.
test("urgent in a package's commits opens the gate, not only the base's", () => {
	const asked = [], ask = urgentIn => a => { asked.push(a); return a.repo === urgentIn; };
	const pkgs = [{ name: "personal", sha: "bbbbbbbbbbbb", mirror: "/m/personal.git", ghRepo: "o/phi-personal" }];
	assert.equal(isReleaseUrgent({ repo: "/phi", liveId: "aaaaaaaaaaaa+personal-11111111", baseSha: "aaaaaaaaaaaa", pkgs, ask: ask("/m/personal.git") }), true);
	assert.deepEqual(asked.at(-1), { repo: "/m/personal.git", liveSha: "11111111", sha: "bbbbbbbbbbbb", ghRepo: "o/phi-personal" });
	assert.equal(isReleaseUrgent({ repo: "/phi", liveId: "aaaaaaaaaaaa+personal-11111111", baseSha: "aaaaaaaaaaaa", pkgs, ask: ask("none") }), false);
	asked.length = 0;
	assert.equal(isReleaseUrgent({ repo: "/phi", liveId: "aaaaaaaaaaaa+personal-bbbbbbbb", baseSha: "aaaaaaaaaaaa", pkgs, ask: ask("/m/personal.git") }), false, "unchanged package not asked");
	assert.deepEqual(asked.map(a => a.repo), ["/phi"]);
	assert.equal(isReleaseUrgent({ repo: "/phi", liveId: "aaaaaaaaaaaa", baseSha: "aaaaaaaaaaaa", pkgs, ask: ask("/m/personal.git") }), true, "a package new since live");
	assert.equal(asked.at(-1).liveSha, undefined);
	assert.equal(isReleaseUrgent({ repo: "/phi", liveId: "x+personal-11111111", baseSha: "y", pkgs, ask: ask("/phi") }), true, "the base still counts");
});

test("isUrgent asks gh about the package's own GitHub repo", () => {
	const repo = mkdtempSync(join(tmpdir(), "phi-gate-repo-"));
	try {
		const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
		git("init", "-q"); git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "base");
		const base = git("rev-parse", "HEAD").trim();
		git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "plain");
		const calls = [];
		isUrgent({ repo, liveSha: base, sha: git("rev-parse", "HEAD").trim(), ghRepo: "o/phi-personal", gh: a => { calls.push(a); return "[]"; } });
		assert.deepEqual(calls[0].slice(-2), ["-R", "o/phi-personal"]);
	} finally { rmSync(repo, { recursive: true, force: true }); }
});

// 2026-12-25 (tools): merges seconds apart in phi and pi-x each cost a release: a build, a reload of every session, a 10 min
// watch. Rule: a build starts once the newest waiting commit is release.quietS (60 s) old, day and night, brook here or
// away; never when the oldest waiting one is over 5 min old; urgent skips it; a time that cannot be read never waits.
const quiet = { ...calm, knobs: { ...knobs, everyMin: 0, quietS: 60 } };
test("a build waits until main has been quiet for 60 s, also at night and while brook is away", () => {
	const ago = (now, ...secs) => secs.map(s => now - s * 1000), day = at(15);
	for (const [name, now, activeAt] of [["active", day, day - 60_000], ["away", day, day - 60 * 60_000], ["night", at(3), at(3) - 60_000]]) {
		assert.match(gateWhy({ ...quiet, now, activeAt, commits: ago(now, 20) }), /main moved 20 s ago; building once it is quiet for 60 s/, name);
		assert.equal(gateWhy({ ...quiet, now, activeAt, commits: ago(now, 61) }), "", `${name}: quiet`);
	}
	assert.match(gateWhy({ ...quiet, now: day, commits: ago(day, 200, 5) }), /main moved 5 s ago/, "the newest counts");
	assert.equal(gateWhy({ ...quiet, now: day, commits: ago(day, 301, 5) }), "", "a change waiting over 5 min goes");
	assert.equal(gateWhy({ ...quiet, now: day, commits: ago(day, 5), urgent: true }), "", "urgent");
	assert.match(gateWhy({ ...quiet, now: day, commits: ago(day, 5), urgent: true, load: 21 }), /load 21.0/, "overload holds an urgent one");
	assert.equal(gateWhy({ ...quiet, now: day, commits: ago(day, 5), knobs: { ...quiet.knobs, quietS: 0 } }), "", "0 = off");
	assert.equal(gateWhy({ ...quiet, now: day, commits: ago(day, -3600) }), "", "a time in the future never waits");
	assert.equal(gateWhy({ ...quiet, now: day, commits: [] }), "", "no time known");
});

test("the waiting commits: both repos, by committer time; an unreadable one gives none", () => {
	const dir = mkdtempSync(join(tmpdir(), "phi-gate-quiet-"));
	try {
		const make = name => {
			const repo = join(dir, name), t0 = at(12) / 1000;
			const git = (args, env = {}) => execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", ...args], { encoding: "utf8", env: { ...process.env, ...env } }).trim();
			mkdirSync(repo); git(["init", "-q"]);
			const commit = min => { git(["commit", "-q", "--allow-empty", "-m", "c"], { GIT_COMMITTER_DATE: `${t0 + min * 60} +0000`, GIT_AUTHOR_DATE: `${t0 - 86400} +0000` }); return git(["rev-parse", "HEAD"]); };
			return { repo, commit };
		};
		const phi = make("phi"), overlay = make("overlay"), a = phi.commit(0), x = overlay.commit(1), b = phi.commit(2), c = phi.commit(3), y = overlay.commit(4);
		const pkg = sha => [{ name: "personal", sha, mirror: overlay.repo }], live = `${a.slice(0, 12)}+personal-${x.slice(0, 8)}`;
		const times = (liveId, baseSha, sha) => gate.pendingCommits({ repo: phi.repo, liveId, baseSha, pkgs: pkg(sha) }).sort();
		assert.deepEqual(times(live, c, y), [at(12, 2), at(12, 3), at(12, 4)]);
		assert.deepEqual(times(live, a, y), [at(12, 4)], "only pi-x moved");
		assert.deepEqual(times(live, b, x), [at(12, 2)], "only phi moved");
		assert.deepEqual(times(a.slice(0, 12), a, y), [at(12, 4)], "a package new since live: its newest commit");
		assert.deepEqual(times(`${a.slice(0, 12)}+personal-deadbeef`, c, y), [], "unreadable");
	} finally { rmSync(dir, { recursive: true, force: true }); }
});
