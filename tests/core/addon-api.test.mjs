// @area tools @speed commit
// 2026-12-30: an add-on's data is read and written through the functions it lists, so it may move the data. Rules: none listed =
// phi's own way; listed = only theirs, with no home handed on but a test's; listed and broken is an error, never phi's own way.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../helpers/temp-dir.mjs";

const tmp = tempDir("phi-addon-api-"), home = join(tmp, "phi"); mkdirSync(home);
process.env.PHI_HOME = home;
const pkg = (name, api, files) => {
	const root = join(tmp, name); mkdirSync(root);
	writeFileSync(join(root, "package.json"), JSON.stringify({ name, type: "module", pixInterface: { version: 1, ...(api ? { api } : {}) } }));
	for (const [p, src] of Object.entries(files)) { mkdirSync(join(root, "plugins", p), { recursive: true }); writeFileSync(join(root, "plugins", p, "api.ts"), src); }
	return root;
};
const addon = pkg("theirs", { session: ["sessionParents", "updateSessionParents"], "fast-mode": ["fastFallbacks", "setFastFallbacks"], broken: ["gone"] }, {
	session: `const g = globalThis as any; g.__links = { parents: { a: "b" }, times: { a: 1 } }; g.__homes = [];
export const sessionParents = (home?: string) => { g.__homes.push(home); return g.__links; };
export const updateSessionParents = (fn: any, home?: string) => { g.__homes.push(home); g.__links = fn(g.__links) ?? g.__links; return g.__links; };\n`,
	"fast-mode": `const g = globalThis as any; g.__fast = ["x/1"]; export const fastFallbacks = () => g.__fast; export const setFastFallbacks = (k: string[]) => { g.__fast = k; };\n`,
	broken: "export const other = 1;\n",
});
process.env.PHI_PACKAGES = addon;
const { addonApi } = await import("../../plugins/core/addon-api.ts");
const { kvGet, kvSet } = await import("../../plugins/core/phidb.ts");
const { sessionParents, updateSessionParents } = await import("../../plugins/remote/hub/session-parents.ts");
const { recordFastModeFallback, clearFastModeFallbacks } = await import("../../plugins/core/fast-mode.ts");

test("not listed, or not all of them = none; listed but not there is an error", () => {
	assert.equal(addonApi("session", ["sessionParents"], [pkg("older", undefined, { session: "export const sessionParents = 1;\n" })]), undefined);
	assert.equal(addonApi("session", ["sessionParents", "more"], [addon]), undefined);
	assert.equal(addonApi("history", ["searchText"], [addon]), undefined);
	assert.throws(() => addonApi("broken", ["gone"], [addon]), /no such function/);
});

test("with the functions, phi.db is neither read nor written; only a test's home is handed on", () => {
	kvSet("session-parents", { a: "old" }); kvSet("fast-fallbacks", ["old/1"]);
	assert.deepEqual(sessionParents(home).parents, { a: "b" });
	updateSessionParents(is => ({ parents: { ...is.parents, c: "" }, times: is.times }), join(tmp, "other"));
	assert.deepEqual(sessionParents().parents, { a: "b", c: "" });
	assert.deepEqual(globalThis.__homes, [undefined, join(tmp, "other"), undefined]);
	recordFastModeFallback({ provider: "y", id: "2" }); assert.deepEqual(globalThis.__fast, ["x/1", "y/2"]);
	clearFastModeFallbacks(); assert.deepEqual(globalThis.__fast, []);
	assert.deepEqual([kvGet("session-parents", null), kvGet("fast-fallbacks", null)], [{ a: "old" }, ["old/1"]]);
});
