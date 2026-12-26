// @area relay/pins @speed pr
// tools 2026-12-26: Stop, a command or an action is handed out once at most, and a lost one is never silent: the page's request is
// answered when the Pi says it has it (before it runs it), or with an error. One the page was told about does not run later.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import registerRemote from "../../../plugins/remote/index.ts";
import { confirmed } from "../../../plugins/remote/session/confirm-controls.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { call, piSession, say } from "../../helpers/pi-session.mjs";

const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, wait = ms => new Promise(r => setTimeout(r, ms));
async function hubFor(t, confirmMs) {
	const home = mkdtempSync(join(tmpdir(), "phi-controls-")), hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: home, termSocket: join(home, "t.sock"), timing: { confirmMs } });
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`, post = async (path, body) => { const t0 = performance.now(), r = await fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) }); return { status: r.status, ms: performance.now() - t0, ...await r.json() }; };
	return { home, port: hub.port, base, post };
}

/** A scripted Pi: it polls and confirms only when told to. */
async function scripted(t, confirmMs = 200) {
	const h = await hubFor(t, confirmMs), poll = async (q = "controls=1&got=") => (await (await fetch(`${h.base}/agent/A/next?wait=0&${q}`, { headers })).json()).prompts;
	await fetch(`${h.base}/agent/A`, { method: "PUT", headers, body: JSON.stringify({ name: "A", cwd: h.home, busy: true, messages: [], pid: process.pid }) });
	await poll();
	return { ...h, poll, stop: () => h.post("/api/sessions/A/abort", {}), take: async ps => (await h.post("/agent/A/taken", { ids: ps.map(p => p.ctl) })).run };
}

test("the answer lost on its way to the Pi: the page gets an error, and Stop is not handed out again", async t => {
	const h = await scripted(t), stop = h.stop(); await wait(30);
	assert.equal((await h.poll()).length, 1); // the Pi never got this answer
	const r = await stop; assert.equal(r.status, 504); assert.match(r.error, /did not confirm/);
	assert.deepEqual(await h.poll(), []);
});
test("no poll in time: the page gets an error, and the Stop does not reach a later turn", async t => {
	const h = await scripted(t); assert.equal((await h.stop()).status, 504); assert.deepEqual(await h.poll(), []);
});
test("a Pi that comes too late is told not to run it; in time it runs once, also when it asks twice", async t => {
	const h = await scripted(t);
	const late = h.stop(); await wait(30); const a = await h.poll(); assert.equal((await late).status, 504); assert.deepEqual(await h.take(a), []);
	const ok = h.stop(); await wait(30); const b = await h.poll(); assert.deepEqual(await h.take(b), b.map(p => p.ctl)); assert.equal((await ok).status, 202); assert.deepEqual(await h.take(b), []);
});
test("a Pi on older code is answered for at once and gets it once, as before", async t => {
	const h = await scripted(t); await h.poll("got="); assert.equal((await h.stop()).status, 202); assert.deepEqual(await h.poll("got="), [{ abort: true }]); assert.deepEqual(await h.poll("got="), []);
});

/** A real Pi on a real hub. `slow` commands and a reload take longer than the limit, so only "confirmed before it runs" passes. */
async function real(t, script) {
	const LIMIT = 1_000, h = await hubFor(t, LIMIT), tokenPath = join(h.home, "token"); writeFileSync(tokenPath, token, { mode: 0o600 });
	const ran = [], pi = await piSession(t, script, { settings: { compaction: { enabled: false, keepRecentTokens: 1 }, retry: { enabled: false } }, extensions: [p => {
		registerRemote(p, { port: h.port, tokenPath, transports: [] });
		p.registerCommand("slow", { description: "slow", handler: async () => { ran.push("slow start"); await wait(LIMIT * 2); ran.push("slow end"); } });
		p.on("session_before_compact", async () => { ran.push("compact start"); await wait(LIMIT * 2); ran.push("compact end"); return { cancel: true }; });
		p.on("session_shutdown", async e => { if (e.reason !== "reload") return; ran.push("reload start"); await wait(LIMIT * 2); });
		p.on("session_start", e => { if (e.reason === "reload") ran.push("reload end"); });
	}] });
	pi.session.extensionRunner.reloadHandler = () => pi.session.reload(); // the terminal binds this; the test session does not
	await pi.session.prompt("/rc");
	const id = pi.session.sessionManager.getSessionId(), seen = async () => (await fetch(`${h.base}/api/sessions/${id}?after=0&all=1`, { headers })).json();
	for (let i = 0; i < 100 && !(await seen()).meta?.commands?.some(c => c.name === "slow"); i++) await wait(20);
	return { ...h, pi, ran, id, LIMIT, control: (kind, body) => h.post(`/api/sessions/${id}/${kind}`, body) };
}
const quick = (r, limit) => { assert.equal(r.status, 202, r.error); assert.ok(r.ms < limit, `${r.ms} ms`); };

test("Stop during a long tool call is confirmed and stops it; a second Stop is harmless", async t => {
	const r = await real(t, ({ index }) => index === 0 ? call("bash", { command: "sleep 30" }) : say("ok"));
	const turn = r.pi.session.prompt("go").catch(() => {});
	for (let i = 0; i < 200 && !r.pi.session.isStreaming; i++) await wait(10); await wait(300);
	quick(await r.control("abort", {}), r.LIMIT); await turn;
	assert.equal(r.pi.session.isStreaming, false);
	quick(await r.control("abort", {}), r.LIMIT);
	await r.pi.session.prompt("again"); const last = r.pi.session.messages.at(-1);
	assert.deepEqual([last.role, last.stopReason, last.content[0].text], ["assistant", "stop", "ok"], "the next turn runs to its end");
	assert.deepEqual(r.pi.extensionErrors, []);
});
for (const [what, kind, body] of [["slow", "command", { text: "/slow" }], ["compact", "action", { action: "compact" }], ["reload", "action", { action: "reload" }]])
	test(`${what} takes longer than the limit: confirmed before it runs, no false error, and it runs once to its end`, async t => {
		const r = await real(t, () => say("ok ".repeat(200))); await r.pi.session.prompt("hello"); await r.pi.session.prompt("more");
		quick(await r.control(kind, body), r.LIMIT); assert.ok(!r.ran.includes(`${what} end`), "answered before it ended");
		for (let i = 0; i < 300 && !r.ran.includes(`${what} end`); i++) await wait(20);
		assert.deepEqual(r.ran, [`${what} start`, `${what} end`]); assert.deepEqual(r.pi.extensionErrors, []);
	});
test("a busy Pi confirms a command while it works", async t => {
	let end; const held = new Promise(res => { end = res; }), r = await real(t, async () => { await held; return say("ok"); });
	const turn = r.pi.session.prompt("go"); for (let i = 0; i < 200 && !r.pi.session.isStreaming; i++) await wait(10);
	quick(await r.control("command", { text: "/slow" }), r.LIMIT); end(); await turn;
});

// The Pi's half: what it runs, given the hub's answer. Text has no ctl and always runs; the order stays.
test("the Pi leaves out what the page was told did not arrive, and runs nothing once its instance ended", async () => {
	const prompts = ["text", { type: "abort", ctl: "late" }, { type: "command", ctl: "ok" }], live = new AbortController().signal, asked = [];
	const answer = body => async (path, init) => { asked.push([path, JSON.parse(init.body).ids]); return new Response(JSON.stringify(body)); };
	assert.deepEqual(await confirmed(prompts, "A", answer({ run: ["ok"] }), live), [prompts[0], prompts[2]]);
	assert.deepEqual(asked, [["/agent/A/taken", ["late", "ok"]]]);
	assert.deepEqual(await confirmed(prompts, "A", answer({}), live), prompts); // a hub on older code
	assert.deepEqual(await confirmed(prompts, "A", async () => { throw new Error("no hub"); }, live), prompts);
	assert.deepEqual(await confirmed(["text"], "A", () => assert.fail("nothing to ask"), live), ["text"]);
	const ending = new AbortController(), during = fail => async () => { ending.abort(); if (fail) throw new Error("cut"); return new Response(JSON.stringify({ run: ["ok"] })); };
	assert.deepEqual(await confirmed(prompts, "A", during(false), ending.signal), []);
	assert.deepEqual(await confirmed(prompts, "A", during(true), ending.signal), []);
});
