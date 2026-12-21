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
//   boundaries  the repo's .dependency-cruiser.cjs, tests/boundary-baseline.json (a repo without that file has none)
//   node scripts/checks.mjs [--dir <repo>] [--changed] [eslint|eslint-typed|file-size|knip|types|boundaries ...]   default: cwd, the five
// brook 2026-12-21 (dev-loop): `--changed` (a package's `npm run check` and pre-commit) scopes the per-file checks (eslint,
// file-size) to the files changed vs the merge base with origin/main (uncommitted and untracked included); knip and types
// read the whole repo, so they stay whole but reuse a cache in node_modules/.cache (knip --cache, tsc incremental). CI runs
// without --changed and without a cache: the same verdict, from scratch.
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

/** The repo's own JS/TS files changed vs the merge base with origin/main, uncommitted and untracked included. */
export function changedFiles(dir) {
	const git = a => execFileSync("git", a, { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 }).split("\n").filter(Boolean);
	const base = git(["merge-base", "origin/main", "HEAD"])[0], own = new Set(ownFiles(dir));
	return [...new Set([...git(["diff", "--name-only", base]), ...git(["ls-files", "--others", "--exclude-standard"])])].filter(f => own.has(f) || (/\.(ts|mjs|js)$/.test(f) && existsSync(join(dir, f))));
}

/** ESLint over the repo's own files (or `files`) with its config and suppressions. -> {ok, out}. */
export function eslintCheck(dir, files = ownFiles(dir)) {
	if (!files.length) return { ok: true, out: "" };
	const r = spawnSync(process.execPath, [bin(dir, "eslint", "bin/eslint.js"), "--no-warn-ignored", "--cache", "--cache-location", "node_modules/.cache/eslint/", ...files], { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 });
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

/** knip findings of the repo (its knip.json); `cache` reuses node_modules/.cache/knip (local runs). */
export function knipFindings(dir, { cache = false } = {}) {
	const r = spawnSync(process.execPath, [bin(dir, "knip", "bin/knip.js"), "--reporter", "json", "--no-progress", ...(cache ? ["--cache", "--cache-location", "node_modules/.cache/knip"] : [])], { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 });
	if (!r.stdout.trim().startsWith("{")) throw new Error(`knip: ${r.stderr || r.stdout}`);
	return findings(JSON.parse(r.stdout));
}

/** knip vs tests/knip-baseline.json -> {added, fixed}. */
export function knipCheck(dir, opts) {
	const base = JSON.parse(readFileSync(join(dir, "tests/knip-baseline.json"), "utf8")).findings, now = knipFindings(dir, opts);
	return { added: now.filter(f => !base.includes(f)), fixed: base.filter(f => !now.includes(f)) };
}

/** tsc -p <dir>: strict errors and every `any` written (AnyKeyword nodes) in the repo's own files. `incremental` keeps
 *  tsc's build info in node_modules/.cache (local runs; ~19 s -> ~11 s on phi-personal). */
export function typeCounts(dir, { incremental = false } = {}) {
	dir = resolve(dir);
	const ts = createRequire(join(dir, "package.json"))("typescript");
	const real = p => { try { return realpathSync(p); } catch { return p; } };
	const top = real(dir) + "/";
	const own = f => { const r = real(f); return r.startsWith(top) && !r.slice(top.length).startsWith(".base/") && !r.includes("/node_modules/"); };
	const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(join(dir, "tsconfig.json"), ts.sys.readFile).config, ts.sys, dir);
	let program, diags;
	if (incremental) {
		const options = { ...parsed.options, incremental: true, noEmit: true, tsBuildInfoFile: join(dir, "node_modules/.cache/phi-types.tsbuildinfo") };
		const b = ts.createIncrementalProgram({ rootNames: parsed.fileNames, options, host: ts.createIncrementalCompilerHost(options) });
		program = b.getProgram();
		diags = [...b.getConfigFileParsingDiagnostics(), ...b.getOptionsDiagnostics(), ...b.getSyntacticDiagnostics(), ...b.getGlobalDiagnostics(), ...b.getSemanticDiagnostics()];
		b.emit(); // noEmit: writes only the build info
	} else { program = ts.createProgram(parsed.fileNames, parsed.options); diags = ts.getPreEmitDiagnostics(program); }
	const errors = diags.filter(d => d.category === ts.DiagnosticCategory.Error && (!d.file || own(d.file.fileName)));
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
export function typesCheck(dir, opts) {
	const b = JSON.parse(readFileSync(join(dir, "tests/types-baseline.json"), "utf8")), now = typeCounts(dir, opts), bad = [];
	if (now.errors > b.errors) bad.push(`tsc --strict: ${now.errors} errors, baseline ${b.errors}:\n${now.list.join("\n")}`);
	if (now.anys > b.anys) bad.push(`${now.anys} explicit any, baseline ${b.anys}: type the new code instead`);
	if (!bad.length && (now.errors < b.errors || now.anys < b.anys)) bad.push(`fewer now (${now.errors} errors, ${now.anys} any): lower tests/types-baseline.json to them`);
	return bad;
}

// tools 2026-12-21: nothing inside plugins/remote was checked, so its folders grew imports both ways and import cycles.
// Rule: the findings of the rules named in tests/boundary-baseline.json (remote-direction, no-circular) are listed there
// and the list only shrinks: a new finding fails, and so does a fixed one still listed.
/** dependency-cruiser's JSON result of the repo's plugins (its .dependency-cruiser.cjs). */
export function cruise(dir) {
	const r = spawnSync(process.execPath, [bin(dir, "dependency-cruiser", "bin/dependency-cruiser.mjs"), "plugins", "--config", ".dependency-cruiser.cjs", "--output-type", "json"], { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 });
	if (!r.stdout.trim().startsWith("{")) throw new Error(`dependency-cruiser: ${r.stderr || r.stdout}`);
	return JSON.parse(r.stdout);
}
/** A cruise result -> sorted "rule: from -> to" lines for `rules`; a cycle starts at its first file by name, so it has one line. */
export function boundaryFindings(graph, rules) {
	const line = v => {
		if (!v.cycle?.length) return `${v.from} -> ${v.to}`;
		const names = v.cycle.map(c => c.name ?? c), at = names.indexOf([...names].sort()[0]), turn = [...names.slice(at), ...names.slice(0, at)];
		return [...turn, turn[0]].join(" -> ");
	};
	return [...new Set(graph.summary.violations.filter(v => rules.includes(v.rule.name)).map(v => `${v.rule.name}: ${line(v)}`))].sort();
}
/** Boundary findings vs tests/boundary-baseline.json -> {added, fixed}; no baseline file = nothing to check. */
export function boundaryCheck(dir, graph = undefined) {
	const file = join(dir, "tests/boundary-baseline.json");
	if (!existsSync(file)) return { added: [], fixed: [] };
	const b = JSON.parse(readFileSync(file, "utf8")), now = boundaryFindings(graph ?? cruise(dir), b.rules);
	return { added: now.filter(x => !b.findings.includes(x)), fixed: b.findings.filter(x => !now.includes(x)) };
}

/** The changed files that tests/file-size-baseline.json lists (none: nothing for file-size to measure). */
export const baselined = (dir, files) => { try { const b = JSON.parse(readFileSync(join(dir, "tests/file-size-baseline.json"), "utf8")); return files.filter(f => f in b); } catch { return files; } };
/** One check -> its failure lines. `files` = the changed files (local) or undefined (all); `cache` = local caches. */
const CHECKS = {
	"eslint": (dir, files) => { const r = eslintCheck(dir, files); return r.ok ? [] : [`eslint:\n${r.out.trim()}`]; },
	"eslint-typed": dir => { const r = eslintTypedCheck(dir); return r.ok ? [] : [`eslint-typed:\n${r.out.trim()}`]; },
	// Only files in the baseline (over 500 lines) are measured; when no changed file is one, skip loading a second ESLint (~3.5 s).
	"file-size": async (dir, files) => { if (files && !baselined(dir, files).length) return []; const { check } = await import("./file-size.mjs"); return (await check(files, dir)).map(x => `file-size: ${x}`); },
	"knip": (dir, _f, cache) => { const { added, fixed } = knipCheck(dir, cache); return [...added.length ? [`knip: new dead code (remove it, or add a real entry point to knip.json):\n${added.join("\n")}`] : [], ...fixed.length ? [`knip: fixed, delete from tests/knip-baseline.json:\n${fixed.join("\n")}`] : []]; },
	"types": (dir, _f, cache) => typesCheck(dir, cache).map(x => `types: ${x}`),
	"boundaries": dir => { const { added, fixed } = boundaryCheck(dir); return [...added.length ? [`boundaries: new import across a boundary or new cycle (.dependency-cruiser.cjs):\n${added.join("\n")}`] : [], ...fixed.length ? [`boundaries: fixed, delete from tests/boundary-baseline.json:\n${fixed.join("\n")}`] : []]; },
};

/** Run the named checks on dir. `changed` = local mode (see the head). -> list of failures (empty = ok). */
/** brook 2026-12-21 (via tools): "npm run check under the same bar (<= 10 s)". knip and types read the whole repo (6 + 9 s
 *  on phi-personal even cached), so `--changed` (the local check) leaves them to CI, as phi's own check does; name them to
 *  run them here (`checks.mjs --changed knip types`). */
export const LOCAL = ["eslint", "file-size"];
export async function runChecks(dir, names = undefined, { changed = false } = {}) {
	names ??= changed ? LOCAL : ["eslint", "file-size", "knip", "types", "boundaries"];
	const bad = [], files = changed ? changedFiles(dir) : undefined, cache = { cache: changed, incremental: changed };
	for (const n of names) {
		if (!CHECKS[n]) throw new Error(`unknown check ${n}`);
		bad.push(...await CHECKS[n](dir, files, cache));
	}
	return bad;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const a = process.argv.slice(2), di = a.indexOf("--dir");
	const dir = resolve(di >= 0 ? a.splice(di, 2)[1] : process.cwd()), ci = a.indexOf("--changed");
	if (ci >= 0) a.splice(ci, 1);
	const t0 = Date.now(), bad = await runChecks(dir, a.length ? a : undefined, { changed: ci >= 0 });
	for (const b of bad) console.error(b);
	console.log(`[checks] ${bad.length ? `${bad.length} failed` : "ok"} in ${dir} (${((Date.now() - t0) / 1000).toFixed(1)} s${ci >= 0 ? ", changed files" : ""})${ci >= 0 && !a.length ? "; knip, types and boundaries left to CI (name them to run here)" : ""}`);
	process.exit(bad.length ? 1 : 0);
}
