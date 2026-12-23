// @area ui-phone @speed commit
// @passes-on-base only lost the timed-recount case; the rule moved to tests/core/flow-usage-window.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { modelCatalog } from "../../plugins/remote/session/remote-models.ts";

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
