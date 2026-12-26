// @area relay/pins @speed pr
// tools 2026-12-26: a phone message handed to a Pi stays in the hub's saved queue until the Pi reports its id. The answer can be
// lost after the hub wrote it, so the next poll gets it again; the Pi drops an id it has. Every message arrives once, in order.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { kvGet, logRead } from "../../../plugins/core/phidb.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const token = "c".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, wait = ms => new Promise(r => setTimeout(r, ms));

/** A hub and a scripted Pi that keeps its taken ids, as session/taken-ids.ts does. */
async function rig(t, { confirms = true } = {}) {
	const home = mkdtempSync(join(tmpdir(), "phi-confirm-")); let hub, base;
	const start = async () => { hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: home, termSocket: join(home, "t.sock") }); base = `http://127.0.0.1:${hub.port}`; };
	await start(); t.after(() => hub.close());
	const taken = [], chat = [], sent = [];
	const url = held => `${base}/agent/A/next?${confirms ? `got=${taken.join(",")}&` : ""}${held ? "" : "wait=0"}`;
	const take = prompts => { for (const p of prompts) if (!confirms || !taken.includes(p.cid)) { taken.push(p.cid); chat.push(p.text); } };
	const put = (busy = false) => fetch(`${base}/agent/A`, { method: "PUT", headers, body: JSON.stringify({ name: "A", named: true, cwd: home, busy, messages: [], pid: process.pid }) });
	return {
		home, taken, chat, sent, put,
		say: async () => { const text = `m${sent.length}`; sent.push(text); assert.equal((await fetch(`${base}/api/sessions/A/prompt`, { method: "POST", headers, body: JSON.stringify({ text, cid: `cid-${text}-0000` }) })).status, 202); },
		poll: async () => { const r = await fetch(url(false), { headers }); if (r.status === 404) return void await put(); take((await r.json()).prompts); },
		/** The hub answered; the Pi never got it. */
		lostAnswer: async () => { const r = await fetch(url(false), { headers }); return r.ok ? (await r.json()).prompts.map(p => p.text) : []; },
		/** An open poll cut off before any answer. */
		cutBefore: async () => { const c = new AbortController(), p = fetch(url(true), { headers, signal: c.signal }).catch(() => {}); await wait(20); c.abort(); await p; },
		/** An open poll that a message answers, lost on the way. */
		cutDuring: async say => { const p = fetch(url(true), { headers }); await wait(20); await say(); await (await p).text(); },
		restartHub: async () => { await hub.close(); await start(); await put(); },
		saved: () => (kvGet("remote-queue", {}, home) ?? {}).A?.prompts.map(p => p.text) ?? [],
		steps: () => logRead("phone-message", 0, home).map(r => r.data),
	};
}

for (const restart of [false, true]) test(`an answer lost after the hub wrote it is handed out again${restart ? ", also by a new hub" : ""}`, async t => {
	const r = await rig(t); await r.put(); await r.say();
	assert.deepEqual(await r.lostAnswer(), ["m0"]);
	assert.deepEqual(r.saved(), ["m0"], "kept until confirmed");
	if (restart) await r.restartHub();
	await r.say(); await r.poll();
	assert.deepEqual(r.chat, ["m0", "m1"]);
	await r.poll();
	assert.deepEqual(r.chat, ["m0", "m1"]); assert.deepEqual(r.saved(), [], "confirmed: nothing is kept");
});

test("a poll cut before the answer, and one cut while the answer is on its way", async t => {
	const r = await rig(t); await r.put();
	await r.cutBefore(); await r.say(); await r.cutDuring(r.say); await r.cutDuring(r.say);
	await r.poll(); await r.poll();
	assert.deepEqual(r.chat, r.sent); assert.deepEqual(r.saved(), []);
});

test("a Pi on older code reports nothing and gets each message once, as before", async t => {
	const r = await rig(t, { confirms: false }); await r.put(); await r.say(); await r.poll();
	assert.deepEqual(r.saved(), []); await r.poll(); await r.restartHub(); await r.poll();
	assert.deepEqual(r.chat, ["m0"]);
});

test("more messages than one answer carries arrive in order", async t => {
	const r = await rig(t); await r.put(); for (let i = 0; i < 120; i++) await r.say();
	await r.lostAnswer(); for (let i = 0; i < 4; i++) await r.poll();
	assert.deepEqual(r.chat, r.sent); assert.deepEqual(r.saved(), []);
});

test("the log says for each message when it was accepted, handed out and confirmed, without its text", async t => {
	const r = await rig(t); await r.put(); await r.say(); await r.lostAnswer(); await r.poll(); await r.poll();
	assert.deepEqual(r.steps(), ["accepted", "handed out", "handed out again", "confirmed"].map(step => ({ id: "cid-m0-0000", session: "A", step })));
});

/** mulberry32: the same seed gives the same run. */
const seeded = seed => () => { seed = seed + 0x6d2b79f5 | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 2 ** 32; };
for (const seed of [1, 2, 3, 4, 5, 6]) test(`random cuts, updates and hub restarts, seed ${seed}: once each, in order`, async t => {
	const r = await rig(t), random = seeded(seed), done = []; await r.put();
	const steps = { say: r.say, poll: r.poll, lostAnswer: r.lostAnswer, cutBefore: r.cutBefore, cutDuring: () => r.cutDuring(r.say), update: () => r.put(random() < 0.5), restartHub: r.restartHub };
	const names = ["say", "say", "say", "poll", "poll", "lostAnswer", "lostAnswer", "cutBefore", "cutDuring", "update", "restartHub"];
	for (let i = 0; i < 40; i++) { const n = names[Math.floor(random() * names.length)]; done.push(n); await steps[n](); assert.deepEqual(r.chat, r.sent.slice(0, r.chat.length), done.join(" ")); }
	await r.poll(); await r.poll();
	assert.deepEqual(r.chat, r.sent, done.join(" ")); assert.deepEqual(r.saved(), []);
});
