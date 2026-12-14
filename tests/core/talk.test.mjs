// @area chat @speed commit
// @passes-on-base repo split (2026-12-11): cases of the plugins that moved to phi-personal went with them; the base cases are unchanged
// /talk (brook 11-08): while on, job reports and session replies queue instead of interrupting; footer shows "talk";
// /talk again delivers the queue at once.
import test from "node:test";
import assert from "node:assert/strict";
import { setTalk, talkSend, talkText, talkOn } from "../../plugins/core/talk.ts";

test("talk on holds messages; off delivers them all at once, one turn at the end", () => {
	const sent = [], send = (m, o) => sent.push([m.content, o]);
	setTalk(false);
	talkSend(send, { customType: "x", content: "now" }, { triggerTurn: true, deliverAs: "followUp" });
	assert.equal(sent.length, 1, "off: straight through");
	assert.equal(setTalk().on, true);
	assert.equal(talkText(), "talk mode");
	talkSend(send, { customType: "phi-background", content: "job done" }, { triggerTurn: true, deliverAs: "followUp" });
	talkSend(send, { customType: "phi-chat", content: "reply" }, { triggerTurn: false });
	assert.equal(sent.length, 1, "on: held");
	assert.equal(talkText(), "talk mode" /* brook 11-09: no queued count */);
	const r = setTalk();
	assert.deepEqual(r, { on: false, delivered: 2 });
	// brook 11-11: one batch message listing them all (was one message each).
	assert.equal(sent.length, 2); assert.match(sent[1][0], /job done[\s\S]*reply/); assert.deepEqual(sent[1][1], { triggerTurn: true, deliverAs: "followUp" });
	assert.equal(talkText(), ""); assert.equal(talkOn(), false);
});

test("off with nothing waiting starts no turn", () => {
	const sent = [];
	setTalk(true); const r = setTalk(false);
	assert.deepEqual(r, { on: false, delivered: 0 }); assert.equal(sent.length, 0);
});



// brook 11-09 (4u 4350bb68): "talk mode" did not show right after /talk. Turning it on or off calls the listener at once,
// which sets the phi-talk status (Pi repaints the footer on a status change), so no wait for the next repaint.
test("/talk repaints at once: the talk listener fires on every change", async () => {
	const T = await import("../../plugins/core/talk.ts");
	let calls = 0; T.onTalkChange(() => calls++);
	T.setTalk(true); assert.equal(calls, 1); assert.equal(T.talkText(), "talk mode");
	T.setTalk(false); assert.equal(calls, 2); assert.equal(T.talkText(), "");
});
