// @area models @speed commit
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// brook 11-04: the footer said only "(auto low)". It shows the real model behind Auto: "Auto: GPT-6.1 Sol, low",
// from one function (core/model-auto.ts modelLabel) on the Mac footer, the phone and the iPad.
import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const j = createJiti(import.meta.url);
const { modelLabel } = await j.import("../../plugins/core/model-auto.ts");
const auto = { provider: "phi-auto", id: "auto", name: "Auto" }, sol = { provider: "openai-codex", id: "gpt-6.1-sol", name: "GPT-6.1 Sol" };

test("modelLabel: Auto names the physical route and the thinking level; plain models keep their id", () => {
	assert.equal(modelLabel(auto, sol, "low"), "Auto: GPT-6.1 Sol, low");
	assert.equal(modelLabel(auto, sol, "off"), "Auto: GPT-6.1 Sol");
	assert.equal(modelLabel(auto, auto, "low"), "Auto, low", "no route known yet: never 'Auto: Auto'");
	assert.equal(modelLabel(auto, undefined, "low"), "Auto, low");
	assert.equal(modelLabel(sol, sol, "high"), "gpt-6.1-sol high");
	assert.equal(modelLabel(undefined, undefined), "no-model");
});

