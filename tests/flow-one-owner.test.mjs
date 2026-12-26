// @area tools @speed commit
// brook 11-10: "make our whole repo easy to diagnose and fix; each part clear." Every data file has one owner:
// the single source file under plugins/ that writes it (writeFileSync/appendFileSync/renameSync and async writeFile/
// appendFile/rename). Other code calls the owner's function. tests/one-owner.json names the owner of each data file
// (same-named files are told apart by a directory hint); a second writer fails here unless it is allowlisted with a reason.
// @passes-on-base Track calls to the new atomic config writer; the previous direct writes already passed ownership checks.
// Bug behind it: the 4u inbox had two writers, and migrateFlat rewrote the file (384da714).
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dirname, "../");
const map = JSON.parse(readFileSync(join(import.meta.dirname, "one-owner.json"), "utf8"));

function walk(dir, out = []) {
	for (const f of readdirSync(dir)) {
		if (f === "node_modules") continue;
		const p = join(dir, f);
		if (statSync(p).isDirectory()) walk(p, out); else if (p.endsWith(".ts")) out.push(p);
	}
	return out;
}

const WRITE = /\b(writeFileSync|appendFileSync|renameSync|writeFile|appendFile|rename)\(/;
const NAME = /["'`/]([\w.-]+\.jsonl?)["'`]/g;

/** The first argument of a call starting at `i` (just after the opening paren). */
const firstArg = (s, i) => { let d = 0; for (let j = i; j < s.length; j++) { const c = s[j]; if ("([{".includes(c)) d++; else if (")]}".includes(c)) { if (!d) return s.slice(i, j); d--; } else if ((c === "," || c === ";" || c === "\n") && !d) return s.slice(i, j); } return s.slice(i); };
const SKIP = new Set(["JSON", "join", "dirname", "homedir", "process", "env", "Date", "String", "new", "paths", "P", "dir", "root", "now", "d", "o", "opts", "options"]);

/** Drop sub-expressions that read rather than name a target: readFileSync(...), existsSync(...), JSON.*(...). */
const stripReads = t => { let out = t; for (;;) { const m = /\b(readFileSync|existsSync|statSync|JSON\.parse|JSON\.stringify)\(/.exec(out); if (!m) return out; const a = m.index + m[0].length; let d = 0, j = a; for (; j < out.length; j++) { if (out[j] === "(") d++; else if (out[j] === ")") { if (!d) break; d--; } } out = out.slice(0, m.index) + out.slice(j + 1); } };

/** Data file names one source file writes: literals in a write's target argument, followed through local bindings. */
export function writtenNames(src) {
	const code = src.split("\n").map(l => /^\s*(\/\/|\*|\/\*)/.test(l) ? "" : l.replace(/\s\/\/ .*$/, "")).join("\n");
	// The binding of `id` nearest before `pos` (a rough stand-in for scope), else a top-level function or arrow.
	const bound = (id, pos) => {
		const hits = [];
		for (const m of code.matchAll(new RegExp(`(?:\\b(?:const|let|var)\\s+|,\\s*|[(,{]\\s*)${id}(?:\\s*:\\s*[\\w<>\\[\\]|? ]+)?\\s*=(?![=>])\\s*`, "g")))
			hits.push({ at: m.index, text: firstArg(code, m.index + m[0].length) });
		for (const m of code.matchAll(new RegExp(`function\\s+${id}\\s*\\([^)]*\\)[^{]*\\{[\\s\\S]*?\\breturn\\s+`, "g")))
			hits.push({ at: -1, text: firstArg(code, m.index + m[0].length) });
		const before = hits.filter(h => h.at >= 0 && h.at < pos).at(-1) ?? hits.find(h => h.at === -1) ?? hits[0];
		if (!before) return [];
		// an arrow function: its body
		const arrow = /^(?:async\s*)?\([^)]*\)\s*(?::\s*[^=]+)?=>\s*/.exec(before.text);
		return [{ at: before.at, text: arrow ? before.text.slice(arrow[0].length) : before.text }];
	};
	const names = new Set();
	for (const m of code.matchAll(/\b(writeFileSync|appendFileSync|renameSync|writeFile|appendFile|rename|writeConfigFile)\(/g)) {
		const start = m.index + m[0].length, args = [{ at: m.index, text: firstArg(code, start) }];
		if (/rename/.test(m[1])) args.push({ at: m.index, text: firstArg(code, start + args[0].text.length + 1) });
		const seen = new Set(), queue = [...args];
		while (queue.length) {
			const { at, text: t } = queue.shift();
			const u = stripReads(t);
			for (const n of u.matchAll(NAME)) names.add(n[1]);
			for (const k of u.replace(/\.\w+/g, "").replace(/(["'`]).*?\1/g, "").matchAll(/\b([A-Za-z_$][\w$]*)\b/g)) if (!SKIP.has(k[1]) && !seen.has(k[1])) { seen.add(k[1]); queue.push(...bound(k[1], at < 0 ? code.length : at)); }
		}
	}
	return [...names];
}

/** Which map entry a name written by `file` (with source `src`) refers to: the entry whose dir hint the file names. */
const entryKey = (name, src) => {
	const cands = Object.keys(map.owners).filter(k => k.split("/").at(-1) === name);
	if (cands.length <= 1) return cands[0] ?? name;
	// a hint matches when every directory segment of the key appears as a quoted word in the source
	const has = seg => new RegExp(`["'/]${seg}["'/]`).test(src);
	return cands.find(k => k.includes("/") && k.split("/").slice(0, -1).every(has)) ?? cands.find(k => !k.includes("/")) ?? name;
};

export const writers = new Map();
for (const p of walk(join(root, "plugins"))) {
	const src = readFileSync(p, "utf8"), rel = relative(root, p);
	for (const n of writtenNames(src)) { const k = entryKey(n, src); writers.set(k, [...(writers.get(k) ?? []), rel]); }
}

test("each data file has one writer: its owner in tests/one-owner.json (or an allowlisted second writer)", () => {
	const bad = [];
	for (const [k, files] of writers) {
		const owner = map.owners[k], allowed = Object.keys(map.allow?.[k] ?? {});
		const extra = files.filter(f => f !== owner && !allowed.includes(f));
		if (files.length > 1 && extra.length) bad.push(`${k}: written by ${files.join(", ")}; owner ${owner ?? "(none in tests/one-owner.json)"}`);
	}
	assert.deepEqual(bad, [], "a second writer: call the owner's function, or allowlist it with a one-line reason");
});

test("the map names real files that still write their data file", () => {
	for (const [k, owner] of Object.entries(map.owners)) assert.ok(writers.get(k)?.includes(owner), `${k}: ${owner} no longer writes it; fix tests/one-owner.json`);
	for (const [k, files] of Object.entries(map.allow ?? {})) for (const [f, why] of Object.entries(files)) {
		assert.ok(why.length > 10, `${k} ${f}: give a reason`);
		assert.ok(writers.get(k)?.includes(f), `${k}: allowlisted ${f} no longer writes it; drop the entry`);
	}
});

test("the scanner sees writes through local bindings", () => {
	assert.deepEqual(writtenNames(`const file = (d) => join(d, "a.json");\nconst w = () => { const f = file(), t = f + ".tmp"; writeFileSync(t, "x"); renameSync(t, f); };`), ["a.json"]);
	assert.deepEqual(writtenNames(`// writeFileSync("c.json")\nconst x = readFileSync("b.json");`), []);
});
