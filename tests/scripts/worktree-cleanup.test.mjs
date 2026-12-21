// @area tools @speed pr
// brook 2026-12-11: "Worktrees pile up: 35 phi-* worktrees took 6.7 GB. Make cleanup automatic: remove a worktree when its
// branch is merged into origin/main, its PR is merged or closed, or it's detached and older than 24 h, and it hasn't been
// modified in the last 2 hours. Before removing one with uncommitted changes save `git diff HEAD` to
// ~/.phi/old-worktree-patches/<name>-<date>.patch. Test with temp repos: merged plus clean gets removed, open PR is kept,
// recent is kept, dirty gets saved as a patch."
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanRepo, cleanWorktrees, repoList } from "../../scripts/worktree-cleanup.mjs";

const g = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();
function fixture() {
	const t = mkdtempSync(join(tmpdir(), "wtc-")), origin = join(t, "origin.git"), repo = join(t, "repo");
	g(t, "init", "-q", "--bare", "-b", "main", origin); g(t, "clone", "-q", origin, repo);
	writeFileSync(join(repo, "a"), "1\n"); g(repo, "add", "."); g(repo, "commit", "-qm", "init"); g(repo, "push", "-q", "origin", "main");
	const wt = (name, { commit = false } = {}) => {
		const p = join(t, name); g(repo, "worktree", "add", "-q", "-b", name, p, "main");
		if (commit) { writeFileSync(join(p, "b"), name); g(p, "add", "."); g(p, "commit", "-qm", name); }
		return p;
	};
	const age = (p, h) => { const d = new Date(Date.now() - h * 3600_000); for (const f of readdirSync(p)) if (f !== ".git") utimesSync(join(p, f), d, d); utimesSync(p, d, d); const gd = g(p, "rev-parse", "--absolute-git-dir"); for (const f of ["HEAD", "index"]) try { utimesSync(join(gd, f), d, d); } catch {} };
	return { t, repo, wt, age, home: join(t, "home") };
}

test("cleanup includes only configured sibling checkouts whose origin matches the package", () => {
	const f = fixture(), sibling = join(f.t, "tools");
	g(f.t, "init", "-q", sibling);
	g(sibling, "remote", "add", "origin", "git@github.com:example/tools.git");
	const root = realpathSync(f.repo);
	assert.deepEqual(repoList(root, []), [root]);
	assert.deepEqual(repoList(root, [{ repo: "https://github.com/other/tools.git" }]), [root]);
	const pkg = { name: "addons", repo: "https://github.com/example/tools.git" };
	assert.deepEqual(repoList(root, [pkg, pkg]), [root, realpathSync(sibling)]);
});

test("merged and clean is removed; its merged branch is deleted", () => {
	const f = fixture(), p = f.wt("done"); f.age(p, 5);
	const r = cleanRepo(f.repo, { home: f.home, prs: () => [] });
	assert.deepEqual(r.removed, ["done"]); assert.equal(existsSync(p), false);
	assert.equal(g(f.repo, "branch", "--list", "done"), "");
});

test("an open PR keeps the worktree; a merged or closed PR removes it", () => {
	const f = fixture(), open = f.wt("open", { commit: true }), closed = f.wt("closed", { commit: true });
	f.age(open, 5); f.age(closed, 5);
	const r = cleanRepo(f.repo, { home: f.home, prs: (_, b) => [b === "open" ? "OPEN" : "CLOSED"] });
	assert.deepEqual(r.removed, ["closed"]); assert.equal(existsSync(open), true);
});

test("modified in the last 2 h is kept; unmerged without a PR is kept", () => {
	const f = fixture(), recent = f.wt("recent"), wip = f.wt("wip", { commit: true }); f.age(wip, 5);
	assert.deepEqual(cleanRepo(f.repo, { home: f.home, prs: () => [] }).removed, []);
	assert.equal(existsSync(recent) && existsSync(wip), true);
});

test("detached: removed only when its commit is older than 24 h", () => {
	const f = fixture(), p = join(f.t, "det"); g(f.repo, "worktree", "add", "-q", "--detach", p, "main");
	writeFileSync(join(p, "c"), "x"); g(p, "add", "."); g(p, "commit", "-qm", "d"); f.age(p, 5);
	assert.deepEqual(cleanRepo(f.repo, { home: f.home, prs: () => [] }).removed, [], "fresh commit, not merged");
	assert.deepEqual(cleanRepo(f.repo, { home: f.home, prs: () => [], now: Date.now() + 25 * 3600_000 }).removed, ["det"]);
});

test("dirty: git diff HEAD is saved as a patch before removal; one log line", () => {
	const f = fixture(), p = f.wt("dirty"); writeFileSync(join(p, "a"), "changed\n"); f.age(p, 5);
	const line = cleanWorktrees([f.repo], { home: f.home, prs: () => [] });
	assert.match(line, /^worktrees: removed 1, freed \d+\.\d GB, 1 patch/);
	const [patch] = readdirSync(join(f.home, ".phi", "old-worktree-patches"));
	assert.match(patch, /^dirty-\d{4}-\d\d-\d\d\.patch$/);
	assert.match(readFileSync(join(f.home, ".phi", "old-worktree-patches", patch), "utf8"), /\+changed/);
	assert.equal(existsSync(p), false);
});
