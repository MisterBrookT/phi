// @area models @speed pr
import assert from "node:assert/strict";
import test from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { piSession, say } from "../helpers/pi-session.mjs";

test("scripted Pi can resume a saved virtual model and records the routed response identity", async t => {
  const sessionManager = SessionManager.inMemory();
  sessionManager.appendModelChange("fixture-virtual", "auto");
  sessionManager.appendMessage({ role: "user", content: "saved context", timestamp: 1 });
  const routed = { provider: "fixture-physical", id: "fixture", api: "openai-completions" };
  const extensions = [pi => {
    pi.registerProvider(routed.provider, { api: routed.api, baseUrl: "http://127.0.0.1:1/v1", apiKey: "fixture", models: [{ id: routed.id, name: "Fixture", contextWindow: 32000, maxTokens: 1000 }] });
    pi.registerVirtualModel({ provider: "fixture-virtual", id: "auto", name: "Fixture Auto", contextWindow: 32000, thinkingLevels: ["off"],
      route: (_request, ctx) => ({ model: ctx.modelRegistry.find(routed.provider, routed.id), thinkingLevel: "off" }) });
  }];
  const h = await piSession(t, ({ index }) => { if (index) throw Error("scripted failure"); return say("fixture response"); }, { sessionManager, resume: true, extensions, tools: [] });
  assert.equal(h.session.model.provider, "fixture-virtual");
  for (const [i, prompt] of ["success", "error"].entries()) {
    await h.session.prompt(prompt);
    await h.until(() => h.settledCount() > i);
    const message = h.session.messages.findLast(m => m.role === "assistant");
    assert.deepEqual({ provider: message.provider, id: message.model, api: message.api }, routed);
    assert.equal(message.stopReason, i ? "error" : "stop");
  }
});
