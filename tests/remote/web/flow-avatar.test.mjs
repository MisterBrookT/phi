// @area ui-phone @speed commit
// @passes-on-base 12-27 the chat as blocks: only the fixture changed, the page's drawing is read as one piece
import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { join } from "node:path";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";
import { runningHelpers } from "../../../plugins/remote/session/remote-helpers.ts";

const script = remoteAppHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
// Load only the pure rendering functions from the phone app, without its DOM bootstrapping.
const pick = prefix => script.split("\n").find(line => line.startsWith(prefix)) ?? assert.fail(`missing ${prefix}`);
const drawing = script.slice(script.indexOf("function repairedSteps("), script.indexOf("/* One persistent row (like Pi"));
const app = runInNewContext([
  pick("const esc="),
  pick("function imagesHtml"), pick("function blockBody("), pick("function tool("), pick("function block("), pick("function skillRow("), pick("function background("), pick("function activity("), pick("const thoughtHtml="), pick("function thoughtRow("), pick("function openRun("), drawing,
  "({ transcript, live: s => drawBlocks(chatBlocks(s)) })",
].join("\n"), { current: { id: "s" }, loadedImages: new Map(), expandAll: false, hooks: { run() {} } });

// brook 11-09 "like bushi in reply could removed": replies carry no avatar, as on the Mac (tests/remote/hub/flow-mac-parity.test.mjs).
test("assistant runs render without an avatar; a streaming row after a run continues it", () => {
  const messages = [
    { id: "u1", role: "user", text: "hi" },
    { id: "a1", role: "assistant", text: "one" },
    { id: "a2", role: "assistant", text: "", tools: [{ id: "t", name: "bash", output: "ok" }] },
    { id: "a3", role: "assistant", text: "two" },
  ], html = app.transcript(messages);
  assert.doesNotMatch(html, /class="av/);
  assert.match(html, /class="msg assistant" data-key="a1"><div class="bubble/);
  assert.match(html, /class="msg assistant cont" data-key="a3"><div class="bubble/);
  assert.match(app.live({ messages, streaming: "three" }), /<div class="msg assistant cont"><div class="bubble live-text">three/);
  assert.doesNotMatch(remoteAppHtml, /[}\n]\.av\{|av-blink/, "no chat avatar rule (the 4u dog keeps its own .fy-dog .av)");
});

test("running subagents are read from pi-subagents status files for this session only", () => {
  const dir = join(import.meta.dirname, "../../fixtures", "subagent-runs");
  const helpers = runningHelpers("/parent/session.jsonl", dir, 10_000);
  assert.deepEqual(helpers, [{ id: "run-a", agent: "worker", task: "Fix the relay reconnect", tools: 22, activityAt: 9000, idleMs: 1000, state: "running", startedAt: undefined }]);
  assert.deepEqual(runningHelpers(undefined, dir), []);
  assert.deepEqual(runningHelpers("/parent/session.jsonl", join(dir, "missing")), []);
});

// The helper line is built on the Mac (core/subagent-line.ts, one screen state step 1); its rules are tested in one-screen-state.
