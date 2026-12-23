// @area tools @speed commit
// @passes-on-base only the gh mock changed (it answers `gh api user`); flow-nightly-noreply.test.mjs checks the new rule
// Two triggers used to publish conflicting pin updates on different branches.
import test from "node:test";
import assert from "node:assert/strict";
import { autoMergePr } from "../../scripts/nightly.mjs";

const old = "a".repeat(40), first = "b".repeat(40), last = "c".repeat(40);
const parent = "d".repeat(40), pushed = "e".repeat(40);
const manifest = sha => JSON.stringify({ phi: { base: "git+https://github.com/MisterBrookT/phi.git#" + sha } }, null, 2) + "\n";
const branch = "nightly/base-from-" + old.slice(0, 12);
function world() {
	const w = { open: [], calls: [], main: parent, pin: old, orphan: "", files: "package.json" };
	w.trigger = target => autoMergePr({
		branch: "nightly/base-" + target.slice(0, 12), title: "pin", files: ["package.json"], tmp: () => "/tmp/fake", copy() {},
		run(cmd, args) {
			const line = [cmd, ...args].join(" "); w.calls.push(line);
			if (line === "git rev-parse HEAD") return parent;
			if (line === "git rev-parse origin/main") return w.main;
			if (line === "git show HEAD:package.json") return manifest(w.pin).trim();
			if (line.startsWith("git ls-remote")) return w.orphan;
			if (line === "git rev-parse " + pushed + "^") return parent;
			if (line.startsWith("git diff --name-only ")) return w.files;
			if (line === "git show " + pushed + ":package.json") return manifest(first).trim();
			if (line.includes("rev-parse HEAD")) return pushed;
			if (line.includes(" push ")) {
				assert.ok(line.endsWith(":refs/heads/" + branch));
				assert.doesNotMatch(line, /--force| -f /);
				if (w.race) { w.orphan = pushed; throw Error("non-fast-forward"); }
				w.orphan = pushed;
			}
			if (line.startsWith("gh api user ")) return "42+octo-cat";
			if (line.startsWith("gh api ")) return w.relation ?? "ahead";
			if (line.startsWith("gh pr list")) return JSON.stringify(w.open);
			if (line.startsWith("gh pr create")) {
				if (w.crash) throw Error("process stopped");
				assert.match(line, new RegExp("--head " + branch + " "));
				w.open.push({ headRefName: branch, url: "pr", state: "OPEN" }); return "pr";
			}
			if (line.startsWith("gh pr view")) return JSON.stringify({ headRefOid: pushed, baseRefName: "main", state: "OPEN", isDraft: false, mergeStateStatus: "BLOCKED", statusCheckRollup: [{ status: "IN_PROGRESS" }] });
			return "";
		}
	});
	return w;
}

test("competing triggers do not replace a green or conflicted update; stale package snapshots stop before push", () => {
	const w = world();
	assert.equal(w.trigger(first), "pr");
	w.open[0].mergeStateStatus = "DIRTY";
	assert.throws(() => w.trigger(last), /already open/);
	assert.equal(w.calls.filter(l => l.includes(" push ")).length, 1);
	w.open = []; w.main = pushed;
	assert.throws(() => w.trigger(last), /main moved/);
});

test("recover after push before PR, with a newer target pending, never adopt unrelated work", () => {
	const w = world(); w.crash = true;
	assert.throws(() => w.trigger(first), /process stopped/);
	w.crash = false; w.files = "package.json\nother";
	assert.throws(() => w.trigger(last), /unverified/);
	w.files = "package.json"; w.relation = "behind";
	assert.throws(() => w.trigger(last), /unverified/);
	w.relation = "ahead";
	assert.equal(w.trigger(last), "pr");
	assert.equal(w.calls.filter(l => l.includes(" push ")).length, 1);
	assert.equal(w.calls.filter(l => l.includes("gh pr merge pr --squash --match-head-commit " + pushed)).length, 1);
});

test("a non-fast-forward loser can finish the winner's verified update next tick", () => {
	const w = world(); w.race = true;
	assert.throws(() => w.trigger(last), /non-fast-forward/);
	assert.equal(w.trigger(last), "pr");
	assert.equal(w.open.length, 1);
});
