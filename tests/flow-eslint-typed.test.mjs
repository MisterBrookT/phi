// @area tools @speed pr
// brook 2026-12-15 (code audit item 5): "Lint rules no-floating-promises, no-misused-promises and switch-exhaustiveness-check
// in the PR gate only (type-aware lint roughly doubles lint time, so not pre-commit)".
// Rule: type-aware ESLint (eslint.typed.config.mjs) is clean; a promise nobody awaits or catches, an async callback where
// a void one is expected, and a non-exhaustive switch over a union fail the PR gate. Pre-commit `npm run check` does not run it.
// Bug behind it: 12 async handlers whose rejection nobody saw (code audit 2026-12-15).
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { eslintTypedCheck, runTool } from "../scripts/checks.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const eslint = (args, input) => runTool(["node_modules/eslint/bin/eslint.js", "-c", "eslint.typed.config.mjs", ...args], { cwd: root, encoding: "utf8", input });

test("type-aware eslint passes with the committed suppressions", () => {
	const r = eslintTypedCheck(root);
	assert.ok(r.ok, r.out);
});

test("a floating promise, a misused promise and a non-exhaustive switch fail", () => {
	const src = `export async function work(): Promise<number> { return 1; }
export function f(k: "a" | "b") { work(); setTimeout(async () => { await work(); }, 1); switch (k) { case "a": return 1; } return 0; }
`;
	const r = eslint(["--stdin", "--stdin-filename", "plugins/core/stale.ts", "-f", "json"], src);
	const rules = JSON.parse(r.stdout)[0].messages.map(m => m.ruleId).filter(x => x?.startsWith("@typescript-eslint")).sort();
	assert.deepEqual(rules, ["@typescript-eslint/no-floating-promises", "@typescript-eslint/no-misused-promises", "@typescript-eslint/switch-exhaustiveness-check"]);
});
