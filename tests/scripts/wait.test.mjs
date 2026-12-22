// @area tools @speed commit
// brook 2026-12-21 (dev-loop): sessions polled `gh pr view` and release.log with `sleep 60-570` in their turn, each wait a
// one-off script (after-pr.sh, release-1220.sh). Rule: one script, run as a background job, ends when the PRs merge or the
// release is live, and ends at once with the reason when a PR closes, its check fails, or the release is refused.
import test from "node:test";
import assert from "node:assert/strict";
import { checkLive, liveVerdict, liveWant, prState, prVerdict, wantedId } from "../../scripts/wait.mjs";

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
// said "not known yet" for 13 min; and it wanted phi main's head while the release builds the commit the overlay pins.
// Rule: the wanted id needs no phi checkout, and its phi part is the pinned commit when a package pins one.
test("liveWant: phi's url from package.json, the phi commit a package pins even when main is ahead", () => {
	const manifest = { name: "@example/base", repository: { url: "git+https://example.test/base.git" } };
	const heads = { "https://example.test/base.git": "aaaaaaaaaaaa1111", "https://example.test/other.git": "bbbbbbbbbbbb2222" };
	const asked = [], head = url => { asked.push(url); return heads[url]; };
	const list = [{ name: "other", repo: "https://example.test/other.git" }];
	const pinned = () => JSON.stringify({ dependencies: { "@example/base": "git+https://example.test/base.git#cccccccccccc3333" } });
	assert.equal(liveWant({ manifest, list, head, show: pinned }), "cccccccccccc+other-bbbbbbbb");
	assert.deepEqual(asked, ["https://example.test/other.git", "https://example.test/base.git"]);
	assert.equal(liveWant({ manifest, list, head, show: () => "{}" }), "aaaaaaaaaaaa+other-bbbbbbbb");
	assert.throws(() => liveWant({ manifest, list, head, show: () => { throw Error("bad object"); } }), /bad object/);
});
