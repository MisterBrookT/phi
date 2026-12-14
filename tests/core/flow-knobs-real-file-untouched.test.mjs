// @area health @speed commit
// The test suite must never write brook's real ~/.phi/knobs.json (11-09: a test changed his weekly review to Mon 09:00).
import test from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
test("every test that writes knobs uses a temp PHI_HOME", () => {
	const root = new URL("../..", import.meta.url).pathname;
	const hits = execSync("grep -l -E 'setScheduleAt\\(|setKnob\\(|setBehavior\\(' tests/*.test.mjs || true", { cwd: root, encoding: "utf8" }).trim().split("\n").filter(Boolean)
		.filter(f => !/tempKnobsHome|PHI_HOME/.test(execSync(`cat ${f}`, { cwd: root, encoding: "utf8" })));
	assert.deepEqual(hits, []);
});
