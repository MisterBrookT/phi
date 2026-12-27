// @area chat @speed pr
// brook 2026-12-28 (new session page; `tools`: "start Pi at the first typed letter"): Pi's own start is the longest wait after a send.
// Rules: the first letter starts one Pi; until the send it is no session anywhere (list, board, saved tree, restart record), also for
// the next hub; the send makes it one and it gets the message once; another folder or model, or 5 minutes without a send, closes it.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

useBrowser();
const token = "w".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const until = async (what, f) => { for (let i = 0; i < 300; i++) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 20)); } assert.fail(`timed out: ${what}`); };

/** A Pi as the hub sees one: it signs in, polls, signs in again when it is not registered, and quits on "close". */
function fakePi(base, id, cwd) {
	const pi = { id, took: [], closed: false }, at = `${base()}/agent/${id}`;
	const put = () => fetch(`${base()}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: "chat", named: false, pid: process.pid, cwd, busy: false, messages: [] }) });
	void (async () => {
		for (let first = true, pause = 0; !pi.closed; await new Promise(r => setTimeout(r, pause)), pause = 0) try { // like a real Pi: what fails is tried again
			if (first) { await put(); first = false; }
			const r = await fetch(`${base()}/agent/${id}/next?controls=1&got=${pi.took.map(p => p.cid).join(",")}`, { headers });
			if (pi.closed) return; if (r.status === 404) { await put(); continue; }
			for (const p of (await r.json()).prompts) if (p.action === "close") { pi.closed = true; await fetch(at, { method: "DELETE", headers }); } else pi.took.push(p);
		} catch { pause = 20; }
	})();
	return pi;
}
async function rig(t, options = {}) {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "warm-"))), pis = [], launched = [], registered = [];
	for (const d of ["alpha", "beta", "phi"]) mkdirSync(join(home, d));
	let hub; const base = () => `http://127.0.0.1:${hub.port}`;
	const start = async (port = 0) => { hub = await startRemoteHub({ token, port, home, phiHome: join(home, "phi"), sessionsDir: join(home, "saved"), transports: [], plugins: [], stopped: { panes: async () => pis.filter(p => !p.closed).map(p => p.id) }, onRegistered: open => { registered.push(...open.map(o => o.id)); }, launch: async (dir, _s, first) => { launched.push({ dir, ...first }); pis.push(fakePi(base, first.sessionId, dir)); }, ...options }); };
	await start(); t.after(async () => { for (const p of pis) p.closed = true; await hub.close(); });
	const listed = async () => (await (await fetch(`${base()}/api/sessions`, { headers })).json()).map(s => s.id);
	return { home, pis, launched, registered, listed, base, restart: async () => { const { port } = hub; await hub.close(); await start(port); } };
}
async function newChat(t, r) {
	const page = await newPage(t, { viewport: { width: 1180, height: 820 } }); page.setDefaultTimeout(6000);
	await page.addInitScript(p => { localStorage.phiLastFolder ??= p; }, join(r.home, "alpha"));
	await page.goto(`${r.base()}/#token=${token}`); await page.waitForFunction(() => sessionsLoaded);
	await page.evaluate(() => newSession()); return page;
}

test("the first letter starts Pi, unseen; the send makes it the session and it gets the message once", async t => {
	const r = await rig(t), page = await newChat(t, r);
	assert.equal(r.launched.length, 0, "opening the page starts nothing");
	await page.locator("#input").pressSequentially("hello there"); await until("a Pi", () => r.pis.length);
	const id = r.pis[0].id; await until("its poll", async () => (await fetch(`${r.base()}/api/sessions/${id}`, { headers })).status === 404);
	assert.deepEqual(await r.listed(), [], "not in the list");
	await page.locator("#input").press("Enter"); await until("the message", () => r.pis[0].took.length);
	await page.waitForFunction(id => current?.id === id, id);
	assert.deepEqual([r.launched.length, r.pis[0].took.map(p => p.text), await r.listed()], [1, ["hello there"], [id]]);
	assert.deepEqual(r.registered.filter(x => x !== id), []);
});

test("another folder starts another Pi and closes the first; no send closes it in the end", async t => {
	const r = await rig(t, { timing: { sweepMs: 50, warmMs: 900 } }), page = await newChat(t, r);
	await page.locator("#input").fill("h"); await until("a Pi", () => r.pis.length);
	await page.evaluate(p => setNew("path", p), join(r.home, "beta")); await until("the second", () => r.pis.length === 2);
	await until("the first closes", () => r.pis[0].closed); assert.equal(r.launched[1].dir, join(r.home, "beta"));
	await until("the second closes unused", () => r.pis[1].closed); assert.deepEqual([await r.listed(), r.registered], [[], []]);
});

test("a new hub keeps it unseen and still hands it the message", async t => {
	const r = await rig(t), page = await newChat(t, r);
	await page.locator("#input").fill("across hubs"); await until("a Pi", () => r.pis.length);
	await r.restart(); await page.waitForFunction(() => liveOk);
	assert.deepEqual(await r.listed(), []);
	await page.locator("#input").press("Enter"); await until("the message", () => r.pis[0].took.length);
	assert.deepEqual([r.launched.length, r.pis[0].took.map(p => p.text)], [1, ["across hubs"]]);
});

test("its Pi died before the send: the send starts one as ever, with the message", async t => {
	const r = await rig(t), page = await newChat(t, r);
	await page.locator("#input").fill("still said"); await until("a Pi", () => r.pis.length);
	r.pis[0].closed = true; await fetch(`${r.base()}/agent/${r.pis[0].id}`, { method: "DELETE", headers });
	await page.locator("#input").press("Enter"); await until("another start", () => r.launched.length === 2);
	assert.equal(r.launched[1].prompt, "still said");
});

test("the early start fails while he sends: the page says so and Try again brings the message, once", async t => {
	let n = 0, r; const fail = Promise.withResolvers();
	r = await rig(t, { launch: async (dir, _s, first) => { if (!n++) { await fail.promise; throw Error("tmux is missing"); } r.launched.push(first); r.pis.push(fakePi(r.base, first.sessionId, dir)); } });
	const page = await newChat(t, r);
	await page.locator("#input").fill("say it once"); await until("the early start", () => n); await page.locator("#input").press("Enter"); await page.getByText("Starting Pi in").waitFor(); fail.resolve();
	await page.locator(".nc-why").getByText("tmux is missing").waitFor(); await page.getByRole("button", { name: "Try again" }).click();
	await until("the message", () => r.pis[0]?.took.length); assert.deepEqual(r.pis[0].took.map(p => p.text), ["say it once"]); assert.equal(r.launched[0].prompt, undefined);
});
