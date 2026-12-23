// @area ui-mac @speed commit
// brook 2026-12-24: "context becomes 1M again". A resumed Auto session's footer stayed at 1.0M while every model read 350k.
// Under Auto, Pi measures against the model that answered last, looked up in the catalog. The footer asked before the
// context cap was on the catalog, and the cached answer was keyed on Auto's own window, which never moves.
// Rule: the cached usage follows the window Pi measures against, with no turn; an unchanged window costs no recount.
import assert from "node:assert/strict";
import test from "node:test";
import { sessionContextUsage } from "../../plugins/core/session-cache.ts";
import { piSession, say } from "../helpers/pi-session.mjs";

test("an idle Auto session's usage follows a cap put on the answering model, and repaints recount nothing", async t => {
  let ctx;
  const auto = pi => {
    pi.on("session_start", (_e, c) => { ctx = c; });
    pi.registerVirtualModel({ provider: "phi-auto", id: "auto", name: "Auto", contextWindow: 350_000, thinkingLevels: ["off"],
      route: (_r, c) => ({ model: c.modelRegistry.getAvailable().find(m => m.provider !== "phi-auto"), thinkingLevel: "off" }) });
  };
  const { session } = await piSession(t, () => say("ok"), { tools: [], extensions: [auto] });
  const { provider, id } = session.model, models = ctx.modelRegistry.runtime.models, original = models.getModel;
  let window = 1_000_000;
  models.getModel = (...a) => { const m = original.apply(models, a); return m && m.provider === provider && m.id === id ? { ...m, contextWindow: window } : m; };
  await session.setModel(ctx.modelRegistry.find("phi-auto", "auto"));
  await session.prompt("hi");
  let recounts = 0;
  const seen = { sessionManager: ctx.sessionManager, modelRegistry: ctx.modelRegistry, get model() { return ctx.model; }, getContextUsage: () => { recounts++; return ctx.getContextUsage(); } };
  const read = () => sessionContextUsage(seen)?.contextWindow, leaf = ctx.sessionManager.getLeafId();
  assert.equal(read(), 1_000_000, "before the cap");
  window = 350_000;
  assert.equal(read(), 350_000, "after the cap");
  for (let i = 0; i < 100; i++) read();
  assert.equal(recounts, 2, "one count per window, none per repaint");
  assert.equal(ctx.sessionManager.getLeafId(), leaf, "no turn ran");
});
