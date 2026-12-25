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

// 2026-12-25: the list names Auto as the session does, once, so a pick or a new chat never asks for a provider that is gone.
test("Auto is listed first and once, under the name this session has", () => {
  const list = (...models) => modelCatalog({ modelRegistry: { getAvailable: () => models }, scopedModels: [] }, "Auto: X").models;
  for (const provider of ["phi-auto", "pi-auto"]) assert.deepEqual(list(model("a"), model("auto", provider)), [{ id: `${provider}/auto`, name: "Auto: X" }, { id: "test/a", name: "a" }]);
  assert.equal(list(model("a"))[0].id, "phi-auto/auto", "no Auto available: as before");
});
