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

// An import path into a temp worktree works on one Mac and breaks CI (#251 shipped four).
test("an import through /tmp or an absolute home path is rejected", () => {
	const s = spawnSync(process.execPath, ["node_modules/eslint/bin/eslint.js", "--stdin", "--stdin-filename", "plugins/remote/seeded.ts", "-f", "json"],
		{ cwd: root, encoding: "utf8", input: `import { quietly } from "../../../../tmp/phi-guard/plugins/core/stale.ts";\nimport { x } from "../core/stale.ts";\nexport const y = [quietly, x];\n` });
	const msgs = JSON.parse(s.stdout)[0].messages;
	assert.deepEqual(msgs.map(m => [m.ruleId, m.line]), [["no-restricted-imports", 1]]);
});

// 2026-12-25: a script that listed the shared temp folder ($TMPDIR, about 378,000 entries) hung for over 10 minutes.
/* eslint-disable no-restricted-syntax -- the samples below break the rules on purpose */
test("tests and scripts may not list the shared temp folder; their own mkdtemp folder is fine", () => {
	const lint = code => {
		const r = spawnSync(process.execPath, ["node_modules/eslint/bin/eslint.js", "--stdin", "--stdin-filename", "scripts/x.mjs", "--format", "json"], { cwd: root, encoding: "utf8", input: code });
		return JSON.parse(r.stdout)[0].messages.filter(m => m.ruleId === "no-restricted-syntax").map(m => [m.line, m.message.split(":")[0]]);
	};
	const temp = "Never list the shared temp folder";
	assert.deepEqual(lint([
		"readdirSync(tmpdir());", "fs.readdirSync(os.tmpdir());", "await opendir(process.env.TMPDIR);", "sh('ls $TMPDIR/phi-*');", "sh(`rm -rf ${x} \\${TMPDIR}/phi-*`);",
	].join("\n")), [1, 2, 3, 4, 5].map(line => [line, temp]));
	assert.deepEqual(lint("const own = mkdtempSync(join(tmpdir(), 'phi-')); readdirSync(own); sh('ls $TMPDIR/phi-1');"), []);
	assert.deepEqual(lint("sh('tmux -L x kill-server');").map(m => m[1]), ["Use testTmux() from tests/helpers/tmux-socket.mjs"], "the tmux rule in the same block still holds");
});
/* eslint-enable no-restricted-syntax */
