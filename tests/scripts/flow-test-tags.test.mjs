// @area tools @speed pr
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-09 (approved via 4u): "deploy must be within 5 min", and tests split by speed AND by feature ("some for UI,
// some for ..."). Every test file carries `// @area <area> @speed commit|pr|nightly` (12-08) in its first lines; scripts/test-run.mjs
// runs by area and tier, and a change runs the commit tests of the areas it touches.
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { allTests, tagsOf, AREAS, filesFor } from "../../scripts/test-run.mjs";

// brook 2026-12-02 (test cost): speed tags became groups (when a file runs), set by measurement (scripts/test-cost.mjs).
// brook 2026-12-03 (test tiers): `@speed commit|pr|nightly` (12-08 rename): commit and pr = PR run (12-26: the commit hook runs no tests), nightly = nightly run only.
test("every test file has one known area and one speed tier", () => {
	const bad = allTests().filter(f => { const t = tagsOf(f); return !t || !AREAS.includes(t.area) || !["commit", "pr", "nightly"].includes(t.speed); });
	assert.deepEqual(bad, []);
});

test("no browser or real-Pi test is in the commit tier", () => {
	const bad = allTests().filter(f => f !== "tests/scripts/flow-test-tags.test.mjs" && tagsOf(f)?.speed === "commit" && /from "playwright"|import\("playwright"\)|startRecordedPi|chromium\.launch|webkit\.launch/.test(execFileSync("cat", [f], { encoding: "utf8" })));
	assert.deepEqual(bad, []);
});

test("the deploy set covers every UI area at iPad 1180 and iPhone 390", () => {
	const deploy = filesFor({ deploy: true });
	// repo split 3b (2026-12-10): 4u's tests live in phi-personal; an area with no tests in this repo is not checked here.
	for (const area of ["ui-phone", "chat", "4u", "relay/pins"]) {
		if (!allTests().some(f => tagsOf(f)?.area === area)) continue;
		const src = deploy.filter(f => tagsOf(f).area === area).map(f => execFileSync("cat", [f], { encoding: "utf8" })).join("\n");
		assert.match(src, /1180/, `${area}: an iPad 1180 case`);
		assert.match(src, /\b390\b/, `${area}: an iPhone 390 case`);
	}
});

test("an area run is that area's commit tests", () => {
	assert.ok(filesFor({ tier: "commit", areas: ["health"] }).every(f => tagsOf(f).area === "health" && tagsOf(f).speed === "commit"));
});
