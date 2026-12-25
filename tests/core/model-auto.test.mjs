// @area models @speed commit
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// brook 11-04: the footer said only "(auto low)". It shows the real model behind Auto: "Auto: GPT-6.1 Sol, low",
// from one function (core/model-auto.ts modelLabel) on the Mac footer, the phone and the iPad.
import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const j = createJiti(import.meta.url);
const { isAuto, modelLabel } = await j.import("../../plugins/core/model-auto.ts");
const auto = { provider: "phi-auto", id: "auto", name: "Auto" }, sol = { provider: "openai-codex", id: "gpt-6.1-sol", name: "GPT-6.1 Sol" };

// 2026-12-25 (phi and pi-x separate): pi-x will rename its provider phi-auto to pi-auto. phi knows both names, live before the rename.
test("both provider names are Auto, with the same label; nothing else is", () => {
	for (const provider of ["phi-auto", "pi-auto"]) {
		const m = { provider, id: "auto", name: "Auto" };
		assert.equal(isAuto(m), true);
		assert.equal(modelLabel(m, sol, "low"), "Auto: GPT-6.1 Sol, low");
		assert.equal(modelLabel(m, m, "low"), "Auto, low");
	}
	for (const m of [sol, { provider: "phi-auto", id: "other" }, { provider: "x-pi-auto", id: "auto" }, undefined]) assert.equal(isAuto(m), false);
});

test("modelLabel: Auto names the physical route and the thinking level; plain models keep their id", () => {
	assert.equal(modelLabel(auto, sol, "low"), "Auto: GPT-6.1 Sol, low");
	assert.equal(modelLabel(auto, sol, "off"), "Auto: GPT-6.1 Sol");
	assert.equal(modelLabel(auto, auto, "low"), "Auto, low", "no route known yet: never 'Auto: Auto'");
	assert.equal(modelLabel(auto, undefined, "low"), "Auto, low");
	assert.equal(modelLabel(sol, sol, "high"), "gpt-6.1-sol high");
	assert.equal(modelLabel(undefined, undefined), "no-model");
});

