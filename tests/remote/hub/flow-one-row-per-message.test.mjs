// @area chat @speed pr
// brook 11-09 (iPad): "the message i sent happened twice in our session, we also handled this much times before...
// inconsistency again. This time, pls handle these. Add test".
// One row per sent message, whatever path its copies take: the phone's own copy while sending, the Mac's echo,
// a reconnect replay, a resume after an app switch, a message queued while Pi works and delivered later.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const SID = process.env.ONE_ROW_SID ?? "phi-foryou";
const TEXT = "Okay, now do we in talk mode? \nI cannot see it in status line. Which i asked yesterday.";
// The page saves its session cache (localStorage phiS:<id>) 300 ms after a render; wait for the message, not a fixed time.
const cached = (page, id) => page.waitForFunction(([k, id]) => (localStorage[k] || "").includes(id), ["phiS:" + SID, id]);
const count = page => page.evaluate(() => [...document.querySelectorAll("#messages .msg.user, #messages .steer-line, #steers .msg")].filter(e => e.textContent.includes("cannot see it in status line")).length);

async function setup(t, viewport) {
	const token = "o".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
	const msgs = Array.from({ length: 30 }, (_, i) => ({ id: `${1000 + i}-${i}`, role: i % 2 ? "assistant" : "user", text: `msg ${i}` }));
	let state = { name: "4u", named: true, cwd: "/tmp", busy: false, messages: msgs, commands: [{ name: "talk" }] };
	const put = b => { state = { ...state, ...b }; return fetch(`${base}/agent/${SID}`, { method: "PUT", headers: h, body: JSON.stringify(state) }); };
	await put({});
	const prompts = []; // what the Mac receives
	const poll = async () => { const r = await fetch(`${base}/agent/${SID}/next?wait=0`, { headers: h }).catch(() => null); if (r?.ok) { const j = await r.json().catch(() => null); if (j?.prompts) prompts.push(...j.prompts); else if (j) prompts.push(j); } };
	const ctx = await browser.newContext({ viewport, hasTouch: viewport.width < 1900 }), page = await ctx.newPage();
	await page.addInitScript(sid => { localStorage.phiRemoteSession = sid; localStorage.phiFyChat = "1"; }, SID);
	await page.goto(`${base}/#token=${token}`);
	await page.getByText("msg 29").waitFor();
	const send = async () => { await page.fill("#input", TEXT); await page.evaluate(() => document.getElementById("form").requestSubmit()); await page.waitForFunction(() => !document.getElementById("input").value); };
	return { page, ctx, put, msgs, send, poll, prompts, state: () => state };
}
const tool = (i, n) => ({ id: `${2000 + i}-${40 + i}`, role: "assistant", text: "", tools: [{ id: "t" + i, name: "bash", input: "ls", output: "x" }] });
const user = (ts, idx) => ({ id: `${ts}-${idx}`, role: "user", text: TEXT });

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`one row (${layout}): the phone's copy plus the Mac's echo`, async t => {
		const s = await setup(t, viewport);
		await s.send(); assert.equal(await count(s.page), 1, "while sending");
		await s.put({ busy: true, messages: [...s.msgs, user(5000, 30)] }); await s.page.waitForTimeout(400);
		assert.equal(await count(s.page), 1, "echo arrived");
		await s.put({ busy: false, messages: [...s.msgs, user(5000, 30), { id: "5001-31", role: "assistant", text: "No." }] }); await s.page.getByText("No.").waitFor();
		assert.equal(await count(s.page), 1, "turn done");
	});

	test(`one row (${layout}): sent while Pi works, queued, delivered after tool calls (steer and follow-up)`, async t => {
		const s = await setup(t, viewport);
		await s.put({ busy: true, streaming: "working" });
		await s.send(); assert.equal(await count(s.page), 1, "queued row");
		const tools = [tool(1), tool(2), tool(3)];
		for (let i = 1; i <= 3; i++) { await s.put({ busy: true, messages: [...s.msgs, ...tools.slice(0, i)] }); await s.page.waitForTimeout(250); assert.equal(await count(s.page), 1, `tool ${i}`); }
		// Pi delivers it after the tools; then the turn goes on and more messages arrive.
		const after = [...s.msgs, ...tools, user(6000, 50)];
		await s.put({ busy: true, messages: after }); await s.page.waitForTimeout(300); assert.equal(await count(s.page), 1, "delivered");
		await s.put({ busy: true, messages: [...after, tool(4), tool(5)] }); await s.page.waitForTimeout(300); assert.equal(await count(s.page), 1, "after more tools");
		await s.put({ busy: false, messages: [...after, tool(4), tool(5), { id: "7000-60", role: "assistant", text: "Done here." }] }); await s.page.getByText("Done here.").waitFor();
		assert.equal(await count(s.page), 1, "turn done");
	});

	test(`one row (${layout}): the Mac's echo lands before the send call returns, and a retry`, async t => {
		const s = await setup(t, viewport);
		let first = true;
		await s.ctx.route("**/prompt", async r => { if (first) { first = false; await s.put({ busy: true, messages: [...s.msgs, user(5000, 30)] }); await new Promise(x => setTimeout(x, 300)); return r.abort(); } return r.continue(); });
		await s.send(); await s.page.waitForTimeout(2500);
		assert.equal(await count(s.page), 1);
	});

	test(`one row (${layout}): a reconnect replay and a resume after an app switch`, async t => {
		const s = await setup(t, viewport);
		await s.send(); await s.put({ busy: true, messages: [...s.msgs, user(5000, 30)] }); await s.page.waitForTimeout(400);
		await s.put({ busy: true, messages: [...s.msgs, user(5000, 30), tool(1)] }); await cached(s.page, tool(1).id);
		// The stream drops and replays the whole session.
		await s.page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
		await s.page.evaluate(() => { Object.defineProperty(document, "hidden", { value: false, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("pageshow")); });
		await s.page.waitForTimeout(800); assert.equal(await count(s.page), 1, "reconnect");
		await s.page.reload(); await s.page.getByText("msg 29").waitFor(); await s.page.waitForTimeout(800);
		assert.equal(await count(s.page), 1, "resume (page discarded and reloaded)");
		if (layout === "iPad") await s.page.screenshot({ path: ".shots/one-row-1180.png" });
	});
}

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`one row (${layout}): a full session (200-message window) slides as the echo and tool calls arrive`, async t => {
		const s = await setup(t, viewport);
		const full = Array.from({ length: 200 }, (_, i) => ({ id: `${1000 + i}-${i}`, role: i % 2 ? "assistant" : "user", text: `msg ${i}` }));
		await s.put({ messages: full }); await s.page.getByText("msg 199").waitFor();
		await s.send();
		const win = extra => { const all = [...full, ...extra]; return all.slice(-200); };
		const u = { id: "9000-200", role: "user", text: TEXT };
		await s.put({ busy: true, messages: win([u]) }); await s.page.waitForTimeout(300);
		assert.equal(await count(s.page), 1, "echo");
		const ts = [1, 2, 3].map(i => ({ id: `${9000 + i}-${200 + i}`, role: "assistant", text: "", tools: [{ id: "t" + i, name: "bash", input: "ls", output: "x" }] }));
		for (let i = 1; i <= 3; i++) { await s.put({ busy: true, messages: win([u, ...ts.slice(0, i)]) }); await s.page.waitForTimeout(250); assert.equal(await count(s.page), 1, `tool ${i}`); }
		await cached(s.page, ts[2].id); await s.page.reload(); await s.page.getByText("msg 199").first().waitFor().catch(() => {}); await s.page.waitForTimeout(800);
		assert.equal(await count(s.page), 1, "resume");
	});
}

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`one row (${layout}): an earlier send that never became a chat message (/talk) does not steal the next one's echo`, async t => {
		const s = await setup(t, viewport);
		await s.page.fill("#input", "/talk"); await s.page.evaluate(() => document.getElementById("form").requestSubmit()); await s.page.waitForFunction(() => !document.getElementById("input").value);
		await s.page.waitForTimeout(300);
		await s.poll(); await s.put({ delivered: Object.fromEntries(s.prompts.filter(p => p?.cid).map(p => [p.cid, ""])) });
		await s.send(); await s.page.waitForTimeout(200); await s.poll();
		const cid = s.prompts.filter(p => p?.cid).at(-1).cid;
		await s.put({ busy: true, messages: [...s.msgs, user(5000, 30), tool(1), tool(2)], delivered: { ...s.state().delivered, [cid]: 5000 } });
		await s.page.waitForTimeout(500);
		assert.equal(await count(s.page), 1, "brook's message once");
		assert.equal(await s.page.locator("#messages .msg.user", { hasText: "/talk" }).count() + await s.page.locator("#steers .msg", { hasText: "/talk" }).count(), 0, "the /talk send is settled, not left as a row");
		if (layout === "iPad") await s.page.screenshot({ path: ".shots/one-row-1180.png" });
	});
}

// brook 11-09 (iPad 17:18): "there is old message shown here. In the end of our chat session. This kinda problem, fix them."
// A message the Mac never took (a reload dropped it) sat forever as the last row, below newer turns. Once the session is
// idle and the Mac has not delivered it, it is not sent: no row in the chat, its text back in the box with "Not sent".
for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`no stale row (${layout}): a message the Mac never delivered leaves the chat and goes back to the box`, async t => {
		const s = await setup(t, viewport);
		await s.page.evaluate(() => { window.__phiLostMs = 600; });
		await s.send(); assert.equal(await count(s.page), 1, "while sending");
		// The Mac takes it, then reloads before it lands: newer turns arrive, the message never does, and the session goes idle.
		// (12-19: a message still in the hub's queue is not lost; it shows "Sent" until Pi takes it, flow-send-status.)
		await s.poll();
		await s.put({ busy: false, messages: [...s.msgs, { id: "8000-30", role: "assistant", text: "Newer turn." }] });
		await s.page.getByText("Newer turn.").waitFor();
		await s.page.waitForFunction(() => /cannot see it in status line/.test(document.getElementById("input").value), null, { timeout: 5000 });
		assert.equal(await count(s.page), 0, "no stale row below the newest turn");
		assert.match(await s.page.inputValue("#input"), /cannot see it in status line/, "the text is back in the box");
		assert.match(await s.page.getAttribute("#connection", "data-note"), /Not sent/, "brook 12-03: in the top-right status corner, where Reconnecting shows");
		assert.doesNotMatch(await s.page.textContent("#composerStatus"), /Not sent/, "not above the composer");
		const box = await s.page.locator("#connection").boundingBox(); assert.ok(box && box.y < 120, "top corner");
	});
}
