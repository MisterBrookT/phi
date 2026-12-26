// @area relay/pins @speed pr
// @passes-on-base a flake fix: fails on base only under load (reproduced with staleMs 15)
// brook 11-03 (idle CPU): every idle session PUT its full ~1 MB snapshot every 8 s and the hub JSON-parsed each one.
// Now an unchanged heartbeat sends nothing; a session holding its /next poll stays registered.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createJiti } from "jiti";
const { startRemoteHub } = await createJiti(import.meta.url).import("../../../plugins/remote/hub/remote-hub.ts");

// quarantine-3 (12-20, "take 3 quarantined tests out"): flaky in the nightly. The poll was fired, not awaited; under load it
// reached the hub after staleMs, and a pid-less session was dropped first. Real Pis send their pid (phi#119: a quiet one goes
// stale, never dropped while its pid lives), so a late poll only clears stale; the check is "listed and not stale".
test("a session with an open /next poll and no new PUT is not dropped as stale", async (t) => {
	const token = "idle-token", auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const hub = await startRemoteHub({ token, port: 0, timing: { staleMs: 400, sweepMs: 50 } }); // brook 12-08: short clock (was 26 s real)
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "idle", pid: process.pid, messages: [] }) });
	const ctl = new AbortController();
	const poll = fetch(`${base}/agent/s1/next`, { headers: auth, signal: ctl.signal }).catch(() => {});
	await new Promise(r => setTimeout(r, 1_000));
	const list = await (await fetch(`${base}/api/sessions`, { headers: auth })).json();
	ctl.abort(); await poll;
	const s1 = (Array.isArray(list) ? list : list.sessions).find(s => s.id === "s1");
	assert.ok(s1 && !s1.stale, "still listed and live after 2.5x the stale time with only the poll");
	// and the short clock is real: without the poll the same session goes stale
	await fetch(`${base}/agent/s2`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "quiet", pid: process.pid, messages: [] }) });
	await new Promise(r => setTimeout(r, 1_000));
	const after = await (await fetch(`${base}/api/sessions`, { headers: auth })).json();
	assert.equal((Array.isArray(after) ? after : after.sessions).find(s => s.id === "s2")?.stale, true, "a session with neither PUT nor poll goes stale");
});

test("the agent skips a heartbeat PUT whose snapshot did not change, but re-sends after a hub 404 and each minute", () => {
	const src = readFileSync(new URL("../../../plugins/remote/index.ts", import.meta.url), "utf8");
	assert.match(src, /json === lastPut && Date\.now\(\) - lastPutAt < REMOTE_FULL_MS/);
	assert.match(src, /res\.status === 404\) \{ lastPut = ""; await push\(\)/);
});

// Root cause of idle JSON parsing in every session (brook 11-03): a session that lost the race for the hub port had already
// started the hub plugins (4u watches inbox.jsonl every 2 s) and never stopped them; each retry leaked more.
test("a hub start that loses the port closes the plugins it started", async (t) => {
	const first = await startRemoteHub({ token: "a", port: 0, plugins: [] });
	t.after(() => first.close());
	let started = 0, closed = 0;
	const plugin = () => { started++; return { close: () => { closed++; } }; };
	for (let i = 0; i < 3; i++) await assert.rejects(startRemoteHub({ token: "a", port: first.port, plugins: [plugin] }), /EADDRINUSE/);
	assert.equal(started, 3);
	assert.equal(closed, 3, "every losing start cleaned up");
});
