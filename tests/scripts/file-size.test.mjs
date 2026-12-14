// @area tools @speed pr
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// @passes-on-base path update for the packages/subagents -> plugins/subagents/backend move
// brook 2026-12-05: "every file at most 500 code lines: ESLint max-lines over all linted code incl. packages/ and tests/.
// Existing violations go into the baseline so they may only shrink."
// Rules: a new file with 501 code lines fails lint (blank and comment lines not counted); a file already over 500
// (tests/file-size-baseline.json) fails scripts/file-size.mjs when it grows by one line; shrinking passes and
// `--write` lowers its number (the nightly does that), and a file back under 500 drops out.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { check, write, BASELINE } from "../../scripts/file-size.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const code = n => Array.from({ length: n }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n";

test("a new file with 501 code lines fails lint; 500 plus blanks and comments passes", () => {
	const lint = (src, name) => JSON.parse(spawnSync(process.execPath, ["node_modules/eslint/bin/eslint.js", "--stdin", "--stdin-filename", name, "-f", "json"],
		{ cwd: root, encoding: "utf8", input: src }).stdout)[0].messages.map(m => m.ruleId);
	assert.deepEqual(lint(code(501), "plugins/some-plugin/seeded.ts"), ["max-lines"]);
	assert.deepEqual(lint(code(501), "plugins/some-plugin/backend/src/seeded.js"), ["max-lines"]);
	assert.deepEqual(lint(code(501), "tests/todo/seeded.test.mjs"), ["max-lines"]);
	assert.deepEqual(lint(code(500) + "\n\n// note\n/* more */\n", "plugins/some-plugin/seeded.ts"), []);
});

test("a baselined file that grows fails; shrinking passes and --write lowers the baseline", async t => {
	const dir = mkdtempSync(join(tmpdir(), "phi-size-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	mkdirSync(join(dir, "tests")); mkdirSync(join(dir, "plugins"));
	writeFileSync(join(dir, "plugins/big.ts"), code(600));
	writeFileSync(join(dir, BASELINE), JSON.stringify({ "plugins/big.ts": 600 }));
	assert.deepEqual(await check(undefined, dir), []);
	writeFileSync(join(dir, "plugins/big.ts"), code(601));
	assert.match((await check(undefined, dir))[0], /plugins\/big\.ts: 601 code lines > baseline 600/);
	assert.deepEqual(await check(["plugins/other.ts"], dir), [], "only the given files are checked");
	writeFileSync(join(dir, "plugins/big.ts"), code(550));
	assert.deepEqual(await check(undefined, dir), []);
	assert.equal(await write(dir), true);
	assert.deepEqual(JSON.parse(readFileSync(join(dir, BASELINE), "utf8")), { "plugins/big.ts": 550 });
	writeFileSync(join(dir, "plugins/big.ts"), code(400));
	await write(dir);
	assert.deepEqual(JSON.parse(readFileSync(join(dir, BASELINE), "utf8")), {});
});

test("the committed baseline holds", async () => {
	assert.deepEqual(await check(), []);
});

// brook 2026-12-09: "ESLint startup alone takes 5-12 s; make lint on staged files fast". Cause found: scripts/file-size.mjs
// called ESLint.lintFiles([]) when no changed file was baselined, and that lints the whole repo (7+ s of the hook).
// Rule: a size check of files outside the baseline lints nothing (well under the whole-repo time).
test("size check of an unbaselined file does not lint the repo", async () => {
	const t0 = Date.now();
	assert.deepEqual(await check(["scripts/test-run.mjs"]), []);
	assert.ok(Date.now() - t0 < 3000, `took ${Date.now() - t0} ms`);
});
