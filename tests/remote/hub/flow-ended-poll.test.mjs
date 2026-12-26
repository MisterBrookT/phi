// @area relay/pins @speed pr
// brook 2026-12-26 (check of #354 with real Pis): a killed Pi stayed on the board as running, so it was never listed as stopped.
// Each PUT makes a new session row that takes the open poll along; the poll's end cleared only the row it began with. Rule: a poll
// that ended is over for the session's current row: a dead Pi leaves the board, and a message sent then waits for the next poll.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
const dir = mkdtempSync(join(tmpdir(), "phi-poll-"));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "p".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, wait = ms => new Promise(r => setTimeout(r, ms));

test("a poll that ended after an update: its dead Pi is dropped, and a message sent meanwhile is not lost", async t => {
	const hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: dir, termSocket: join(dir, "t.sock"), timing: { staleMs: 300, sweepMs: 50 } });
	const pi = spawn("sleep", ["600"], { stdio: "ignore" }), base = `http://127.0.0.1:${hub.port}`;
	t.after(async () => { pi.kill("SIGKILL"); await hub.close(); });
	const put = busy => fetch(`${base}/agent/A`, { method: "PUT", headers, body: JSON.stringify({ name: "A", named: true, cwd: dir, busy, messages: [], pid: pi.pid }) });
	const listed = async () => (await (await fetch(`${base}/api/sessions`, { headers })).json()).some(s => s.id === "A");
	/** A poll cut off after an update came in during it. */
	const cutPoll = async busy => { const c = new AbortController(), p = fetch(`${base}/agent/A/next`, { headers, signal: c.signal }).catch(() => {}); await wait(100); await put(busy); c.abort(); await p; await wait(100); };

	await put(false); await cutPoll(true);
	const sent = await fetch(`${base}/api/sessions/A/prompt`, { method: "POST", headers, body: JSON.stringify({ text: "do not lose me", cid: "c1" }) });
	assert.ok(sent.ok, `${sent.status}`);
	const next = await (await fetch(`${base}/agent/A/next?wait=0`, { headers })).json();
	assert.match(JSON.stringify(next.prompts), /do not lose me/, "the message waits for the next poll");

	await cutPoll(false);
	pi.kill("SIGKILL");
	for (let i = 0; i < 60 && await listed(); i++) await wait(50);
	assert.equal(await listed(), false, "a killed Pi leaves the live list");
});

// tools 2026-12-26: the same cut must not double or reorder either, in the hub's memory or in the queue it saves (kv remote-queue).
const { kvGet } = await import("../../../plugins/core/phidb.ts");
const saved = home => Object.keys(kvGet("remote-queue", {}, home) ?? {});
async function rig(t) {
	const home = mkdtempSync(join(tmpdir(), "phi-poll-")), pi = spawn("sleep", ["600"], { stdio: "ignore" }); let hub, base;
	const start = async () => { hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: home, termSocket: join(home, "t.sock") }); base = `http://127.0.0.1:${hub.port}`; };
	await start(); t.after(async () => { pi.kill("SIGKILL"); await hub.close(); });
	const put = busy => fetch(`${base}/agent/A`, { method: "PUT", headers, body: JSON.stringify({ name: "A", named: true, cwd: home, busy, messages: [], pid: pi.pid }) });
	return { home, put, restart: async () => { await hub.close(); await start(); await put(false); },
		poll: signal => fetch(`${base}/agent/A/next`, { headers, signal }).catch(() => {}),
		taken: async () => { const r = await fetch(`${base}/agent/A/next?wait=0`, { headers }); return r.ok ? (await r.json()).prompts.map(p => p.text) : r.status; },
		say: async text => assert.equal((await fetch(`${base}/api/sessions/A/prompt`, { method: "POST", headers, body: JSON.stringify({ text, cid: `cid-${text}-00` }) })).status, 202),
		close: () => fetch(`${base}/agent/A?closed=1`, { method: "DELETE", headers }) };
}
for (const restart of [false, true]) test(`two messages after a cut arrive once, in order, and never again${restart ? "; the hub restarts before they are taken" : ""}`, async t => {
	const r = await rig(t), c = new AbortController();
	await r.put(false); const p = r.poll(c.signal); await wait(100); await r.put(true); c.abort(); await p; await wait(100);
	await r.say("one"); await r.put(false); await r.say("two");
	assert.deepEqual(saved(r.home), ["A"], "saved until taken");
	if (restart) await r.restart();
	assert.deepEqual(await r.taken(), ["one", "two"]);
	assert.deepEqual(await r.taken(), []); assert.deepEqual(saved(r.home), [], "the saved queue is empty too");
	await r.restart(); assert.deepEqual(await r.taken(), []);
});

test("a session closed while its poll was open: the poll's end writes nothing back", async t => {
	const r = await rig(t), c = new AbortController();
	await r.put(false); const p = r.poll(c.signal); await wait(100); await r.put(true);
	await r.close(); c.abort(); await p; await wait(100);
	assert.equal(await r.taken(), 404); assert.deepEqual(saved(r.home), []);
});
