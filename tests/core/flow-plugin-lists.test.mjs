// @area tools @speed commit
// brook 2026-12-10 (repo split, final step): "Remove the personal plugins from the phi repo ... so the base repo has no
// reference to personal plugins." Rule: every plugins/<dir> here is a base plugin Pi loads from this package
// (package.json pi.extensions) or core/state; personal plugins live in phi-personal, found at run time (core/installed.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

test("every plugin directory is loaded from this package's pi.extensions (or is core/state)", () => {
	const root = new URL("../../", import.meta.url);
	const dirs = readdirSync(new URL("plugins/", root), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
	const listed = new Set(JSON.parse(readFileSync(new URL("package.json", root), "utf8")).pi.extensions.map(e => e.split("/")[2]));
	assert.deepEqual(dirs.filter(d => !listed.has(d) && d !== "core"), []);
});
