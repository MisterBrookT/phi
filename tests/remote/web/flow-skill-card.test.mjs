// @area ui-phone @speed commit
import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";
import { remoteMessages } from "../../../plugins/remote/session/remote-state.ts";

const script = [...remoteAppHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).sort((a, b) => b.length - a.length)[0];
const pick = prefix => script.split("\n").find(line => line.startsWith(prefix)) ?? assert.fail(`missing ${prefix}`);
const load = (names, globals = {}) => runInNewContext([pick("const esc="), ...names.map(pick), `({${names.map(n => n.replace(/^(function |const |let )/, "").replace(/[=(].*$/, "")).join(",")}})`].join("\n"), globals);

const skillFile = "---\nname: dev\ndescription: Use for software development tasks.\n---\n\n# Dev\n";
const conversation = (path, output = skillFile) => remoteMessages([
  { role: "assistant", timestamp: 1, content: [{ type: "toolCall", id: "c1", name: "read", arguments: { path } }] },
  { role: "toolResult", toolCallId: "c1", content: [{ type: "text", text: output }] },
]);

test("reading a SKILL.md marks the tool as a loaded skill with name and description", () => {
  const [message] = conversation("/Users/b/.pi/agent/skills/dev/SKILL.md");
  assert.deepEqual(message.tools[0].skill, { name: "dev", description: "Use for software development tasks." });
  const [nested] = conversation("/x/skills/dev/test-ui/SKILL.md", "# no frontmatter");
  assert.deepEqual(nested.tools[0].skill, { name: "test-ui", description: "" });
});

test("ordinary reads are not skills", () => {
  const [message] = conversation("/repo/README.md");
  assert.equal(message.tools[0].skill, undefined);
});

test("loaded skills show as their own visible row, outside the folded tool group", () => {
  const app = load(["function toolDur(", "function blockBody(", "function tool(", "function skillRow(", "function activity("], { imagesHtml: () => "", expandAll: false });
  const html = app.activity([
    { id: "a", name: "read", label: "/s/dev/SKILL.md", output: "x", skill: { name: "dev", description: "Use for <dev>." } },
    { id: "b", name: "bash", label: "ls", output: "ok" },
  ], "g1");
  const [before] = html.split('<div class="tools"');
  assert.match(before, /class="skill-row"/);
  assert.match(before, /<b>dev<\/b>/);
  assert.match(before, /Use for &lt;dev&gt;\./);
  assert.equal((html.match(/<details class="tool /g) || []).length, 1, "the skill is not shown as a tool card");

  const only = app.activity([{ id: "a", name: "read", output: "x", skill: { name: "dev", description: "" } }], "g2");
  assert.doesNotMatch(only, /class="tools"/, "no empty tool group when only skills loaded");
});
