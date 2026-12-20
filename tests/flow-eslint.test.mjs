// @area tools @speed pr
// brook 2026-12-01: "replace homegrown dev tooling with mature tools so the repo is mostly its main job" (step 2, eslint).
// Rule: ESLint (eslint.config.mjs) is clean against the bulk suppressions in eslint-suppressions.json: a new function over
// complexity 15 or a '·' in a user-visible string fails; a fixed old finding must be pruned (`npx eslint --prune-suppressions`),
// so the baseline only goes down.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const eslint = (...args) => spawnSync(process.execPath, ["node_modules/eslint/bin/eslint.js", ...args], { cwd: root, encoding: "utf8" });

test("eslint passes with the committed suppressions, none unused", () => {
	const r = eslint(".", "--cache", "--cache-location", "node_modules/.cache/eslint/");
	assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("the rules catch a too-complex function and a middle dot", () => {
	const branches = Array.from({ length: 15 }, (_, i) => `if (a === ${i}) return ${i};`).join(" ");
	const s = spawnSync(process.execPath, ["node_modules/eslint/bin/eslint.js", "--stdin", "--stdin-filename", "plugins/todo/seeded.ts", "-f", "json"],
		{ cwd: root, encoding: "utf8", input: `export function f(a: number) { ${branches} return "a · b"; }\n` });
	const rules = JSON.parse(s.stdout)[0].messages.map(m => m.ruleId).sort();
	assert.deepEqual(rules, ["complexity", "no-restricted-syntax"]);
});

// Error handling alone cannot retire callbacks when the extension is reloaded.
test("reload ownership applies to package plugins even with quiet callbacks", () => {
	const s = spawnSync(process.execPath, ["node_modules/eslint/bin/eslint.js", "--stdin", "--stdin-filename", "plugins/health/index.ts", "-f", "json"],
		{ cwd: root, encoding: "utf8", input: `setInterval(quietly(tick), 100);\nfs.watch(dir, quietly(change));\nprocess.on("exit", quietly(stop));\n` });
	const msgs = JSON.parse(s.stdout)[0].messages;
	assert.deepEqual(msgs.filter(m => m.message.includes("single-timer.ts")).map(m => m.line), [1, 2, 3]);
});

// An import path into a temp worktree works on one Mac and breaks CI (#251 shipped four).
test("an import through /tmp or an absolute home path is rejected", () => {
	const s = spawnSync(process.execPath, ["node_modules/eslint/bin/eslint.js", "--stdin", "--stdin-filename", "plugins/remote/seeded.ts", "-f", "json"],
		{ cwd: root, encoding: "utf8", input: `import { quietly } from "../../../../tmp/phi-guard/plugins/core/stale.ts";\nimport { x } from "../core/stale.ts";\nexport const y = [quietly, x];\n` });
	const msgs = JSON.parse(s.stdout)[0].messages;
	assert.deepEqual(msgs.map(m => [m.ruleId, m.line]), [["no-restricted-imports", 1]]);
});
