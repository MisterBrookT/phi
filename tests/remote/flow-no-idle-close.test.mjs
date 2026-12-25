// @area tools @speed pr
// brook 2026-11-18: "remove idle auto-close of sessions entirely, from the root. Sessions only close when brook closes them."
// Rule: a session left alone for two days neither quits nor leaves the list; brook's own Close quits it.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import registerRemote from "../../plugins/remote/index.ts";
import { piSession, say } from "../helpers/pi-session.mjs";
import { sessionHub } from "../helpers/session-hub.mjs";

test("two idle days close nothing; Close does", async t => {
	const dir = await mkdtemp(join(tmpdir(), "phi-idle-")), tokenPath = join(dir, "token");
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const { port } = await sessionHub(t, tokenPath, { transports: [], phiHome: dir }), base = `http://127.0.0.1:${port}`;
	const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
	// Every timer the session starts, by hand: only its callbacks see the later clock.
	const timers = [], real = globalThis.setInterval;
	globalThis.setInterval = (fn, ms, ...a) => { timers.push(fn); return real(fn, ms, ...a); };
	t.after(() => { globalThis.setInterval = real; });
	const h = await piSession(t, () => say("ok"), { tools: [], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [] })] });
	let quits = 0; await h.session.bindExtensions({ mode: "rpc", shutdownHandler: () => { quits++; } });
	await h.session.prompt("/rc");
	globalThis.setInterval = real;
	const id = h.session.sessionManager.getSessionId(), listed = async () => (await (await fetch(`${base}/api/sessions`, { headers })).json()).some(s => s.id === id);
	assert.ok(timers.length >= 2, "the heartbeat and the screen watch run");

	const now = Date.now; t.after(() => { Date.now = now; });
	for (let hour = 1; hour <= 48; hour++) { Date.now = () => now() + hour * 3600_000; for (const tick of timers) tick(); }
	Date.now = now; await delay(300);
	assert.equal(quits, 0, "no quit");
	assert.equal(await listed(), true, "still listed");

	assert.equal((await fetch(`${base}/api/sessions/${id}/action`, { method: "POST", headers, body: JSON.stringify({ action: "close" }) })).status, 202);
	for (let i = 0; i < 60 && !quits; i++) await delay(50);
	assert.equal(quits, 1, "Close quits");
});
