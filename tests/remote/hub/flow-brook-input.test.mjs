// @area chat @speed pr
// Rule: right before the remote plugin calls pi.sendUserMessage for a message typed in the phone composer (the hub's
// authenticated POST /prompt), it emits pi.events "phi:brook-input" {text}, once, with exactly that text. Nothing else
// emits it: a plugin's hub queue() (subagent runner, alerts, 4u batches), a quiet note(), and another extension's own
// sendUserMessage (a chat note) all reach Pi as input source "extension" too, but never as brook.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import registerRemote from "../../../plugins/remote/index.ts";
import { BROOK_INPUT } from "../../../plugins/core/brook-input.ts";
import { sessionHub } from "../../helpers/session-hub.mjs";
import { piSession, say } from "../../helpers/pi-session.mjs";

test("a phone send emits phi:brook-input once with its exact text; a hub queue, a note and another extension's send emit nothing", async t => {
	const dir = await mkdtemp(join(tmpdir(), "phi-brook-input-"));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token");
	let hubCtx;
	const hub = await sessionHub(t, tokenPath, { plugins: [ctx => { hubCtx = ctx; return {}; }] });
	const emitted = [], inputs = [];
	let api;
	const h = await piSession(t, ({ context }) => say(`echo ${context.messages.length}`), {
		tools: [], extensions: [pi => {
			api = pi;
			pi.events.on(BROOK_INPUT, d => emitted.push({ ...d, inputsBefore: inputs.length }));
			pi.on("input", e => { inputs.push(e.text); return { action: "continue" }; });
		}, pi => registerRemote(pi, { port: hub.port, tokenPath, transports: [] })],
	});
	await h.session.prompt("/rc");
	const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
	const id = h.session.sessionManager.getSessionId();
	const userTexts = () => h.session.messages.filter(m => m.role === "user").map(m => JSON.stringify(m.content));
	const arrived = text => h.until(() => userTexts().some(c => c.includes(text)) && !h.session.isStreaming);

	const typed = "  ship the fix now, please  ";
	assert.equal((await fetch(`http://127.0.0.1:${hub.port}/api/sessions/${id}/prompt`, { method: "POST", headers, body: JSON.stringify({ cid: "cid-brook-001", text: typed }) })).status, 202);
	await arrived("ship the fix now");
	assert.deepEqual(emitted, [{ text: typed.trim(), inputsBefore: 0 }], "once, with the text as queued, before its input event");
	assert.deepEqual(inputs, [typed.trim()], "the next input event carries exactly that text");

	emitted.length = 0;
	// The note is queued first, so it reaches Pi in the same poll and joins the queued prompt's turn.
	assert.ok(hubCtx.note(id, "chat note: tools replied"), "a quiet note");
	assert.ok(hubCtx.queue(id, "subagent finished: all green"), "a plugin's queue() (subagent runner, alert, 4u)");
	await arrived("subagent finished");
	assert.ok(h.session.messages.some(m => JSON.stringify(m.content ?? "").includes("chat note: tools replied")), "the note reached Pi");
	api.sendUserMessage("alert: disk almost full");
	await arrived("alert: disk almost full");
	assert.deepEqual(emitted, [], "nothing but the phone composer emits it");
});
