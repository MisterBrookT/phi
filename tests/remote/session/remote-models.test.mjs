// @area models @speed pr
// brook 2026-12-28 (new session page): with phi alone a new chat asked Pi for the model "phi-auto/auto", which no provider had, so
// Pi ended with "Model not found". Rule: Auto counts as there only when a provider of it is registered in this Pi.
import assert from "node:assert/strict";
import test from "node:test";
import { modelCatalog } from "../../../plugins/remote/session/remote-models.ts";

const opus = { provider: "anthropic", id: "opus", name: "Opus" };
const list = (...models) => modelCatalog({ modelRegistry: { getAvailable: () => models }, scopedModels: [] }, "Auto: Opus").models;
test("Auto is first, and marked missing when no provider of it is registered", () => {
	const rest = [{ id: "anthropic/opus", name: "Opus" }];
	for (const provider of ["phi-auto", "pi-auto"]) assert.deepEqual(list(opus, { provider, id: "auto" }), [{ id: `${provider}/auto`, name: "Auto: Opus" }, ...rest]);
	assert.deepEqual(list(opus), [{ id: "phi-auto/auto", name: "Auto: Opus", missing: true }, ...rest]);
	assert.equal(list({ provider: "other", id: "auto" })[0].missing, true, "the name alone is not enough");
});
