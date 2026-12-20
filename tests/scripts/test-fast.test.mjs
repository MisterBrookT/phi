// @area tools @speed commit
// brook 2026-12-21 (via tools): "Mark tests by what they start (detect it from imports/helpers, not a hand list that
// drifts), so npm test picks affected AND fast; print what it left to CI." Rule: a test starts what its own text or any
// helper/script it imports (through chains) launches; a local run keeps the files that start nothing and ran <= 2 s.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { leftLine, localPick, startsOf } from "../../scripts/test-fast.mjs";

function repo(t, files) {
	const root = mkdtempSync(join(tmpdir(), "test-fast-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	for (const [f, s] of Object.entries(files)) { mkdirSync(join(root, dirname(f)), { recursive: true }); writeFileSync(join(root, f), s); }
	return root;
}

test("what a test starts: its own calls, and those of the helpers it imports through a chain", t => {
	const root = repo(t, {
		"tests/helpers/hub.mjs": "import { startRemoteHub } from '../../plugins/hub.ts'; export const h = () => startRemoteHub({});",
		"tests/helpers/wrap.mjs": "export * from './hub.mjs';",
		"tests/helpers/web.mjs": `const b = await ${"chromium"}.launch();`,
		"tests/a.test.mjs": "import { h } from './helpers/wrap.mjs';",
		"tests/b.test.mjs": "import './helpers/web.mjs';",
		"tests/c.test.mjs": "execFileSync('tmux', ['-L', 's']);",
		"tests/d.test.mjs": "await createAgentSession({});",
		"tests/e.test.mjs": "// reads 'tests/helpers/web.mjs' as text only\nimport assert from 'node:assert';",
		"plugins/hub.ts": "",
	});
	const starts = startsOf(root);
	assert.deepEqual([...starts("tests/a.test.mjs")], ["hub"], "through two helpers");
	assert.deepEqual([...starts("tests/b.test.mjs")], ["browser"]);
	assert.deepEqual([...starts("tests/c.test.mjs")], ["tmux"]);
	assert.deepEqual([...starts("tests/d.test.mjs")], ["pi"]);
	assert.deepEqual([...starts("tests/e.test.mjs")], [], "naming a helper is not importing it");
});

test("local pick: keeps the ones that start nothing and ran <= 2 s; names why the rest went to CI", t => {
	const root = repo(t, {
		"tests/fast.test.mjs": "", "tests/slow.test.mjs": "", "tests/new.test.mjs": "", "tests/web.test.mjs": `${"chromium"}.launch()`, // split so flow-test-tags does not take this test for a browser test
		"log.jsonl": ["fast", "slow", "slow", "slow"].map((n, i) => JSON.stringify({ name: `tests/${n}.test.mjs`, ms: n === "fast" ? 300 : 9000 + i, ok: true })).join("\n"),
	});
	const p = localPick(["tests/fast.test.mjs", "tests/slow.test.mjs", "tests/new.test.mjs", "tests/web.test.mjs"], { root, log: join(root, "log.jsonl") });
	assert.deepEqual(p.fast, ["tests/fast.test.mjs", "tests/new.test.mjs"], "a never-timed file counts as fast");
	assert.equal(p.left.get("tests/web.test.mjs"), "starts browser");
	assert.match(p.left.get("tests/slow.test.mjs"), /^9\.0 s$/);
	assert.equal(leftLine(p.left), "left to CI: 2 files (1 slow (> 2 s), 1 starts browser); npm run test:slow runs them here");
});

// brook 2026-12-21 (via tools): "npm run check under the same bar if it isn't" (the commit check had a median of 19 s).
// Rule: the commit check keeps a changed test file, and of the other commit tests near the change only the fast ones.
test("npm run check keeps a changed test and the fast tests near the change", () => {
	const s = readFileSync(new URL("../../scripts/test-run.mjs", import.meta.url), "utf8");
	assert.match(s, /localPick\(files\.filter\(f => !own\.has\(f\)\), \{ root, log: TIMINGS \}\); files = \[\.\.\.p\.fast, \.\.\.files\.filter\(f => own\.has\(f\)\)\]/);
});
