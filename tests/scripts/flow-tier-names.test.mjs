// @area tools @speed commit
// brook 2026-12-08: "test tiers and runs share one set of names: commit / pr / nightly ... Total rename: tier "ci" -> "pr",
// night -> nightly, layers -> runs ... No old names left. Add a check (a test) that fails if the old tier names reappear."
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");
const C = "c" + "i", N = "nig" + "ht", L = "Lay" + "ers"; // split so this file does not match itself
const OLD = [
	`@speed (${C}|${N})\\b`, `--tier (${C}|${N})\\b`, `\\b(${C}|${N}) tier\\b`, `\\btier (${C}|${N})\\b`, `\\b(${C}|${N})-tier\\b`,
	`\\b(${C}|${N})Ms\\b`, `\\b${C}P90\\b`, `^## ${L}`, `\\| ${L.slice(0, -1)} \\|`,
];

test("the old tier names (ci, night, layers) do not come back in code, tests, docs or CI", () => {
	let out = "";
	try {
		out = execFileSync("git", ["grep", "-nIP", OLD.map(p => `(${p})`).join("|"), "--", "scripts", "tests", "docs", "AGENTS.md", "README.md", ".github", "package.json", ":!**/CHANGELOG.md"], { cwd: root, encoding: "utf8" });
	} catch (e) { if (e.status !== 1) throw e; }
	assert.equal(out.trim(), "", `old tier names:\n${out}`);
});
