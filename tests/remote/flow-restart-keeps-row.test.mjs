// @area ui-phone @speed pr
// brook 2026-12-24: "sessions in Phi.app's sidebar come and go." After a release each Pi restarts in the same process (execve,
// same pid). Its shutdown reason is "quit", so it took itself off the hub and left the list until it was back (545 times in
// 3 days, median 9.4 s). Rule: a restart (PHI_RESTARTING=1) keeps the row, as a /reload does; a real quit removes it at once;
// a restart that never comes back (pid dead) is dropped by the hub's sweep.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import registerRemote from "../../plugins/remote/index.ts";
import { piSession, say } from "../helpers/pi-session.mjs";
import { sessionHub } from "../helpers/session-hub.mjs";

test("a restart onto a new release keeps the session listed; a quit or a dead pid removes it", async t => {
	const dir = await mkdtemp(join(tmpdir(), "phi-restart-row-")), tokenPath = join(dir, "token"), saved = process.env.PHI_RESTARTING;
	t.after(() => { if (saved === undefined) delete process.env.PHI_RESTARTING; else process.env.PHI_RESTARTING = saved; return rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
	delete process.env.PHI_RESTARTING;
	const { port } = await sessionHub(t, tokenPath, { transports: [], phiHome: dir, timing: { staleMs: 200, sweepMs: 50 } });
	const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
	const rows = async () => (await fetch(`http://127.0.0.1:${port}/api/sessions`, { headers })).json();
	const open = async () => {
		const h = await piSession(t, () => say("ok"), { tools: [], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [] })] });
		await h.session.prompt("/rc");
		const id = h.session.sessionManager.getSessionId();
		assert.ok((await rows()).some(s => s.id === id), "listed while it runs");
		return { id, listed: async () => (await rows()).some(s => s.id === id), quit: () => h.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }) };
	};

	const quitting = await open();
	await quitting.quit();
	assert.equal(await quitting.listed(), false, "a real quit removes the row at once");

	const restarting = await open();
	process.env.PHI_RESTARTING = "1";
	await restarting.quit();
	delete process.env.PHI_RESTARTING;
	assert.equal(await restarting.listed(), true, "still listed right after the restart's shutdown");
	await delay(500); // past staleMs and several sweeps
	assert.equal(await restarting.listed(), true, "still listed while the same pid is alive");

	// The restart never comes back: the same row, its pid now a process that dies.
	const child = spawn("sleep", ["600"], { stdio: "ignore" });
	t.after(() => child.kill());
	await fetch(`http://127.0.0.1:${port}/agent/${restarting.id}`, { method: "PUT", headers, body: JSON.stringify({ name: "r", cwd: "/w", busy: false, messages: [], pid: child.pid }) });
	const gone = new Promise(r => child.once("exit", r)); child.kill(); await gone;
	for (let i = 0; i < 60 && await restarting.listed(); i++) await delay(50);
	assert.equal(await restarting.listed(), false, "a dead pid is dropped by the sweep");
});
