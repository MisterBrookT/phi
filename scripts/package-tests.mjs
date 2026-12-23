#!/usr/bin/env node
// brook 2026-12-24 (no-pin): phi and its packages (pi-x) are released as their newest mains, so a phi change that breaks a
// package must show on the phi PR. CI checks the package out beside phi, links it to this checkout and runs the package's
// tests the PR's phi files reach: through the linked folders (plugins/core, scripts/*, tests/helpers/*) and the import graph.
//   node scripts/package-tests.mjs <package dir> --base <sha> [--shard i/n] [--count]
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { affected, FOUNDATIONS, importers } from "./test-select.mjs";

const CODE = /\.(ts|mjs|js|cjs)$/;
const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 << 20 }).split("\n").filter(Boolean);
/** True when `p`, or a folder above it, is a link in the package: a phi file the package sees as its own path. */
const linkedHere = (root, p) => {
	const s = p.split("/");
	for (let i = 1; i <= s.length; i++) { try { if (lstatSync(join(root, ...s.slice(0, i))).isSymbolicLink()) return true; } catch { return false; } }
	return false;
};

/** phi's changed paths as the package sees them. phi's package files and test foundations reach every test; phi's own CI
 *  files reach none; a path that is not linked counts only for tests that name it (`.base/<p>`). */
export function phiPaths(root, paths) {
	const changed = new Set(), named = [];
	for (const p of paths) {
		if (p.startsWith(".github/")) continue;
		if (FOUNDATIONS.test(p) || linkedHere(root, p)) changed.add(p); else named.push(p);
	}
	return { changed: [...changed], named };
}

/** phi's code files linked into the package: graph nodes, so a chain inside phi reaches the package's tests. */
function linkedCode(root) {
	const out = [], walk = d => {
		for (const e of readdirSync(join(root, d), { withFileTypes: true })) {
			const p = `${d}/${e.name}`;
			if (e.name === "node_modules") continue;
			let dir = e.isDirectory(); if (e.isSymbolicLink()) { try { dir = statSync(join(root, p)).isDirectory(); } catch { dir = false; } }
			if (dir) walk(p); else if (CODE.test(e.name) && linkedHere(root, p)) out.push(p);
		}
	};
	for (const d of ["plugins", "state", "scripts", "tests/helpers"]) if (existsSync(join(root, d))) walk(d);
	return out;
}

/** The package's test files (of `tests`) that phi's changed `paths` reach. */
export function packageTests(root, paths, tests) {
	const { changed, named } = phiPaths(root, paths);
	const own = git(["ls-files"], root).filter(f => CODE.test(f) && existsSync(join(root, f)) && !linkedHere(root, f));
	const hit = new Set(affected(changed, tests, { root, smoke: [], rev: importers(root, [...own, ...linkedCode(root)]) }).files);
	for (const t of tests) if (!hit.has(t) && named.length) { const s = readFileSync(join(root, t), "utf8"); if (named.some(p => s.includes(`.base/${p}`))) hit.add(t); }
	return tests.filter(t => hit.has(t));
}

if (import.meta.main) {
	const args = process.argv.slice(2), val = k => args.includes(k) ? args[args.indexOf(k) + 1] : undefined;
	const root = resolve(args[0]), read = f => readFileSync(join(root, f), "utf8"), head = f => read(f).split("\n").slice(0, 5).join("\n");
	const tests = git(["ls-files", "tests"], root).filter(f => f.endsWith(".test.mjs") && !/@speed\s+nightly/.test(head(f)) && !/@mac\b/.test(head(f).split("\n")[0]));
	const files = packageTests(root, git(["diff", "--name-only", val("--base")]), tests);
	// CI: what to install before the run.
	if (args.includes("--count")) { console.log(`files=${files.length}\nbrowser=${files.filter(f => /playwright|helpers\/(ui-net|browser)\.mjs|chromium\./.test(read(f))).length}`); process.exit(0); }
	console.log(`package tests: ${files.length} of ${tests.length} files reached`);
	if (!files.length) process.exit(0);
	process.exit(spawnSync(process.execPath, ["scripts/test.mjs", ...files, "--browser", ...(val("--shard") ? ["--shard", val("--shard")] : [])], { cwd: root, stdio: "inherit" }).status ?? 1);
}
