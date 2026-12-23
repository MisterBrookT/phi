// @area tools @speed commit
// 2026-12-23: automated PR commits carry the signed-in GitHub user's noreply address, never this Mac's git email.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { autoMergePr } from "../../scripts/nightly.mjs";

const branch = "nightly/file-size-test", mine = "me@personal.example";
function world(t, user) {
	const top = mkdtempSync(join(tmpdir(), "phi-noreply-"));
	t.after(() => rmSync(top, { recursive: true, force: true }));
	const origin = join(top, "origin.git"), repo = join(top, "repo"), config = join(top, "gitconfig");
	writeFileSync(config, `[user]\n\tname = Me\n\temail = ${mine}\n[author]\n\temail = ${mine}\n[committer]\n\temail = ${mine}\n[init]\n\tdefaultBranch = main\n`);
	// The environment outranks git config, so a leaked address there must lose too.
	// Inside a commit hook git exports GIT_DIR and GIT_INDEX_FILE: kept, they would point this test at the real repo.
	const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
	const env = { ...clean, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_EMAIL: mine, GIT_COMMITTER_EMAIL: mine };
	const exec = (cmd, args, cwd = repo) => execFileSync(cmd, args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
	exec("git", ["init", "-q", "--bare", origin], top);
	exec("git", ["init", "-q", repo], top);
	writeFileSync(join(repo, "a.json"), "1\n");
	exec("git", ["add", "."]);
	exec("git", ["commit", "-qm", "first"]);
	exec("git", ["remote", "add", "origin", origin]);
	exec("git", ["push", "-q", "origin", "main"]);
	const run = (cmd, args) => {
		if (cmd !== "gh") return exec(cmd, args);
		if (args[0] === "api") { assert.equal(args[1], "user"); return user(); }
		if (args[1] === "create") return "https://x/pull/9";
		if (args[1] === "view") return JSON.stringify({ headRefOid: exec("git", ["rev-parse", branch], origin), baseRefName: "main", state: "OPEN", isDraft: false, mergeStateStatus: "BLOCKED", statusCheckRollup: [{ status: "IN_PROGRESS" }] });
		return "";
	};
	return { go: () => autoMergePr({ branch, title: "tests: x", files: ["a.json"], run, tmp: () => join(top, "wt"), copy: (f, wt) => writeFileSync(join(wt, f), "2\n") }),
		emails: () => exec("git", ["log", "-1", "--format=%ae %ce", branch], origin), branches: () => exec("git", ["branch", "--list", "nightly/*"], origin) };
}

test("author and committer are the gh user's noreply address, whatever git config and the environment say", t => {
	const w = world(t, () => "42+octo-cat");
	assert.equal(w.go(), "https://x/pull/9");
	const noreply = "42+octo-cat@users.noreply.github.com";
	assert.equal(w.emails(), `${noreply} ${noreply}`);
});

test("without an answer from gh nothing is committed or pushed, and the error says why", t => {
	for (const user of [() => { throw Error("gh: not logged in"); }, () => "", () => "null+null"]) {
		const w = world(t, user);
		assert.throws(w.go, /GitHub noreply address/);
		assert.equal(w.branches(), "");
	}
});
