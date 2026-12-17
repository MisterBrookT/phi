// @area job/subagents @speed commit
// phi-personal #77 renamed the `background` tool to `job` (and added `check` and `session`). phi's scripts and core kept
// calling `background`: doctor checked a tool that no longer existed and the upgrade check's fake model called it.
// Rule: no code here names a tool "background". Recorded fixtures (tests/fixtures/) keep their history as recorded.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");
const walk = dir => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? (f === "node_modules" || f === "fixtures" ? [] : walk(p)) : /\.(ts|mjs|js|json)$/.test(f) ? [p] : []; });
// A tool name as code writes it: a quoted "background" next to a tool word (name, tools, call, case, a tool list).
const TOOL_NAME = /(?:name:\s*|name === |case |call\()["']background["']|(?:tools|TOOLS)\b[^\n]{0,80}["']background["']|\[[^\]\n]*["']background["'][^\]\n]*\]\.includes\(row\.id\)/;

test("no script, plugin or test names the old `background` tool", () => {
  const files = ["scripts", "plugins", "tests", "state"].flatMap(d => walk(join(root, d)));
  const hits = files.filter(f => TOOL_NAME.test(readFileSync(f, "utf8"))).map(f => f.slice(root.length + 1));
  assert.deepEqual(hits, [], "the tool is `job` now");
});
