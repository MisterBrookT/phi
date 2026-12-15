#!/usr/bin/env node
// brook 2026-12-10 (repo split follow-up): "phi-personal checks: reuse the base's lint (eslint config), knip, type baseline
// and file-size checks by importing them from the pinned base, so there's one source, not copies." The code of the four
// checks lives here; the base's tests (flow-eslint, flow-knip, flow-types, file-size) and a package (phi-personal, which
// runs this file from its pinned base) call the same functions on their own repo dir and baseline files:
//   eslint     eslint.config.mjs of the repo (a package re-exports the base's), its eslint-suppressions.json
//   file-size  tests/file-size-baseline.json (scripts/file-size.mjs, counted by the base's max-lines rule)
//   knip       the repo's knip.json, tests/knip-baseline.json
//   types      the repo's tsconfig.json (a package extends the base's), tests/types-baseline.json
// Only the repo's own files count: a package's linked base folders (symlinks into .base or a release) are skipped.
//   eslint-typed  eslint.typed.config.mjs (PR gate only, not in the default four)
//   node scripts/checks.mjs [--dir <repo>] [eslint|eslint-typed|file-size|knip|types ...]   default: cwd, the four
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The repo's tracked JS/TS files (no symlinks: the linked base is not the repo's own). */
export function ownFiles(dir) {
	const out = execFileSync("git", ["ls-files", "-s", "--", "*.ts", "*.mjs", "*.js"], { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 });
	return out.split("\n").filter(l => l && !l.startsWith("120000")).map(l => l.split("\t")[1]).filter(f => existsSync(join(dir, f)));
}

/** A package's file from the repo's node_modules (or the nearest one above it). */
const bin = (dir, pkg, file) => { for (let d = resolve(dir); ; d = dirname(d)) { const f = join(d, "node_modules", pkg, file); if (existsSync(f)) return f; if (d === dirname(d)) throw new Error(`${pkg} not installed in ${dir}`); } };

/** ESLint over the repo's own files with its config and suppressions. -> {ok, out}. */
export function eslintCheck(dir) {
	const r = spawnSync(process.execPath, [bin(dir, "eslint", "bin/eslint.js"), "--no-warn-ignored", "--cache", "--cache-location", "node_modules/.cache/eslint/", ...ownFiles(dir)], { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 });
	return { ok: r.status === 0, out: r.stdout + r.stderr };
}

/** Type-aware ESLint (the repo's eslint.typed.config.mjs: no-floating-promises, no-misused-promises,
 *  switch-exhaustiveness-check) over its own files. About twice the time of plain lint, so the PR gate runs it, not
 *  pre-commit, and it is not in the default list below. -> {ok, out}. */
export function eslintTypedCheck(dir) {
	const r = spawnSync(process.execPath, [bin(dir, "eslint", "bin/eslint.js"), "-c", "eslint.typed.config.mjs", "--no-warn-ignored", ...ownFiles(dir)], { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 });
	return { ok: r.status === 0, out: r.stdout + r.stderr };
}

/** knip JSON report -> sorted "kind file name" lines. */
export function findings(report) {
	const out = [];
	for (const issue of report.issues) for (const [kind, v] of Object.entries(issue)) {
		if (kind === "file" || !v) continue;
		for (const x of Array.isArray(v) ? v : Object.values(v)) out.push(`${kind} ${issue.file} ${Array.isArray(x) ? x.map(d => d.name).join("+") : x.name}`);
	}
	return [...new Set(out)].sort();
}

/** knip findings of the repo (its knip.json). */
export function knipFindings(dir) {
	const r = spawnSync(process.execPath, [bin(dir, "knip", "bin/knip.js"), "--reporter", "json", "--no-progress"], { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 });
	if (!r.stdout.trim().startsWith("{")) throw new Error(`knip: ${r.stderr || r.stdout}`);
	return findings(JSON.parse(r.stdout));
}

/** knip vs tests/knip-baseline.json -> {added, fixed}. */
export function knipCheck(dir) {
	const base = JSON.parse(readFileSync(join(dir, "tests/knip-baseline.json"), "utf8")).findings, now = knipFindings(dir);
	return { added: now.filter(f => !base.includes(f)), fixed: base.filter(f => !now.includes(f)) };
}

/** tsc -p <dir>: strict errors and every `any` written (AnyKeyword nodes) in the repo's own files. */
export function typeCounts(dir) {
	dir = resolve(dir);
	const ts = createRequire(join(dir, "package.json"))("typescript");
	const real = p => { try { return realpathSync(p); } catch { return p; } };
	const top = real(dir) + "/";
	const own = f => { const r = real(f); return r.startsWith(top) && !r.slice(top.length).startsWith(".base/") && !r.includes("/node_modules/"); };
	const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(join(dir, "tsconfig.json"), ts.sys.readFile).config, ts.sys, dir);
	const program = ts.createProgram(parsed.fileNames, parsed.options);
	const errors = ts.getPreEmitDiagnostics(program).filter(d => d.category === ts.DiagnosticCategory.Error && (!d.file || own(d.file.fileName)));
	let anys = 0;
	for (const sf of program.getSourceFiles()) {
		if (sf.isDeclarationFile || !own(sf.fileName)) continue;
		const walk = n => { if (n.kind === ts.SyntaxKind.AnyKeyword) anys++; ts.forEachChild(n, walk); };
		walk(sf);
	}
	const where = d => d.file ? `${real(d.file.fileName).slice(top.length)}:${d.file.getLineAndCharacterOfPosition(d.start).line + 1} ${ts.flattenDiagnosticMessageText(d.messageText, " ")}` : String(d.messageText);
	return { errors: errors.length, anys, list: errors.map(where) };
}

/** typeCounts vs tests/types-baseline.json -> problem lines (more, or fewer without lowering the baseline). */
export function typesCheck(dir) {
	const b = JSON.parse(readFileSync(join(dir, "tests/types-baseline.json"), "utf8")), now = typeCounts(dir), bad = [];
	if (now.errors > b.errors) bad.push(`tsc --strict: ${now.errors} errors, baseline ${b.errors}:\n${now.list.join("\n")}`);
	if (now.anys > b.anys) bad.push(`${now.anys} explicit any, baseline ${b.anys}: type the new code instead`);
	if (!bad.length && (now.errors < b.errors || now.anys < b.anys)) bad.push(`fewer now (${now.errors} errors, ${now.anys} any): lower tests/types-baseline.json to them`);
	return bad;
}

/** Run the named checks on dir. -> list of failures (empty = ok). */
export async function runChecks(dir, names = ["eslint", "file-size", "knip", "types"]) {
	const bad = [];
	for (const n of names) {
		if (n === "eslint") { const r = eslintCheck(dir); if (!r.ok) bad.push(`eslint:\n${r.out.trim()}`); }
		else if (n === "eslint-typed") { const r = eslintTypedCheck(dir); if (!r.ok) bad.push(`eslint-typed:\n${r.out.trim()}`); }
		else if (n === "file-size") { const { check } = await import("./file-size.mjs"); bad.push(...(await check(undefined, dir)).map(x => `file-size: ${x}`)); }
		else if (n === "knip") { const { added, fixed } = knipCheck(dir); if (added.length) bad.push(`knip: new dead code (remove it, or add a real entry point to knip.json):\n${added.join("\n")}`); if (fixed.length) bad.push(`knip: fixed, delete from tests/knip-baseline.json:\n${fixed.join("\n")}`); }
		else if (n === "types") bad.push(...typesCheck(dir).map(x => `types: ${x}`));
		else throw new Error(`unknown check ${n}`);
	}
	return bad;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const a = process.argv.slice(2), di = a.indexOf("--dir");
	const dir = resolve(di >= 0 ? a.splice(di, 2)[1] : process.cwd());
	const bad = await runChecks(dir, a.length ? a : undefined);
	for (const b of bad) console.error(b);
	console.log(`[checks] ${bad.length ? `${bad.length} failed` : "ok"} in ${dir}`);
	process.exit(bad.length ? 1 : 0);
}
