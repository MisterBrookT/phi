// @area models @speed commit
// KITS.md (11-06): statekit moved to phi/state. brook 11-09: "I like simple stuff because they are robust",
// so the old-path shims are gone: no packages/statekit, no phi-anthropic/accountkit.ts, and nothing imports them.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

test("old-path shims are deleted and nothing imports them", () => {
	for (const p of ["packages/statekit", "plugins/phi-anthropic/accountkit.ts"]) assert.equal(existsSync(p), false, p);
	let hits = "";
	try { hits = execFileSync("git", ["grep", "-nE", "packages/statekit/|phi-anthropic/accountkit\\.ts|\"\\./accountkit\\.ts\"", "--", "plugins", "scripts", "tests", "relay", "state", "packages", "package.json"], { encoding: "utf8" }); } catch {}
	assert.equal(hits.split("\n").filter(l => l && !l.startsWith("tests/state/flow-move.test.mjs")).join("\n"), "");
});
