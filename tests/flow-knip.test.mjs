// @area tools @speed pr
// brook 2026-12-01: "replace homegrown dev tooling with mature tools so the repo is mostly its main job" (step 2, knip).
// Rule: no new dead code. knip (knip.json: plugin entry points from package.json `pi.extensions`, scripts, tests) finds
// unused files, exports, types and dependencies; findings that existed on 12-01 are listed in tests/knip-baseline.json
// and may only go away (delete the line when you fix one). knip has no baseline flag of its own, hence this file.
// Bug behind it: 170 unused exports and helpers had to be removed by hand (2026-11-20).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { findings, knipFindings } from "../scripts/checks.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const baselineFile = new URL("knip-baseline.json", import.meta.url);

// The knip run and parsing live in scripts/checks.mjs (phi-personal runs the same code from its pinned base).
const knip = () => knipFindings(root);

test("findings parse into kind, file and name", () => {
	assert.deepEqual(findings({ issues: [{ file: "a.ts", exports: [{ name: "x" }], duplicates: [[{ name: "p" }, { name: "q" }]], files: [] }] }), ["duplicates a.ts p+q", "exports a.ts x"]);
});

test("knip finds nothing new, and every baseline entry still exists", () => {
	const base = JSON.parse(readFileSync(baselineFile, "utf8")).findings, now = knip();
	assert.deepEqual(now.filter(f => !base.includes(f)), [], "new dead code: remove it (or, for a real entry point, add it to knip.json)");
	assert.deepEqual(base.filter(f => !now.includes(f)), [], "fixed: delete these lines from tests/knip-baseline.json");
});
