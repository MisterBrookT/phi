// @area relay/pins @speed pr
// tools 2026-12-28 (brook: a stop of his own is no failure): "muted grey Stopped for a confirmed user stop (Esc or stop button), not red
// interrupted. Keep real failures red even alongside a stop; don't infer a user stop from missing output alone."
// Rule: Esc and the page's stop note which calls were open; a reload's stop, and an Esc that stops nothing, note nothing.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";

const dir = mkdtempSync(join(tmpdir(), "stop-"));
Object.assign(process.env, { STATE_EVENTS: join(dir, "events"), PHI_PACKAGES: "" });
const { startRecordedPi, until } = await import("../../helpers/tui-recorder.mjs");
const { branchMessages, remoteMessages, USER_STOP } = await import("../../../plugins/remote/session/remote-state.ts");
const { toolSummaryRenderer } = await import("../../../plugins/core/tool-summary.ts");
const { trackUserStop } = await import("../../../plugins/remote/session/user-stop.ts");
test.after(() => rmSync(dir, { recursive: true, force: true }));

/** One turn of a real Pi: a command that fails by itself, then one that runs until `end` stops the turn. -> its calls as the page gets them. */
async function turn(end) {
	const pi = await startRecordedPi({ tools: null, env: { PHI_REMOTE_AUTOSTART: "0" } }), session = pi.runtime.session, entries = () => session.sessionManager.getEntries();
	try {
		session.agent.state.model = pi.faux.getModel();
		pi.faux.setResponses([fauxAssistantMessage(fauxToolCall("bash", { command: "exit 3" }, { id: "bad" }), { stopReason: "toolUse" }), fauxAssistantMessage(fauxToolCall("bash", { command: "echo up; sleep 30" }, { id: "long" }), { stopReason: "toolUse" })]);
		pi.mode.ui.handleTerminalInput("\x1b"); // nothing runs yet: this Esc stops nothing
		let up = false; const off = session.subscribe(e => { if (e.type === "tool_execution_update" && e.toolCallId === "long") up = true; });
		const done = session.prompt("go"); await until(() => up, 10_000, "the long command");
		off(); end(pi); await done;
		return { stops: entries().filter(e => e.customType === USER_STOP).map(e => e.data), tools: remoteMessages(branchMessages(entries())).flatMap(m => m.tools ?? []).map(t => [t.id, !!t.isError, !!t.stopped]) };
	} finally { await pi.stop(); }
}

test("Esc: the command it cut is stopped, the one that failed before stays failed", async () => {
	const { stops, tools } = await turn(pi => pi.mode.ui.handleTerminalInput("\x1b"));
	assert.deepEqual(stops.map(s => [s.calls, typeof s.timestamp]), [[["long"], "number"]]);
	assert.deepEqual(tools, [["bad", true, false], ["long", true, true]]);
});

test("a stop that is not his, as a reload makes it, notes nothing: the cause stays unknown", async () => {
	const { stops, tools } = await turn(pi => { void pi.runtime.session.abort(); });
	assert.deepEqual(stops, []); assert.deepEqual(tools, [["bad", true, false], ["long", true, false]]);
});

test("the page's stop button notes the stop too; a call half written when it came is stopped", () => {
	const on = {}, saved = [], ctl = new AbortController(), pi = { on: (n, f) => { on[n] = f; }, appendEntry: (customType, data) => saved.push({ type: "custom", customType, data }) };
	let told = 0;
	const stop = trackUserStop(pi, () => { told++; }), cut = { role: "assistant", stopReason: "aborted", timestamp: 7, content: [{ type: "toolCall", id: "half", name: "bash", arguments: {} }] };
	on.agent_start(); stop({ signal: ctl.signal, abort: () => ctl.abort() }); on.message_end({ message: cut }); on.agent_end();
	assert.equal(told, 1, "the page hears of it at once");
	assert.deepEqual(saved.map(s => s.data), [{ calls: [], timestamp: 7 }]);
	assert.equal(remoteMessages(branchMessages([{ type: "message", message: cut }, ...saved]))[0].tools[0].stopped, true);
	assert.equal(remoteMessages(branchMessages([{ type: "message", message: cut }]))[0].tools[0].stopped, undefined, "without the note nobody guesses");
});

// 2026-12-28: phi's short "aborted" row skipped Pi's renderer, which stops the row's one-second clock at the final result: each stopped
// command kept redrawing its row until Pi ended.
test("an aborted row lets Pi's renderer finish first", () => {
	const seen = [], row = toolSummaryRenderer("bash", () => ({ renderResult: r => { seen.push(r); return "pi's"; } })), aborted = { content: [{ type: "text", text: "Command aborted" }] };
	const drawn = row.renderResult(aborted, { isPartial: false }, { fg: (_c, s) => s }, { isError: true });
	assert.deepEqual(seen, [aborted]); assert.match(drawn.render(40).join(""), /^aborted/);
});
