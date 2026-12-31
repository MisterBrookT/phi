#!/usr/bin/env node
// brook 2026-12-24 (no-pin): phi and its packages (pi-x) are released as their newest mains, so a phi change that breaks a
// package must show on the phi PR. CI checks the package out beside phi, links it to this checkout and runs the package's
// tests the PR's phi files reach: through the linked folders (plugins/core, scripts/*, tests/helpers/*) and the import graph.
// Those marked `@both` run on every PR that makes a release (alwaysRun below).
//   node scripts/package-tests.mjs <package dir> --base <sha> [--shard i/n] [--count] [--new-pi [--mac]]
// --new-pi (a Pi update's PR, tools 2026-12-26): the package's tests, its nightly files too, run on this checkout's Pi version, not the one the package pins;
// files that are red run once more on the Pi that main has, and an error annotation says which of the two it is (the Pi
// update on the Mac puts it in its alert, scripts/nightly.mjs). Red either way. Tests that skipped themselves are named in the log.
// --mac: the package's macOS files instead of the others (a Pi update's PR, on a macOS runner: brook runs Pi only on a Mac).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { notReadLive } from "./release.mjs";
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

/** The files of `tests` marked `@both` on their first line: the package with the real phi, where a miss costs messages,
 *  drawings or work. They run whether or not the graph reaches them, unless the PR changes only what no release reads. The
 *  package's own PRs run them too. A red one is fixed, or the change reverted, the same day (tools 2027-01-01). */
export function alwaysRun(root, paths, tests) {
	if (notReadLive(paths)) return [];
	return tests.filter(t => /@both\b/.test(readFileSync(join(root, t), "utf8").split("\n", 1)[0]));
}

/** The package's test files a PR may run: its nightly files only for a new Pi, its macOS files only with `mac` (then no others). */
export function runnable(root, { newPi = false, mac = false } = {}) {
	const head = f => readFileSync(join(root, f), "utf8").split("\n").slice(0, 5).join("\n");
	return git(["ls-files", "tests"], root).filter(f => f.endsWith(".test.mjs") && (newPi || !/@speed\s+nightly/.test(head(f))) && /@mac\b/.test(head(f).split("\n")[0]) === mac);
}

const PI = "@earendil-works/pi-coding-agent", sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit" });
/** Put Pi `version` into the package with its own script `use-pi`, and prove it: a process started in the package, and one in
 *  the checkout `phi` (phi's files linked into the package load Pi from there), must load exactly that version. */
export function usePi(root, phi, version, run = sh) {
	run("npm", ["run", "use-pi", "--", version], root);
	for (const dir of [root, phi]) {
		const loaded = execFileSync(process.execPath, ["--input-type=module", "-e", `console.log((await import("${PI}")).VERSION)`], { cwd: dir, encoding: "utf8" }).trim();
		if (loaded !== version) throw Error(`the package's tests would load Pi ${loaded} from ${dir}, not ${version}`);
	}
	console.log(`package tests: on Pi ${version}`);
}

/** Files red on the new Pi, and those of them red on the current one too (undefined: that run did not work) -> one sentence. */
export function piVerdict({ to, from, failed, still }) {
	if (!failed.length) return `the tests did not finish on Pi ${to}`;
	if (!still) return `red on Pi ${to}: ${failed.join(", ")}; not known whether Pi ${from} is red too`;
	const fresh = failed.filter(f => !still.includes(f));
	return [fresh.length ? `broken by Pi ${to}: ${fresh.join(", ")}` : "", still.length ? `red on Pi ${from} too, so not the update: ${still.join(", ")}` : ""].filter(Boolean).join("; ");
}

/** The reporter's lines -> one line per file with tests that skipped themselves; a file that ran none is said so. A test of the
 *  runner starts files of its own in a temp folder; those are not the package's. */
export function skipLines(text, root) {
	const files = new Map();
	for (const l of text.split("\n").filter(Boolean)) { const { file, name, skip } = JSON.parse(l), f = relative(root, file); if (f.startsWith("..")) continue; if (!files.has(f)) files.set(f, new Map()); files.get(f).set(name, skip); }
	return [...files].sort().flatMap(([f, tests]) => {
		const out = [...tests].filter(([, s]) => s !== undefined).map(([name, s]) => name + (s === true ? "" : ` (${s})`));
		return !out.length ? [] : [`${out.length === tests.size ? "DID NOT RUN" : "skipped in"} ${f}: ${out.join("; ")}`];
	});
}

/** One run of the package's own runner -> {code, failed} (failed undefined when it ended without a result). */
function runPackage(root, files, more = []) {
	const out = join(mkdtempSync(join(tmpdir(), "package-tests-")), "result.json");
	const code = spawnSync(process.execPath, ["scripts/test.mjs", ...files, "--browser", ...more, "--result", out], { cwd: root, stdio: "inherit" }).status ?? 1;
	try { return { code, failed: JSON.parse(readFileSync(out, "utf8")).failed }; } catch { return { code }; }
}
const pinned = text => JSON.parse(text).devDependencies[PI];
function onNewPi(root, phi, base, files, more) {
	const to = pinned(readFileSync(join(phi, "package.json"), "utf8")), from = pinned(execFileSync("git", ["show", `${base}:package.json`], { cwd: phi, encoding: "utf8" }));
	process.env.PATH = `${join(root, "node_modules/.bin")}:${process.env.PATH}`; // some nightly files start `pi`
	usePi(root, phi, to);
	const seen = process.env.PHI_SKIPS_FILE = join(mkdtempSync(join(tmpdir(), "package-skips-")), "tests.jsonl");
	const { code, failed = [] } = runPackage(root, files, more);
	delete process.env.PHI_SKIPS_FILE;
	const lines = existsSync(seen) ? skipLines(readFileSync(seen, "utf8"), root) : ["which tests skipped themselves is not known: the runner wrote no list"];
	console.log(lines.length ? lines.join("\n") : "no test skipped itself");
	if (!code) return 0;
	let still;
	if (failed.length) try {
		sh("npm", ["install", "--no-save", "--ignore-scripts", "--no-audit", "--no-fund", ...["pi-ai", "pi-coding-agent", "pi-tui", "pi-agent-core"].map(p => `@earendil-works/${p}@${from}`)], phi);
		usePi(root, phi, from);
		still = runPackage(root, failed).failed;
	} catch (e) { console.log(String(e.message ?? e)); }
	console.log(`::error title=new Pi::${piVerdict({ to, from, failed, still })}`);
	return code;
}

if (import.meta.main) {
	const args = process.argv.slice(2), val = k => args.includes(k) ? args[args.indexOf(k) + 1] : undefined;
	const root = resolve(args[0]), read = f => readFileSync(join(root, f), "utf8"), newPi = args.includes("--new-pi");
	const tests = runnable(root, { newPi, mac: args.includes("--mac") });
	const paths = git(["diff", "--name-only", val("--base")]), reached = packageTests(root, paths, tests), both = alwaysRun(root, paths, tests);
	const files = tests.filter(t => reached.includes(t) || both.includes(t)), more = files.length - reached.length;
	// CI: what to install before the run.
	if (args.includes("--count")) { console.log(`files=${files.length}\nbrowser=${files.filter(f => /playwright|helpers\/(ui-net|browser)\.mjs|chromium\./.test(read(f))).length}`); process.exit(0); }
	console.log(`package tests: ${files.length} of ${tests.length} files${more ? `, ${more} of them only for their @both mark` : ""}`);
	if (!files.length) process.exit(0);
	const shard = val("--shard") ? ["--shard", val("--shard")] : [];
	process.exit(newPi ? onNewPi(root, process.cwd(), val("--base"), files, shard) : runPackage(root, files, shard).code);
}
