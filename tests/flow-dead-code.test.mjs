// @area tools @speed commit
// @passes-on-base list-only edit: an export moved off the dead-code allow-list
// brook 2026-11-20: "remove exports used nowhere; drop `export` where only used in its own file; remove the
// re-export stubs by pointing importers at the real module; replace old names accountkit/usagekit/statekit".
// Rule: no re-export stubs; old kit names stay gone.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
// plugins/subagents/backend is vendored upstream code (brook 11-21); these Phi name rules skip them.
const grep = (re, ...paths) => { try { return execFileSync("rg", ["-n", "--glob", "!tests/flow-dead-code.test.mjs", "--glob", "!plugins/subagents/backend/**", re, ...paths], { cwd: root, encoding: "utf8" }).trim(); } catch { return ""; } };

// brook 12-01: unused exports and files are knip's job now (tests/flow-knip.test.mjs); this file keeps the two name
// rules knip cannot express.

// No re-export stubs: importers point at the module that defines the name.
test("plugins have no re-export stubs", () => {
	assert.equal(grep(`^export (\\*|\\{[^}]*\\}) from`, "plugins", "state"), "");
});

// Old kit names are gone from code comments, CLI usage text and docs. Kept on purpose: persisted event
// `source: "accountkit"` values, the PHI_ACCOUNTKIT_USAGE_URL test env, and the old-path guard in tests/state/flow-move.
test("no accountkit/usagekit/statekit names outside stored data", () => {
	const hits = grep("(?i)accountkit|usagekit|statekit", "plugins", "state", "scripts", "docs", "AGENTS.md").split("\n").filter(Boolean)
		.filter(l => !/source: "accountkit"|"accountkit"\)|ACCOUNTKIT_USAGE_URL|mlkit\.usagekit/.test(l));
	assert.deepEqual(hits, []);
});
