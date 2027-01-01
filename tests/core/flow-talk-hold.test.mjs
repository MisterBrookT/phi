// @area chat @speed pr
// 2027-01-02: the /talk queue has one owner, the add-on with /talk; phi kept a second copy of its code on a shared global. Rule: before phi
// writes an input that may wait (its kind's holdInTalk) it asks on the session's bus. `held: true` = the other side has it, whole, and phi
// sends nothing. Any other answer, or none = phi sends it itself, so nothing is lost with no add-on or an older one.
import assert from "node:assert/strict";
import test from "node:test";
import { injector, kindInjector } from "../../plugins/core/inject.ts";
import { registerMessageKind } from "../../plugins/core/message-kinds.ts";
import { piSession, say } from "../helpers/pi-session.mjs";

const MAY_WAIT = "[tide: 2 new]\nhigh water at 9", NOW = "[tide: tapped]\nbuoy 3";
registerMessageKind({ id: "tide", label: "tide", match: /^\[tide: /, customType: "tide-input", summary: () => undefined, holdInTalk: /^\[tide: \d+ new\]/ });

/** A real Pi session; `answer` = what the made-up add-on does with each question. */
async function session(t, answer) {
	const asked = []; let send, plain, own;
	const h = await piSession(t, () => say("ok"), { extensions: [pi => {
		pi.events.on("pix:talk:hold", q => { asked.push(structuredClone(q)); answer?.(q); });
		send = kindInjector(pi); plain = injector(pi, "other-input"); own = injector(pi, "tide-input", (m, o) => pi.sendMessage(m, o));
	}] });
	const got = () => h.session.messages.filter(m => m.role === "custom").map(m => m.content);
	return { h, asked, got, send, plain, own, turn: n => t.waitFor(() => assert.ok(h.session.isIdle && got().length === n), { timeout: 5000, interval: 10 }) };
}

test("held: phi sends nothing, and the other side got the whole message and how to send it", async t => {
	const s = await session(t, q => { q.held = true; });
	s.send(MAY_WAIT, { triggerTurn: true, deliverAs: "followUp" }); s.send(MAY_WAIT);
	s.send(NOW, { triggerTurn: true }); await s.turn(1);
	assert.deepEqual(s.got(), [NOW], "only the input that never waits");
	const message = { customType: "tide-input", content: MAY_WAIT, display: true, details: { inject: { kind: "tide", summary: "2 new" } } };
	assert.deepEqual(s.asked, [{ message, options: { triggerTurn: true, deliverAs: "followUp" } }, { message, options: undefined }]);
	assert.equal(s.h.requests.length, 1, "the held ones started no turn");
});

for (const [name, answer] of [["nobody answers", undefined], ["talk is off", () => {}], ["an answer that is not true", q => { q.held = "later"; }], ["the other side fails", () => { throw new Error("broken"); }]])
	test(`not held (${name}): phi sends it once and it starts its turn`, async t => {
		t.mock.method(console, "error", () => {});
		const s = await session(t, answer);
		s.send(MAY_WAIT, { triggerTurn: true }); await s.turn(1);
		assert.deepEqual(s.got(), [MAY_WAIT]); assert.equal(s.asked.length, 1); assert.equal(s.h.requests.length, 1);
	});

test("an input with no waiting rule, or one with a sender of its own, is never asked about", async t => {
	const s = await session(t, q => { q.held = true; });
	s.plain({ kind: "other", summary: "x", text: MAY_WAIT }); s.own({ kind: "tide", summary: "x", text: MAY_WAIT });
	assert.deepEqual([s.got().length, s.asked], [2, []]);
});
