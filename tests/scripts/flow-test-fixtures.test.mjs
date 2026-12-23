// @area tools @speed commit
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("test fixtures clean their own directories without removing replacements or a supplied home", t => {
	const root = mkdtempSync(join(tmpdir(), "phi-fixture-check-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const file = join(root, "child.test.mjs");
	const knobs = new URL("../helpers/knobs-file.mjs", import.meta.url).href;
	writeFileSync(file, `
		import assert from "node:assert/strict";
		import { existsSync, mkdirSync, renameSync } from "node:fs";
		import test from "node:test";
		import { tempKnobsHome } from ${JSON.stringify(knobs)};
		const parent = process.env.PHI_HOME;
		assert.equal(tempKnobsHome(), parent);
		delete process.env.PHI_HOME;
		let first;
		test("create", () => { first = tempKnobsHome(); });
		test("reuse", () => {
			assert.equal(existsSync(first), false);
			const second = tempKnobsHome();
			assert.ok(existsSync(second));
			renameSync(second, second + "-moved");
			mkdirSync(second);
			process.env.PHI_HOME = parent;
		});
	`);
	const env = { ...process.env, TMPDIR: root, PHI_HOME: root };
	delete env.NODE_TEST_CONTEXT;
	execFileSync(process.execPath, ["--test", file], { cwd: root, env, encoding: "utf8" });
	const dirs = readdirSync(root).filter(name => name.startsWith("phi-knobs-"));
	const moved = dirs.find(name => name.endsWith("-moved"));
	assert.ok(moved);
	assert.deepEqual(dirs.sort(), [moved.slice(0, -"-moved".length), moved]);
});
