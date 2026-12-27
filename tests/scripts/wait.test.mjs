// @area tools @speed commit
// brook 2026-12-21 (dev-loop): sessions polled `gh pr view` and release.log with `sleep 60-570` in their turn, each wait a
// one-off script (after-pr.sh, release-1220.sh). Rule: one script, run as a background job, ends when the PRs merge or the
// release is live, and ends at once with the reason when a PR closes, its check fails, or the release is refused.
import "../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { checkLive, liveVerdict, liveWant, prState, prVerdict, prWarnings, wantedId } from "../../scripts/wait.mjs";

// A merged base PR is not live just because yesterday's pinned pair is still both latest and live.
test("live PR waits use immutable merge SHAs, not moving heads, and require stability", () => {
	const oid = "a".repeat(40), url = "https://github.com/o/r/pull/1";
	const merged = prState(1, "o/r", () => JSON.stringify({ state: "MERGED", url, mergeCommit: { oid } }));
	assert.equal(merged.merge, oid);
	const manifest = { repository: { url: "git+https://github.com/o/r.git" } };
	const live = "bbbbbbbbbbbb+other-aaaaaaaa", status = { live, stability: "stable" };
	const run = (relation, extra = {}) => checkLive({ prs: [merged], status: { ...status, ...extra }, manifest, list: [],
		read: name => name ? "aaaaaaaaaaaa" : "bbbbbbbbbbbb", compare(repo, merge, sha) {
			assert.deepEqual([repo, merge, sha], ["o/r", oid, "bbbbbbbbbbbb"]);
			return relation;
		} });
	assert.equal(run("behind"), "wait");
	assert.equal(run("unknown"), "wait");
	assert.match(run("diverged"), /superseded/);
	assert.equal(run("ahead", { stability: "awaiting stability" }), "wait");
	assert.equal(run("ahead", { stability: "unknown" }), "wait");
	assert.equal(run("ahead", { candidate: "cccccccccccc" }), "ok");
	assert.match(run("behind", { held: "aaaaaaaaaaaa+other-aaaaaaaa" }), /rolled back/);
	const list = [{ name: "other", repo: "git@github.com:o/other.git" }];
	const overlay = { ...merged, url: "https://github.com/o/other/pull/2" };
	const opts = { prs: [merged, overlay], manifest, list, status, read: name => name ? "aaaaaaaaaaaa" : "bbbbbbbbbbbb" };
	assert.equal(checkLive({ ...opts, compare: repo => repo === "o/r" ? "ahead" : "behind" }), "wait");
	assert.equal(checkLive({ ...opts, compare: () => "identical" }), "ok");
	assert.equal(checkLive({ ...opts, read: () => "bbbbbbbbbbbb", compare: () => "ahead" }), "wait");
});

const pr = (state, failed = [], url = `https://github.com/o/r/pull/${state}`) => ({ state, failed, url });

test("prVerdict: all merged = ok; one open = wait; closed or a failed check = fail at once, naming it", () => {
	assert.equal(prVerdict([pr("MERGED"), pr("MERGED")]), "ok");
	assert.equal(prVerdict([pr("MERGED"), pr("OPEN")]), "wait");
	assert.match(prVerdict([pr("OPEN"), pr("CLOSED")]), /^fail: .*CLOSED closed unmerged/);
	assert.match(prVerdict([pr("OPEN", ["test (locked)"])]), /^fail: .* check failed: test \(locked\)/);
});

// tools 2026-12-27: #424 and #425 were green at 18:29 and the wait for them ran on until 19:14: with auto-merge off nobody but the
// waiting session merges. Rule: it ends when nothing is left to wait for but that merge, says so, and --then does not run.
test("a green PR with auto-merge off ends the wait: merge it", () => {
	const gh = (more = {}, checks = [{ conclusion: "SUCCESS" }, { conclusion: "SKIPPED" }, { state: "SUCCESS" }]) => prState(7, "o/r", () => JSON.stringify({ state: "OPEN", url: "https://github.com/o/r/pull/7", mergeStateStatus: "CLEAN", autoMergeRequest: null, statusCheckRollup: checks, ...more }));
	assert.match(prVerdict([gh()]), /^green, not merged: merge it: .*pull\/7$/);
	assert.match(prVerdict([pr("MERGED"), gh()]), /^green/);
	assert.equal(prVerdict([gh({ autoMergeRequest: { mergeMethod: "SQUASH" } })]), "wait", "GitHub merges it");
	assert.equal(prVerdict([gh({}, [{ conclusion: "SUCCESS" }, { conclusion: "", status: "IN_PROGRESS" }])]), "wait", "a check still runs");
	assert.equal(prVerdict([gh({ mergeStateStatus: "BLOCKED" })]), "wait", "a required check has not started");
	assert.equal(prVerdict([gh(), pr("OPEN")]), "wait", "the other one is not there yet");
	assert.match(prVerdict([gh(), pr("OPEN", ["page 1/3"])]), /^fail/);
});

test("prState reads gh's state and its failed checks", () => {
	const gh = () => JSON.stringify({ state: "OPEN", url: "u", statusCheckRollup: [{ name: "a", conclusion: "SUCCESS" }, { name: "pr 2/3", conclusion: "FAILURE" }, { context: "ext", state: "ERROR" }] });
	assert.deepEqual(prState(7, "o/r", gh), { state: "OPEN", failed: ["pr 2/3", "ext"], url: "u" });
});

test("liveVerdict: a prior failure is not evidence against a stable release or another target", () => {
	const want = wantedId("6d8b6c83d700aaaa", [{ name: "personal", sha: "09cfe7acffff" }]);
	assert.equal(want, "6d8b6c83d700+personal-09cfe7ac");
	assert.equal(liveVerdict(want, { live: want, failed: want, stability: "stable" }), "ok");
	assert.equal(liveVerdict(want, { live: "old", failed: "other" }), "wait");
	assert.match(liveVerdict(want, { live: "old", failed: want }), /^fail: NOT released: 6d8b/);
});

// tools 2026-12-21: `wait.mjs live` run from ~/.phi/live asked git about the release folder (an archive, not a repo) and
// said "not known yet" for 13 min. Rule: the wanted id needs no phi checkout; it is both mains' heads (no-pin, 12-24).
test("liveWant: phi's url from package.json, the newest main of every side", () => {
	const manifest = { name: "@example/base", repository: { url: "git+https://example.test/base.git" } };
	const heads = { "https://example.test/base.git": "aaaaaaaaaaaa1111", "https://example.test/other.git": "bbbbbbbbbbbb2222" };
	const list = [{ name: "other", repo: "https://example.test/other.git" }];
	assert.equal(liveWant({ manifest, list, head: url => heads[url] }), "aaaaaaaaaaaa+other-bbbbbbbb");
	assert.throws(() => liveWant({ manifest, list, head: () => { throw Error("no network"); } }), /no network/);
});

// `pr` calls `wait.mjs owner <url>`; pi-x's health reads kv `pr-owner:<repo>#<n>` to tell that session about a PR that stays red.
test("the session that opened a PR is recorded once, under the lower-case repo", async () => {
	const { recordOwner } = await import("../../scripts/wait.mjs"), { kvGet } = await import("../../plugins/core/phidb.ts");
	recordOwner("https://github.com/Example/Phi/pull/7", "first"); recordOwner("https://github.com/Example/Phi/pull/7", "second");
	assert.equal(kvGet("pr-owner:example/phi#7"), "first", "a later call does not take the PR over");
	recordOwner("https://github.com/Example/Phi/issues/8", "first"); recordOwner("https://github.com/Example/Phi/pull/9", "");
	assert.equal(kvGet("pr-owner:example/phi#8") ?? null, null); assert.equal(kvGet("pr-owner:example/phi#9") ?? null, null);
});

// tools 12-28: #447 merged with a real break, as its test was in quarantine. Rule: a quarantined test that is red twice is told to whoever waits on the PR.
test("the PR's warnings name each quarantined test that was red twice, once", async () => {
	const { RED_TWICE } = await import("../../scripts/test-run.mjs"), asked = [];
	const gh = (cmd, args) => { const what = args.join(" "); asked.push(what);
		if (args[0] === "pr") return JSON.stringify({ url: "https://github.com/o/r/pull/7", headRefOid: "abc" });
		return what.includes("check-runs/") ? JSON.stringify([{ title: RED_TWICE, message: "tests/a.test.mjs failed twice" }, { title: "", message: "Node 20 is old" }]) : "11\n12"; };
	assert.deepEqual(prWarnings(7, "o/r", gh), ["tests/a.test.mjs failed twice"]);
	assert.match(asked[1], /repos\/o\/r\/commits\/abc\/check-runs/);
});
