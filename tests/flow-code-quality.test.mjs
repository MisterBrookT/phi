// @area tools @speed commit
// brook 2026-11-30: "align phi tests with hub skills/code/testing.md": every rule in docs/code_quality.md names the
// incident that made it (or says `manual (review)`), and every check file the doc names exists (the meta-test).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const doc = readFileSync(join(root, "docs/code_quality.md"), "utf8");

test("the rules table has a Why (incident) column, filled on every row", () => {
	const rules = doc.split("## Rules")[1].split("\n## ")[0].split("\n").filter(l => l.startsWith("|"));
	assert.match(rules[0], /\|\s*Rule\s*\|\s*Why \(incident\)\s*\|\s*Check\s*\|/);
	for (const row of rules.slice(2)) {
		const cells = row.split("|").slice(1, -1).map(c => c.trim());
		assert.equal(cells.length, 3, row);
		assert.ok(cells[1] && cells[2], `empty cell: ${row}`);
	}
});

test("every file the doc names as a check exists", () => {
	const paths = [...doc.matchAll(/`([^`\s]+\.(?:mjs|ts|json|yml|md|plist))`/g)].map(m => m[1]).filter(p => p.includes("/") && !p.includes("<") && !p.startsWith("~"));
	assert.ok(paths.length >= 10, `found only ${paths.length} paths`);
	assert.deepEqual(paths.filter(p => !existsSync(join(root, p))), []);
});

test("the Runs table names the three runs of testing.md, and the deploy checks", () => {
	for (const r of ["commit", "pr", "nightly"]) assert.match(doc, new RegExp(`\\|\\s*${r}\\s*\\|`), r);
	assert.match(doc, /Deploy checks \(no tiers\): release/);
	assert.match(doc, /skills\/code\/testing\.md/, "links hub testing.md");
});
