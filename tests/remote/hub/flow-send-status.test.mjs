// @area chat @speed pr
// brook 2026-12-19 (v2 audit, via desk): "the chat-page send bug brook hits: a message sometimes doesn't arrive and nothing
// says so". Every message the page sends shows a status: sending, delivered (Pi confirmed it took it), or failed with a
// Retry; the hub dedupes by id so Retry never sends twice; messages sent while the hub or Pi is away are queued and
// delivered when it is back (or shown failed after a timeout), never silently lost.
// Cause (relay.log + access.log 12-19): the hub kept a queued message only in memory, on the session's record. A hub
// handoff or restart, or the stale sweep dropping a session whose Pi was reconnecting, threw the queue away after the
// POST had already answered 202, so the page showed the message as sent and it never reached Pi.
//  S1 a message queued when the hub restarts reaches Pi once, from the next hub process (phi.db kv remote-queue);
//  S2 a message queued for a session the hub drops as stale (Pi reconnecting) is handed over when it registers again,
//     and a message sent while it is away waits too;
//  S3 Retry of a message the hub lost re-queues it once; Retry of one still queued or taken by Pi is a no-op;
//  S4 the page (iPhone, iPad, monitor): Sending -> Sent -> Delivered under the bubble; Pi gone: "Not sent" and Retry
//     delivers it once.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

// A keep-alive socket to the closed hub can reset once after a restart on the same port: try again on a fresh one.
const fetch = async (url, init) => { try { return await globalThis.fetch(url, init); } catch { return globalThis.fetch(url, init); } };
const token = "s".repeat(32), auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

async function rig(t, extra = {}) {
	const phiHome = await mkdtemp(join(tmpdir(), "phi-send-status-")); t.after(() => rm(phiHome, { recursive: true, force: true, maxRetries: 5 }));
	const opts = { token, port: 0, home: phiHome, phiHome, ...extra };
	const r = { hub: await startRemoteHub(opts) };
	t.after(() => r.hub.close());
	r.base = () => `http://127.0.0.1:${r.hub.port}`;
	r.state = { name: "w", named: true, cwd: phiHome, busy: false, messages: [{ id: "1-0", role: "user", text: "hi" }] };
	r.put = (id, b = {}) => { r.state = { ...r.state, ...b }; return fetch(`${r.base()}/agent/${id}`, { method: "PUT", headers: auth, body: JSON.stringify(r.state) }); };
	r.send = (id, cid, more = {}) => fetch(`${r.base()}/api/sessions/${id}/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ cid, text: "msg " + cid, ...more }) });
	r.poll = async id => (await fetch(`${r.base()}/agent/${id}/next?wait=0`, { headers: auth }).then(x => x.json())).prompts.map(p => p.cid);
	r.restart = async () => { const port = r.hub.port; await r.hub.close(); r.hub = await startRemoteHub({ ...opts, port }); };
	return r;
}

test("S1 hub restart mid-send: the queued message reaches Pi exactly once from the next hub", async t => {
	const r = await rig(t);
	await r.put("s1");
	assert.equal((await r.send("s1", "cid-restart-1")).status, 202);
	await r.restart();
	assert.equal((await r.send("s1", "cid-restart-1")).status, 404, "the new hub does not know the session until its Pi registers again");
	await r.put("s1");
	assert.deepEqual(await r.poll("s1"), ["cid-restart-1"], "delivered after the restart");
	assert.equal((await (await r.send("s1", "cid-restart-1")).json()).duplicate, true, "the page's outbox retry is not queued again");
	await r.restart(); await r.put("s1");
	assert.deepEqual(await r.poll("s1"), [], "taken once: a second restart does not replay it");
});

test("S2 Pi reconnecting (dropped as stale): queued and away-time messages wait for it", async t => {
	const r = await rig(t, { timing: { staleMs: 150, sweepMs: 50 } });
	await r.put("s2");
	assert.equal((await r.send("s2", "cid-stale-1")).status, 202);
	await new Promise(x => setTimeout(x, 400));
	assert.equal((await fetch(`${r.base()}/api/sessions`, { headers: auth }).then(x => x.json())).length, 0, "dropped as stale");
	const away = await r.send("s2", "cid-stale-2");
	assert.equal(away.status, 202, "a session that just went quiet still takes a message");
	assert.equal((await away.json()).away, true);
	assert.equal((await (await r.send("s2", "cid-stale-2")).json()).duplicate, true);
	await r.put("s2");
	assert.deepEqual(await r.poll("s2"), ["cid-stale-1", "cid-stale-2"], "both, once, in order");
	assert.equal((await r.send("never-seen", "cid-none-1")).status, 404, "a session the hub never had is still unknown");
});

test("S3 Retry: a lost message is queued again once; a queued or taken one is not", async t => {
	const r = await rig(t);
	await r.put("s3");
	await r.send("s3", "cid-retry-1");
	assert.equal((await (await r.send("s3", "cid-retry-1", { retry: true })).json()).duplicate, true, "still queued: no second copy");
	assert.deepEqual(await r.poll("s3"), ["cid-retry-1"]);
	// The Mac took it but lost it (a Pi reload before it landed): Pi does not list it as got.
	assert.equal((await (await r.send("s3", "cid-retry-1")).json()).duplicate, true, "a plain retry stays a no-op");
	const again = await (await r.send("s3", "cid-retry-1", { retry: true })).json();
	assert.equal(again.duplicate, undefined, "Retry queues it again");
	assert.equal((await (await r.send("s3", "cid-retry-1", { retry: true })).json()).duplicate, true, "a second Retry while queued: no copy");
	assert.deepEqual(await r.poll("s3"), ["cid-retry-1"]);
	await r.put("s3", { got: ["cid-retry-1"] });
	assert.equal((await (await r.send("s3", "cid-retry-1", { retry: true })).json()).duplicate, true, "Pi took it: Retry does nothing");
	assert.deepEqual(await r.poll("s3"), []);
});

const SID = "phone-s";
async function page(t, viewport) {
	const r = await rig(t), browser = await chromium.launch();
	t.after(() => browser.close());
	await r.put(SID, { messages: Array.from({ length: 6 }, (_, i) => ({ id: `${1000 + i}-${i}`, role: i % 2 ? "assistant" : "user", text: `msg ${i}` })) });
	const ctx = await browser.newContext({ viewport, hasTouch: viewport.width < 1900 }), p = await ctx.newPage();
	await p.addInitScript(sid => { localStorage.phiRemoteSession = sid; }, SID);
	await p.goto(`${r.base()}/#token=${token}`);
	await p.getByText("msg 5").waitFor();
	const send = async text => { await p.fill("#input", text); await p.evaluate(() => document.getElementById("form").requestSubmit()); };
	const state = text => p.evaluate(t => [...document.querySelectorAll("#messages .msg.user.pending, #steers .msg")].find(e => e.textContent.includes(t))?.querySelector(".send-state")?.textContent ?? "", text);
	return { r, p, ctx, send, state };
}

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`S4 (${layout}): a sent message shows Sending, then Sent, then Delivered`, async t => {
		const s = await page(t, viewport);
		let release; const held = new Promise(x => { release = x; });
		await s.ctx.route("**/prompt", async route => { await held; await route.continue(); });
		await s.send("status check one");
		await s.p.waitForFunction(() => document.querySelector("#messages .send-state")?.textContent === "Sending");
		await s.p.screenshot({ path: `.shots/send-status-sending-${viewport.width}.png` });
		release();
		await s.p.waitForFunction(() => document.querySelector("#messages .send-state")?.textContent === "Sent");
		const box = await s.p.locator("#messages .send-state").boundingBox(), bubble = await s.p.locator("#messages .msg.user.pending .bubble").boundingBox();
		assert.ok(box.y >= bubble.y + bubble.height - 1, "under the bubble");
		assert.ok(box.x + box.width <= bubble.x + bubble.width + 6, "right-aligned with it");
		const [cid] = await s.r.poll(SID);
		await s.r.put(SID, { got: [cid], busy: true });
		await s.p.waitForFunction(() => document.querySelector("#messages .send-state")?.textContent === "Delivered");
		await s.p.screenshot({ path: `.shots/send-status-delivered-${viewport.width}.png` });
	});

	test(`S4 (${layout}): Pi gone, the message fails with Not sent, and Retry delivers it once`, async t => {
		const s = await page(t, viewport);
		await s.p.evaluate(() => { window.__phiLostMs = 400; });
		await s.send("lost then retried");
		await s.p.waitForFunction(() => document.querySelector("#messages .send-state")?.textContent === "Sent");
		// Pi took it from the hub and lost it (its process reloaded before the turn): idle, never delivered.
		assert.equal((await s.r.poll(SID)).length, 1);
		await s.r.put(SID, { busy: false, messages: [...s.r.state.messages, { id: "9000-9", role: "assistant", text: "Newer turn." }] });
		await s.p.waitForFunction(() => /lost then retried/.test(document.getElementById("input").value), null, { timeout: 5000 });
		assert.match(await s.p.getAttribute("#connection", "data-note"), /Not sent/);
		// Retry (↑ again with the same text): the hub queues the lost copy again, exactly once.
		await s.p.evaluate(() => document.getElementById("form").requestSubmit());
		await s.p.waitForFunction(() => document.querySelector("#messages .send-state")?.textContent === "Sent");
		await s.p.evaluate(() => document.getElementById("form").requestSubmit());
		const got = await s.r.poll(SID);
		assert.equal(got.length, 1, "Retry delivers it once");
		await s.r.put(SID, { got });
		await s.p.waitForFunction(() => document.querySelector("#messages .send-state")?.textContent === "Delivered");
	});

	test(`S4 (${layout}): sent while the hub restarts, it waits as Sending and arrives once`, async t => {
		const s = await page(t, viewport);
		await s.r.restart(); // the new hub has not seen the session's Pi yet: /prompt answers 404
		await s.send("during the restart");
		await s.p.waitForFunction(() => document.querySelector("#messages .send-state")?.textContent === "Sending");
		await s.r.put(SID);
		await s.p.waitForFunction(() => document.querySelector("#messages .send-state")?.textContent === "Sent", null, { timeout: 10_000 });
		const got = await s.r.poll(SID);
		assert.equal(got.length, 1, "arrives once");
		await s.r.put(SID, { got });
		await s.p.waitForFunction(() => document.querySelector("#messages .send-state")?.textContent === "Delivered");
	});
}
