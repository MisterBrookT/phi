#!/usr/bin/env node
// brook (2026-12-11): "Worktrees pile up: 35 phi-* worktrees took 6.7 GB. Make cleanup automatic instead of a prose rule."
// The nightly calls cleanWorktrees for configured repositories: every worktree in `git worktree list` (also /tmp ones) goes when
// its branch is merged into origin/main, its PR is merged or closed, or it is detached and older than 24 h, and nothing in
// it changed in the last 2 h (a running worker is safe). Uncommitted changes are saved first (`git diff HEAD`) to
// ~/.phi/old-worktree-patches/<name>-<date>.patch. Then prune and delete merged local branches. One log line per run.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const H = 3600_000;
const sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 << 20 });
const git = (cwd, ...a) => sh("git", a, cwd).trim();

/** Newest mtime (ms) of the files in a worktree, skipping node_modules and .git, plus its own HEAD and index. */
export function lastModified(dir, gitDir) {
	let max = 0;
	const walk = d => {
		let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
		for (const e of ents) {
			if (e.name === "node_modules" || e.name === ".git") continue;
			const p = join(d, e.name);
			try { max = Math.max(max, statSync(p).mtimeMs); } catch { continue; }
			if (e.isDirectory()) walk(p);
		}
	};
	walk(dir);
	for (const f of ["HEAD", "index"]) try { max = Math.max(max, statSync(join(gitDir, f)).mtimeMs); } catch {}
	return max;
}

export const worktrees = repo => git(repo, "worktree", "list", "--porcelain").split("\n\n").filter(Boolean).map(b => {
	const o = {}; for (const l of b.split("\n")) { const [k, ...v] = l.split(" "); o[k] = v.join(" ") || true; }
	return { path: o.worktree, head: o.HEAD, branch: o.branch?.replace("refs/heads/", ""), detached: !!o.detached, locked: !!o.locked };
});

const prState = (repo, branch) => { try { const r = JSON.parse(sh("gh", ["pr", "list", "--head", branch, "--state", "all", "--json", "state", "--limit", "5"], repo)); return r.map(p => p.state); } catch { return []; } };
const du = p => { try { return Number(sh("du", ["-sk", p]).split("\t")[0]) * 1024; } catch { return 0; } };

const isMerged = (repo, sha) => { try { git(repo, "merge-base", "--is-ancestor", sha, "origin/main"); return true; } catch { return false; } };
/** Merged, or PR merged/closed, or detached over 24 h; never with an open PR. */
function removable(repo, w, now, prs) {
	if (w.locked) return false;
	const states = w.branch ? prs(repo, w.branch) : [];
	if (states.includes("OPEN")) return false;
	const age = now - Number(git(repo, "log", "-1", "--format=%ct", w.head)) * 1000;
	return isMerged(repo, w.head) || states.length > 0 || (w.detached && age > 24 * H);
}

/** Uncommitted changes -> ~/.phi/old-worktree-patches/<name>-<date>.patch (git diff HEAD). -> the file, or undefined when clean. */
function savePatch(path, name, home, now) {
	if (!git(path, "status", "--porcelain")) return undefined;
	const dir = join(home, ".phi", "old-worktree-patches"); mkdirSync(dir, { recursive: true });
	const f = join(dir, `${name}-${new Date(now).toISOString().slice(0, 10)}.patch`);
	writeFileSync(f, sh("git", ["diff", "HEAD"], path));
	return f;
}

/** -> {removed: [names], freed: bytes, patches: [files], kept: n} for one repo. */
export function cleanRepo(repo, { now = Date.now(), prs = prState, home = homedir() } = {}) {
	const out = { removed: [], freed: 0, patches: [], kept: 0 };
	try { git(repo, "fetch", "-q", "origin", "main"); } catch {}
	const [, ...rest] = worktrees(repo);
	for (const w of rest) {
		try {
			const gitDir = git(w.path, "rev-parse", "--absolute-git-dir");
			if (now - lastModified(w.path, gitDir) < 2 * H) { out.kept++; continue; }
			if (!removable(repo, w, now, prs)) { out.kept++; continue; }
			const name = basename(w.path);
			const saved = savePatch(w.path, name, home, now); if (saved) out.patches.push(saved);
			const size = du(w.path);
			git(repo, "worktree", "remove", "--force", w.path);
			out.removed.push(name); out.freed += size;
		} catch { out.kept++; }
	}
	try { git(repo, "worktree", "prune"); } catch {}
	try {
		for (const b of git(repo, "branch", "--merged", "origin/main", "--format=%(refname:short)").split("\n").filter(b => b && b !== "main")) try { git(repo, "branch", "-d", b); } catch {}
	} catch {}
	return out;
}

// A release may fetch over HTTPS while its local checkout uses SSH.
const remoteId = url => url.replace(/^git@([^:]+):/, "$1/").replace(/^https:\/\//, "").replace(/\.git$/, "");

/** Never clean an unrelated sibling just because its folder name matches a package. */
export function repoList(root, packages = []) {
	const main = worktrees(root)[0].path, repos = new Set([main]);
	for (const { repo } of packages) {
		const id = remoteId(repo), name = basename(id);
		if (!name || name === "." || name === "..") continue;
		const dir = join(dirname(main), name);
		try {
			if (remoteId(git(dir, "remote", "get-url", "origin")) === id && worktrees(dir)[0].path === dir) repos.add(dir);
		} catch { /* A release package need not have a local checkout. */ }
	}
	return [...repos];
}

/** One log line over all repos. */
export function cleanWorktrees(repos, opts) {
	const rs = repos.map(r => cleanRepo(r, opts)), n = rs.reduce((a, r) => a + r.removed.length, 0), b = rs.reduce((a, r) => a + r.freed, 0);
	const saved = rs.flatMap(r => r.patches);
	return `worktrees: removed ${n}, freed ${(b / 1e9).toFixed(1)} GB${saved.length ? `, ${saved.length} patch(es) in ~/.phi/old-worktree-patches` : ""}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(cleanWorktrees(repoList(process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), ".."))));
