#!/usr/bin/env node
// brook 2026-12-24 (no-pin): phi and its packages (pi-x) are released as their newest mains, so a phi change that breaks a
// package must show on the phi PR. CI checks the package out beside phi, links it to this checkout and runs the package's
// tests the PR's phi files reach: through the linked folders (plugins/core, scripts/*, tests/helpers/*) and the import graph.
//   node scripts/package-tests.mjs <package dir> --base <sha> [--shard i/n] [--count] [--new-pi]
// --new-pi (a Pi update's PR, tools 2026-12-26): the package's tests load this checkout's Pi, not the one the package pins;
// files that are red run once more on the Pi that main has, and an error annotation says which of the two it is (the Pi
// update on the Mac puts it in its alert, scripts/nightly.mjs). Red either way.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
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

const SCOPE = "node_modules/@earendil-works", PI = "@earendil-works/pi-coding-agent";
const linkScope = (from, root) => { rmSync(join(root, SCOPE), { recursive: true, force: true }); mkdirSync(join(root, "node_modules"), { recursive: true }); symlinkSync(from, join(root, SCOPE)); };
/** Make the package at `root` load the Pi of the checkout `phi`, and prove it: a process started in the package must load that
 *  very copy, and no other copy may lie deeper in the package. -> its version. */
export function usePi(root, phi) {
	linkScope(join(phi, SCOPE), root);
	const at = dir => realpathSync(join(dir, "node_modules", PI)), code = `console.log(import.meta.resolve("${PI}")); console.log((await import("${PI}")).VERSION)`;
	const [url, version] = execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: root, encoding: "utf8" }).trim().split("\n");
	const want = JSON.parse(readFileSync(join(at(phi), "package.json"), "utf8")).version;
	const other = readdirSync(join(root, "node_modules"), { recursive: true }).map(String).filter(f => f.endsWith(`node_modules/${PI}`));
	if (!url.includes(`${at(phi)}/`) || version !== want || other.length) throw Error(`the package loads Pi ${version} from ${url}, not ${want} from ${at(phi)}${other.length ? `; other copies: ${other.join(", ")}` : ""}`);
	return version;
}

/** Files red on the new Pi, and those of them red on the current one too (undefined: that run did not work) -> one sentence. */
export function piVerdict({ to, from, failed, still }) {
	if (!failed.length) return `the tests did not finish on Pi ${to}`;
	if (!still) return `red on Pi ${to}: ${failed.join(", ")}; not known whether Pi ${from} is red too`;
	const fresh = failed.filter(f => !still.includes(f));
	return [fresh.length ? `broken by Pi ${to}: ${fresh.join(", ")}` : "", still.length ? `red on Pi ${from} too, so not the update: ${still.join(", ")}` : ""].filter(Boolean).join("; ");
}

/** One run of the package's own runner -> {code, failed} (failed undefined when it ended without a result). */
function runPackage(root, files, more = []) {
	const out = join(mkdtempSync(join(tmpdir(), "package-tests-")), "result.json");
	const code = spawnSync(process.execPath, ["scripts/test.mjs", ...files, "--browser", ...more, "--result", out], { cwd: root, stdio: "inherit" }).status ?? 1;
	try { return { code, failed: JSON.parse(readFileSync(out, "utf8")).failed }; } catch { return { code }; }
}
/** The Pi of the PR's base goes into this checkout too: phi files linked into the package load Pi from here. */
function currentPi(root, phi, from) {
	const dir = mkdtempSync(join(tmpdir(), "current-pi-"));
	execFileSync("npm", ["install", "--prefix", dir, "--ignore-scripts", "--no-audit", "--no-fund", ...["pi-ai", "pi-coding-agent", "pi-tui", "pi-agent-core"].map(p => `@earendil-works/${p}@${from}`)], { stdio: "inherit" });
	linkScope(join(dir, SCOPE), phi);
	return usePi(root, phi);
}
function onNewPi(root, phi, base, files, more) {
	const to = usePi(root, phi);
	console.log(`package tests: on Pi ${to}, loaded from this checkout`);
	const { code, failed = [] } = runPackage(root, files, more);
	if (!code) return 0;
	const from = JSON.parse(execFileSync("git", ["show", `${base}:package.json`], { cwd: phi, encoding: "utf8" })).devDependencies[PI];
	let still;
	if (failed.length) try { console.log(`package tests: ${failed.length} red file(s) again, on Pi ${currentPi(root, phi, from)}`); still = runPackage(root, failed).failed; } catch (e) { console.log(String(e.message ?? e)); }
	console.log(`::error title=new Pi::${piVerdict({ to, from, failed, still })}`);
	return code;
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
	const more = val("--shard") ? ["--shard", val("--shard")] : [];
	process.exit(args.includes("--new-pi") ? onNewPi(root, process.cwd(), val("--base"), files, more) : runPackage(root, files, more).code);
}
