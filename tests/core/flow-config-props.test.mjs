// @area tools @speed commit
// @passes-on-base invariant check of the strict config (12-07 schema); no behaviour change
// brook 2026-12-10 (invariants report #10): "unknown or wrong key refused, running session keeps last good". Properties
// over the real schema and defaults (plugins/core/config-schema.ts, config-defaults.json):
//  C1 the defaults, and any subset of their keys, parse (a `complete` object, e.g. routing, is given whole or not at all);
//  C2 adding an unknown key anywhere in an object is refused, naming that key's path; where plugins add keys it is kept and reported;
//  C3 retyping any leaf (a value of another JSON type) is refused, naming that leaf's path (or a parent of it).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, fc } from "../helpers/props.mjs";
process.env.PHI_HOME = mkdtempSync(join(tmpdir(), "phi-config-props-"));
const C = await import("../../plugins/core/config.ts");
const S = await import("../../plugins/core/config-schema.ts");
const { unknownKeys } = await import("../../plugins/core/config-nodes.ts");

const defaults = C.configDefaults();
/** Object paths in the defaults that the schema checks key by key (not opaque units, not list items). */
const objectPaths = (n = S.SCHEMA, path = []) => n.t !== "obj" || n.unit ? [] : [path, ...Object.entries(n.fields).flatMap(([k, f]) => objectPaths(f, [...path, k]))];
const leafPaths = S.leaves().map(l => l.path.split("."));
/** Smallest units a file may give alone: a leaf, or the outermost `complete` object around it. */
const units = (n = S.SCHEMA, path = []) => n.t !== "obj" || n.unit || n.complete ? [path] : Object.entries(n.fields).flatMap(([k, f]) => units(f, [...path, k]));
const set = (o, path, v) => { const c = structuredClone(o); let x = c; for (const k of path.slice(0, -1)) x = x[k] ??= {}; x[path.at(-1)] = v; return c; };
const get = (o, path) => path.reduce((x, k) => x?.[k], o);
const named = (e, path) => new RegExp(`^config\\.json ${path.join("\\.").replace(/[[\]]/g, "\\$&")}`).test(e.message);
const OTHER = { string: [7, true, null, []], number: ["x", true, null, {}], boolean: ["x", 1, null, []], object: ["x", 1, true, null] };
const typeOf = v => Array.isArray(v) ? "object" : v === null ? "object" : typeof v;

test("C1 defaults and any subset of their leaves parse", () => {
	assert.deepEqual(C.parseConfig({}), defaults);
	check(fc.property(fc.subarray(units()), ps => {
		let raw = {}; for (const p of ps) { const v = get(defaults, p); if (v !== undefined) raw = set(raw, p, v); }
		C.parseConfig(raw);
	}), 200);
});

// release too (2026-12-25): its waits were removed, and a config written before that must not stop phi.
test("only the top level, knobs, models and release take a key nobody knows", () => {
	const node = path => path.reduce((n, p) => n.fields[p], S.SCHEMA);
	assert.deepEqual(objectPaths().filter(p => node(p).open).map(p => p.join(".")), ["", "knobs", "models", "release"]);
});

test("C2 an unknown key is refused with its path, or kept and reported where plugins add keys", () => {
	check(fc.property(fc.constantFrom(...objectPaths()), fc.stringMatching(/^[a-z][a-zA-Z]{0,8}$/), fc.jsonValue(), (path, k, v) => {
		const node = path.reduce((n, p) => n.fields[p], S.SCHEMA);
		fc.pre(!(k in node.fields));
		const raw = set(structuredClone(defaults), [...path, k], v);
		if (node.open) { assert.deepEqual(get(C.parseConfig(raw), [...path, k]), v); assert.deepEqual(unknownKeys(S.SCHEMA, raw), [[...path, k].join(".")]); return; }
		assert.throws(() => C.parseConfig(raw), e => named(e, [...path, k]) && /unknown key/.test(e.message));
	}), 300);
});

test("C3 a leaf of the wrong type is refused, naming it", () => {
	const typed = leafPaths.filter(p => get(defaults, p) !== undefined);
	check(fc.property(fc.constantFrom(...typed), fc.nat(3), (path, i) => {
		const bad = OTHER[typeOf(get(defaults, path))][i];
		assert.throws(() => C.parseConfig(set(defaults, path, bad)), e => e.message.startsWith(`config.json ${path.join(".")}`), `${path.join(".")} = ${JSON.stringify(bad)}`);
	}), 300);
});
