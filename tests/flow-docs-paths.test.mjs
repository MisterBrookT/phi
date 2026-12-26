// @area tools @speed commit
// @passes-on-base open source (2026-12-14): Kaji moved to its own repo / synthetic fixture name; the rule is unchanged
// brook 2026-12-10 (text-to-checks): "Add one test that every path, script or npm command named in an AGENTS.md or doc
// exists, so the docs can't rot." Scans AGENTS.md files, docs/**/*.md and plugins/**/README.md for backticked repo
// paths (plugins/, scripts/, tests/, docs/, apps/, spec/, .github/, packages/) and `npm run <x>` commands.
// brook 2026-12-15 (audit-docs): "Replace agent-facing prose with executable checks." Also the root README.md and every
// folder README.md (scripts/, spec/, state/, tests/, apps/, ios-ui-tests/); a backticked glob must match a file; a
// relative markdown link must resolve (README.md and docs/ linked a removed docs/method/foryou.md).
// Bug behind it: 4 plugin READMEs named test globs that matched nothing (audit 2026-12-15).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, dirname, join, relative } from "node:path";

const root = join(import.meta.dirname, "..");
const SKIP = new Set(["node_modules", ".git", "backend"]); // plugins/subagents/backend is the owned upstream copy, its own docs
const walk = (d, out = []) => {
	for (const f of readdirSync(d)) {
		const p = join(d, f);
		if (statSync(p).isDirectory()) { if (!SKIP.has(f)) walk(p, out); } else if (f.endsWith(".md")) out.push(p);
	}
	return out;
};
const docFiles = () => [join(root, "AGENTS.md"), ...walk(join(root, "docs")).filter(f => !f.endsWith("decisions.md")), // dated entries are never edited
	join(root, "README.md"),
	...["plugins", "scripts", "spec", "state", "tests", "apps", "ios-ui-tests"].flatMap(d => walk(join(root, d)).filter(f => f.endsWith("README.md")))]
	.filter(existsSync);

const TOP = /^(plugins|scripts|tests|docs|apps|spec|\.github|packages)\//;
const named = text => {
	const paths = [], npm = [], globs = [];
	for (const [, raw] of text.matchAll(/`([^`\n]+)`/g)) {
		for (const tok of raw.split(/[\s,()]+/)) {
			const t = tok.replace(/:\d+(-\d+)?$/, "").replace(/[.;:]$/, "");
			if (TOP.test(t) && !/[<>*{}$…]/.test(t)) paths.push(t);
			else if (TOP.test(t) && /\*/.test(t) && !/[<>{}$…]/.test(t)) globs.push(t);
		}
		const m = raw.match(/^npm run ([\w:-]+)/);
		if (m) npm.push(m[1]);
	}
	return { paths, npm, globs };
};

test("every repo path and npm script named in AGENTS.md, docs/ and plugin READMEs exists", () => {
	const scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts;
	const bad = [];
	for (const f of docFiles()) {
		const { paths, npm, globs } = named(readFileSync(f, "utf8"));
		for (const p of paths) if (!existsSync(join(root, p))) bad.push(`${relative(root, f)}: ${p}`);
		for (const g of globs) if (!globSync(g, { cwd: root }).length) bad.push(`${relative(root, f)}: ${g} (matches nothing)`);
		for (const s of npm) if (!(s in scripts)) bad.push(`${relative(root, f)}: npm run ${s}`);
	}
	assert.deepEqual(bad, []);
});

// tools 2026-12-26: scripts/README.md and plugins/core/README.md named six files that had moved or gone, by file name only.
test("every source file named without a folder in those docs exists somewhere in the repo", () => {
	const names = new Set(execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").map(f => basename(f)));
	names.add("hub.ts").add("net.sh"); // an add-on plugin's file (docs/architecture.md), and mlschedule's
	const bad = [];
	for (const f of docFiles()) for (const [, name] of readFileSync(f, "utf8").matchAll(/`([\w.-]+\.(?:mjs|ts|sh|rs|swift))(?=[`\s:])/g))
		if (!names.has(name)) bad.push(`${relative(root, f)}: ${name}`);
	assert.deepEqual(bad, []);
});

test("every relative markdown link in those docs resolves", () => {
	const bad = [];
	for (const f of docFiles()) {
		const text = readFileSync(f, "utf8").replace(/```[\s\S]*?```/g, "");
		for (const [, link] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
			if (/^([a-z]+:|#)/.test(link)) continue;
			if (!existsSync(join(dirname(f), decodeURI(link.split("#")[0])))) bad.push(`${relative(root, f)}: ${link}`);
		}
	}
	assert.deepEqual(bad, []);
});
