// @area tools @speed commit
// brook 2026-12-06 (handoff "routing + config", item d): "One-time migration: rewrite stored model ids pix-* to phi-* in
// ~/.pi/agent/sessions/**/*.jsonl (model_change and session entries) and in ~/.pi/agent/settings.json. Stream-edit; don't
// load whole files into memory (there are 100+ MB files). Hard cut, no aliases."
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "../../scripts/migrate-model-ids.mjs";

test("model_change and session entries move to phi-*; other lines, other text and clean files are left alone", async () => {
	const agent = mkdtempSync(join(tmpdir(), "phi-migrate-")), dir = join(agent, "sessions", "--x--", "sub");
	mkdirSync(dir, { recursive: true });
	const lines = [
		{ type: "session", id: "s", provider: "pix-anthropic", model: "pix-anthropic/claude-opus-5-5" },
		{ type: "model_change", id: "m", provider: "pix-codex", modelId: "gpt-6.2-sol" },
		{ type: "message", message: { role: "user", content: "keep the words pix-anthropic here" } },
		{ type: "model_change", id: "n", provider: "anthropic", modelId: "x" },
	];
	const f = join(dir, "a.jsonl"), clean = join(dir, "b.jsonl");
	writeFileSync(f, lines.map(l => JSON.stringify(l)).join("\n") + "\n");
	writeFileSync(clean, JSON.stringify(lines[3]) + "\n");
	const before = statSync(clean).mtimeMs;
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: "pix-anthropic", defaultModel: "claude-opus-5-5", enabledModels: ["pix-auto/auto", "pix-codex/gpt-6.2-sol", "other/x"], theme: "t" }));
	assert.deepEqual(await migrate(agent, true), { files: 1, settings: true }, "--dry counts");
	assert.match(readFileSync(f, "utf8"), /pix-codex/, "--dry writes nothing");
	assert.deepEqual(await migrate(agent), { files: 1, settings: true });
	const out = readFileSync(f, "utf8").trimEnd().split("\n").map(l => JSON.parse(l));
	assert.deepEqual([out[0].provider, out[0].model, out[1].provider], ["phi-anthropic", "phi-anthropic/claude-opus-5-5", "phi-codex"]);
	assert.equal(out[2].message.content, "keep the words pix-anthropic here", "message text is not a stored model id");
	assert.ok(readFileSync(f, "utf8").endsWith("\n"));
	assert.equal(statSync(clean).mtimeMs, before, "a file with nothing to change is not rewritten");
	const s = JSON.parse(readFileSync(join(agent, "settings.json"), "utf8"));
	assert.deepEqual([s.defaultProvider, s.enabledModels, s.theme], ["phi-anthropic", ["phi-auto/auto", "phi-codex/gpt-6.2-sol", "other/x"], "t"]);
	assert.deepEqual(await migrate(agent), { files: 0, settings: false }, "a second run changes nothing");
});
