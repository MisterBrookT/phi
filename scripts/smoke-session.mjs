#!/usr/bin/env node
// brook 11-10: a light check that a real Pi session still starts with the repo's extensions, under 20 s, no paid calls.
// (a) bash (and, with the subagents package, subagent) tools are active, (b) removed 11-20 (no work-late override any more),
// (c) one prompt is answered by the faux model (tests/helpers/tui-recorder.mjs), (d) two tiny helpers really run (2 tasks = the workflow path that reads ctx.executeTool): the faux
// model calls subagent, the child (its own pi process) answers from a local fake OpenAI endpoint, and it must finish
// "completed" (brook 11-10: helpers crashed on Pi 1.5 (598448e) and a tool-exists check missed it). Run after deploy-relay and post-merge.
// On failure: print what broke and the revert command (--revert "<cmd>"); never reverts by itself.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { startRecordedPi, until } from "../tests/helpers/tui-recorder.mjs";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";

const BUDGET_MS = 20_000;
// brook 2026-12-11: the subagents plugin ships in a package (phi-personal); the helper checks run when PHI_PACKAGES has it.
const helpers = (process.env.PHI_PACKAGES ?? "").split(":").filter(Boolean).some(r => existsSync(join(r, "plugins/subagents/index.ts")));
const i = process.argv.indexOf("--revert");
const revert = i > 0 ? process.argv[i + 1] : "git reset --hard ORIG_HEAD";
const t0 = Date.now(), broke = [], log = m => console.log(`[smoke] ${m}`);
const check = async (name, fn) => { try { await fn(); log(`ok   ${name}`); } catch (e) { broke.push(`${name}: ${e.message}`); log(`FAIL ${name}: ${e.message}`); } };
const kill = setTimeout(() => { console.error(`[smoke] FAIL: over ${BUDGET_MS / 1000} s, session hung.\n[smoke] revert with: ${revert}`); process.exit(1); }, BUDGET_MS + 5_000);

// (d) The child pi process cannot see the parent's in-memory faux model, so "faux/m" in the scratch models.json points
// at this one-reply OpenAI-compatible stream.
const childModel = createServer((req, res) => { req.resume(); req.on("end", () => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const chunk = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: "smoke", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  chunk({ role: "assistant", content: "smoke-child-ok" }); chunk({}, "stop"); res.end("data: [DONE]\n\n");
}); });
await new Promise(ok => childModel.listen(0, "127.0.0.1", ok));
const models = { providers: { faux: { baseUrl: `http://127.0.0.1:${childModel.address().port}/v1`, api: "openai-completions", apiKey: "smoke", models: [{ id: "m" }] } } };

let r;
await check("session starts with the repo's extensions", async () => {
  r = await startRecordedPi({ tools: null, beforeStart: home => {
    mkdirSync(join(home, "agent"), { recursive: true }); writeFileSync(join(home, "agent", "models.json"), JSON.stringify(models));
  } });
});
if (r) {
  const s = r.runtime.session;
  s.agent.state.model = r.faux.getModel();
  await until(() => r.probe.ctx && r.writes.length > 0, 10_000, "first paint");
  if (!helpers) log("skip helpers: no subagents plugin installed (PHI_PACKAGES)");
  await check(helpers ? "subagent and bash tools active" : "bash tool active", async () => {
    const on = s.getActiveToolNames(), miss = ["bash", ...(helpers ? ["subagent"] : [])].filter(t => !on.includes(t));
    if (miss.length) throw Error(`missing ${miss.join(", ")} (active: ${on.join(", ")})`);
  });
  await check("one prompt answered (faux model)", async () => {
    r.faux.setResponses([fauxAssistantMessage("smoke-pong")]);
    await s.prompt("ping");
    await until(() => r.screen.screen().some(l => l.includes("smoke-pong")), 5_000, "the answer on screen");
  });
  if (helpers) await check("two helpers run and finish (subagent start, fake model)", async () => {
    r.faux.setResponses([fauxAssistantMessage(fauxToolCall("subagent", { action: "start", tasks: [{ agent: "scout", task: "say ok" }, { agent: "scout", task: "say ok too" }] }), { stopReason: "toolUse" }), fauxAssistantMessage("started"), fauxAssistantMessage("done")]);
    await s.prompt("start one helper");
    const notify = () => s.messages.find(m => m.customType === "subagent-notify");
    const result = s.messages.findLast(m => m.role === "toolResult" && m.toolName === "subagent");
    if (!result || result.isError) throw Error(`subagent start failed: ${JSON.stringify(result?.content ?? "no tool result").slice(0, 300)}`);
    // 30 s: a fake helper is a real child Pi; under full-suite load its start alone can take >10 s (11-17).
    await until(notify, 30_000, "the helper's completion notice");
    // A workflow "completes" even when its children failed; each child's ok and reply are in the notice text.
    const text = String(notify().content), runs = notify().details?.runs ?? [];
    if (runs.some(x => x.status !== "completed") || /"ok": false/.test(text) || !text.includes("smoke-child-ok")) throw Error(`a helper failed: ${(/"error": "([^"]*)/.exec(text)?.[1] ?? text).slice(0, 300)}`);
  });
  await r.stop();
}
childModel.close();
const ms = Date.now() - t0;
if (ms > BUDGET_MS) broke.push(`took ${(ms / 1000).toFixed(1)} s, budget ${BUDGET_MS / 1000} s`);
clearTimeout(kill);
if (broke.length) { console.error(`[smoke] FAIL in ${(ms / 1000).toFixed(1)} s:\n  - ${broke.join("\n  - ")}\n[smoke] nothing was reverted. Revert with: ${revert}`); process.exit(1); }
log(`passed in ${(ms / 1000).toFixed(1)} s`);
process.exit(0);
