// @area chat @speed pr
// @passes-on-base 2027-01-02 taken over from phi's add-on, which tested phi's page; the page itself did not change
// brook 11-05: every card in a chat is one component: a tool, a session's message, a note. Same left edge, width and corner; only
// the tint differs. An older Mac sends a session's message in the folded "quiet" form: still the same card, without its boilerplate.
import assert from "node:assert/strict";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { remoteMessages } from "../../../plugins/remote/session/remote-state.ts";

const card = (kind, text) => `<div class="msgcard ${kind}"><div class="mc-head"><b>tools</b></div><div class="mc-body plain">${text}</div></div>`;
const messages = [
	...remoteMessages([
		{ role: "user", content: "status?", timestamp: 1 },
		{ role: "assistant", content: [{ type: "toolCall", id: "b1", name: "bash", arguments: { command: "ls" } }], timestamp: 2 },
		{ role: "toolResult", toolCallId: "b1", content: [{ type: "text", text: "a" }], timestamp: 3 },
	]),
	{ id: "chat", role: "system", text: "", html: card("mc-chat", "PR #26 is merged.") }, { id: "note", role: "system", text: "", html: card("mc-note", "bash ran 10 min with no output.") },
	{ id: "old", role: "system", text: '[chat chat from session "for-you", thread 62de3c33]\n\nx111 stuck at 129k.\n\nReply with chat send to="for-you" thread="62de3c33" if you need to.', html: '<details class="loop-ctx quiet"><summary>Note from for-you</summary><pre>x</pre></details>' },
	{ id: "z", role: "assistant", text: "done" },
];
const CARDS = { tool: "details.tool.ok", chat: ".msgcard.mc-chat >> nth=0", note: ".msgcard.mc-note", old: ".msgcard.mc-chat >> nth=1" };
useBrowser();

for (const [name, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) test(`one card family (${name}): same left edge, width and corner; each kind has its tint`, async t => {
	const token = "f".repeat(32), hub = await startRemoteHub({ token, port: 0 }); t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "work", named: true, cwd: "/tmp", busy: false, messages }) });
	const page = await newPage(t, { viewport, hasTouch: name !== "monitor" });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	await page.goto(`${base}/#token=${token}`); await page.locator(CARDS.old).waitFor();
	const look = {};
	for (const [k, s] of Object.entries(CARDS)) look[k] = await page.locator(s).evaluate(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return { x: Math.round(r.x), width: Math.round(r.width), corner: c.borderTopRightRadius, tint: c.backgroundColor }; });
	for (const k of Object.keys(CARDS)) { assert.equal(look[k].x, look.tool.x, `${k}: left edge`); assert.ok(Math.abs(look[k].width - look.tool.width) <= 1, `${k}: ${look[k].width} wide, a tool is ${look.tool.width}`); assert.equal(look[k].corner, look.tool.corner, `${k}: corner`); }
	assert.equal(new Set([look.tool.tint, look.chat.tint, look.note.tint]).size, 3, "each kind has its own tint"); assert.equal(look.old.tint, look.chat.tint);
	assert.match(await page.locator(CARDS.old).innerText(), /^for-you\s+thread 62de3c33\s+x111 stuck at 129k\.$/, "the old form becomes the same card, its boilerplate hidden");
});
