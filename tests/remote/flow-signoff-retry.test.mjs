// @area ui-phone @speed pr
// 2026-12-25: the hub closes idle connections, so a sign-off can be lost (ECONNRESET). After /rc off Pi keeps running, so the
// hub's pid sweep never drops the row. Rules: a lost sign-off is sent once more; a /rc typed meanwhile waits for it, so the
// late sign-off never removes the new row.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import registerRemote from "../../plugins/remote/index.ts";
import { piSession, say } from "../helpers/pi-session.mjs";
import { sessionHub } from "../helpers/session-hub.mjs";

/** A session that is on, whose first sign-off is lost; `retryMs` holds the second one back. */
const setup = async (t, retryMs = 0) => {
	const dir = await mkdtemp(join(tmpdir(), "phi-signoff-")), tokenPath = join(dir, "token"), real = globalThis.fetch;
	t.after(() => { globalThis.fetch = real; return rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
	const { port } = await sessionHub(t, tokenPath, { transports: [], phiHome: dir });
	const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}` };
	const h = await piSession(t, () => say("ok"), { tools: [], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [] })] });
	await h.session.prompt("/rc");
	const id = h.session.sessionManager.getSessionId(), signOffs = [];
	const listed = async () => (await (await real(`http://127.0.0.1:${port}/api/sessions`, { headers })).json()).some(s => s.id === id);
	assert.ok(await listed(), "listed while it is on");
	globalThis.fetch = async (url, init) => {
		if (init?.method !== "DELETE") return real(url, init);
		signOffs.push(Date.now());
		if (signOffs.length === 1) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
		if (retryMs) await delay(retryMs);
		return real(url, init);
	};
	return { run: command => h.session.prompt(command), listed, signOffs, shutdown: () => h.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }) };
};

test("/rc off with a lost sign-off still takes the session off the list", async t => {
	const s = await setup(t);
	await s.run("/rc off");
	assert.equal(s.signOffs.length, 2, "sent once more, no further");
	assert.equal(await s.listed(), false);
});

test("/rc typed while the sign-off is being sent again keeps the session listed", async t => {
	const s = await setup(t, 300), off = s.run("/rc off");
	for (let i = 0; i < 100 && s.signOffs.length < 1; i++) await delay(5);
	assert.ok(s.signOffs.length, "the sign-off has started");
	await Promise.all([off, s.run("/rc")]);
	assert.equal(await s.listed(), true, "the late sign-off did not remove the new row");
});

test("the sign-off says when it was a quit, and not when a signal ended Pi", async t => {
	const counts = [];
	for (const [signal, quit] of [[false, true], [true, false]]) {
		const s = await setup(t), stay = () => {}, urls = [];
		const inner = globalThis.fetch; globalThis.fetch = (url, init) => { if (init?.method === "DELETE") urls.push(String(url)); return inner(url, init); };
		process.on("SIGHUP", stay); // Pi's own handler: without one the signal would end this process
		try { if (signal) process.emit("SIGHUP", "SIGHUP"); await s.shutdown(); } finally { process.off("SIGHUP", stay); }
		assert.ok(urls.length); assert.equal(urls.every(u => u.endsWith("?quit=1")), quit, urls.join());
		counts.push(process.listeners("SIGHUP").filter(f => f.name === "note").length);
	}
	assert.deepEqual(counts, [1, 1], "one listener, however many sessions this process had");
});
