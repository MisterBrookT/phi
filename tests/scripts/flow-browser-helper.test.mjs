// @area tools @speed pr
// Launches a real browser, so not in the fast tier (the CI runner has none).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { childEnv } from "../../scripts/test-run.mjs";

// brook 11-27 (test audit step 7): tests/helpers/browser.mjs launches one browser per file (before/after) and a new
// context per test.
test("the browser helper launches once per file and gives each test its own context", async () => {
	const dir = mkdtempSync(join(process.cwd(), "tests/helpers/.tmp-"));
	try {
		writeFileSync(join(dir, "b.test.mjs"), `import test from "node:test"; import assert from "node:assert/strict";
import { useBrowser, newPage } from "../browser.mjs";
useBrowser(); const browsers = new Set(), contexts = new Set();
for (const i of [1, 2, 3]) test("t" + i, async t => { const p = await newPage(t); browsers.add(p.context().browser()); contexts.add(p.context()); assert.equal(await p.evaluate(() => 1 + 1), 2); });
test("one browser, a context per test", () => { assert.equal(browsers.size, 1); assert.equal(contexts.size, 3); });`);
		const r = spawnSync(process.execPath, ["--test", join(dir, "b.test.mjs")], { encoding: "utf8", env: childEnv() });
		assert.equal(r.status, 0, r.stdout + r.stderr);
		assert.match(r.stdout, /pass 4/);
	} finally { spawnSync("rm", ["-rf", dir]); }
});

