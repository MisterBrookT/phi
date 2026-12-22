// @area ui-phone @speed commit
import assert from "node:assert/strict";
import test from "node:test";
import { modelCatalog, remoteContextUsage } from "../../plugins/remote/session/remote-models.ts";

const model = (id, provider = "test") => ({ provider, id, name: id, contextWindow: 100 });
test("Scoped follows the current native order without changing the All catalog", () => {
  const a = model("a"), b = model("b"), auto = model("auto", "phi-auto");
  const ctx = { modelRegistry: { getAvailable: () => [a, b, auto] }, scopedModels: [{ model: b }, { model: a }] };
  const ids = list => list.map(m => m.id);
  assert.deepEqual(ids(modelCatalog(ctx, "Auto").scopedModels), ["test/b", "test/a"]);
  ctx.scopedModels = [];
  assert.deepEqual(modelCatalog(ctx, "Auto").scopedModels, []);
  assert.deepEqual(ids(modelCatalog(ctx, "Auto").models), ["phi-auto/auto", "test/a", "test/b"]);
});

test("idle Auto usage refresh is bounded even without a leaf or virtual model change", () => {
  let window = 100, calls = 0;
  const ctx = { sessionManager: { getLeafId: () => "leaf" }, model: model("auto", "phi-auto"), getContextUsage: () => { calls++; return { tokens: 10, contextWindow: window, percent: 1000 / window }; } };
  assert.equal(remoteContextUsage(ctx, 0).contextWindow, 100);
  window = 200;
  assert.equal(remoteContextUsage(ctx, 1).contextWindow, 100);
  assert.equal(remoteContextUsage(ctx, 8000).contextWindow, 200);
  assert.equal(calls, 2);
  ctx.model = model("physical");
  remoteContextUsage(ctx, 16000);
  remoteContextUsage(ctx, 24000);
  assert.equal(calls, 3);
});
