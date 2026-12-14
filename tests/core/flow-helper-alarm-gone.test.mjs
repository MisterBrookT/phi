// @area background/subagents @speed commit
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-10: delete the separate "Helper stuck" alarm; the tracker's 30->60 quiet check (background/subagent-snapshot.ts
// "Looks stuck") is the one rule for helpers. Keep "active 3m ago".
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { subagentLine, subagentStale } from "../../plugins/core/subagent-line.ts";

const root = new URL("../..", import.meta.url).pathname;
test("no Helper stuck alarm: no stuckReason/stuckHelperPrompt, no helper-stuck event, no 'stuck: <why>' suffix", async () => {
	const helpers = await import("../../plugins/remote/session/remote-helpers.ts");
	for (const k of ["stuckReason", "stuckHelperPrompt", "STUCK_NO_START_MS", "STUCK_ATTENTION_MS"]) assert.equal(helpers[k], undefined, k);
	assert.ok(!existsSync(root + "plugins/core/helper-stuck.ts"));
	for (const f of ["plugins/remote/index.ts"]) assert.doesNotMatch(readFileSync(root + f, "utf8"), /HELPER_STUCK|helper-stuck|stuckHelperPrompt/, f);
	assert.equal(subagentLine({ agent: "worker", task: "A", running: true, idleMs: 180000, stuck: "no tool call" }, 0), "worker  A  active 3m ago");
	assert.equal(subagentStale({ agent: "worker", task: "A", idleMs: 33000, stuck: "x" }), false);
	assert.equal(subagentStale({ agent: "worker", task: "A", idleMs: 121000 }), true);
});
