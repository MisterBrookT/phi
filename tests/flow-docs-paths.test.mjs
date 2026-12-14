// @area tools @speed commit
// @passes-on-base open source (2026-12-14): Kaji moved to its own repo / synthetic fixture name; the rule is unchanged
// brook 2026-12-10 (text-to-checks): "Add one test that every path, script or npm command named in an AGENTS.md or doc
// exists, so the docs can't rot." Scans AGENTS.md files, docs/**/*.md and plugins/**/README.md for backticked repo
// paths (plugins/, scripts/, tests/, docs/, apps/, spec/, .github/, packages/) and `npm run <x>` commands.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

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
	...walk(join(root, "plugins")).filter(f => f.endsWith("README.md"))].filter(existsSync);

const TOP = /^(plugins|scripts|tests|docs|apps|spec|\.github|packages)\//;
const named = text => {
	const paths = [], npm = [];
	for (const [, raw] of text.matchAll(/`([^`\n]+)`/g)) {
		for (const tok of raw.split(/[\s,()]+/)) {
			const t = tok.replace(/:\d+(-\d+)?$/, "").replace(/[.;:]$/, "");
			if (TOP.test(t) && !/[<>*{}$…]/.test(t)) paths.push(t);
		}
		const m = raw.match(/^npm run ([\w:-]+)/);
		if (m) npm.push(m[1]);
	}
	return { paths, npm };
};

test("every repo path and npm script named in AGENTS.md, docs/ and plugin READMEs exists", () => {
	const scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts;
	const bad = [];
	for (const f of docFiles()) {
		const { paths, npm } = named(readFileSync(f, "utf8"));
		for (const p of paths) if (!existsSync(join(root, p))) bad.push(`${relative(root, f)}: ${p}`);
		for (const s of npm) if (!(s in scripts)) bad.push(`${relative(root, f)}: npm run ${s}`);
	}
	assert.deepEqual(bad, []);
});
