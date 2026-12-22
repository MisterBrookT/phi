// @area ui-phone @speed pr
// @passes-on-base lifecycle compatibility coverage for fresh snapshots with active jobs; cleanup fault regression is in flow-resume-cancel.test.mjs.
import assert from "node:assert/strict";
import { sessionHub } from "../helpers/session-hub.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { flat } from "../helpers/session-read.mjs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import registerRemote from "../../plugins/remote/index.ts";
import { piSession, say } from "../helpers/pi-session.mjs";

test("/rc mirrors a real Pi session and delivers phone prompts into it", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "phi-remote-rc-"));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token");
	// Reserve a free port, then let /rc start its own hub there.
	const probe = await sessionHub(t, tokenPath), port = probe.port;
	let faults = 0, failures = 0, jobs = 0;
	const h = await piSession(t, ({ context }) => say(`echo: ${context.messages.at(-1).content.map((p) => p.text).join("")}`), {
		tools: [], extensions: [(pi) => {
			const getName = pi.getSessionName.bind(pi);
			pi.getSessionName = () => {
				if (faults) { faults--; failures++; throw new Error("injected snapshot failure"); }
				return getName();
			};
			pi.events.on("phi:background-state:query", state => { state.running = jobs; });
			registerRemote(pi, { port, tokenPath, transports: [] });
		}],
	});
	await h.session.prompt("/rc");
	const secret = (await readFile(tokenPath, "utf8")).trim();
	const headers = { authorization: `Bearer ${secret}`, "content-type": "application/json" };
	const base = `http://127.0.0.1:${port}`;
	const id = h.session.sessionManager.getSessionId();
	await h.session.prompt("from terminal");
	await h.until(() => h.settledCount() >= 1);
	const waitFor = async (predicate) => {
		for (let i = 0; i < 100; i++) {
			const session = await (await fetch(`${base}/api/sessions/${id}?after=0&all=1`, { headers })).json().then(flat);
			if (predicate(session)) return session;
			await new Promise((r) => setTimeout(r, 50));
		}
		assert.fail("remote session did not reach the expected state");
	};
	await waitFor((s) => s.messages.some((m) => m.text === "echo: from terminal"));
	await fetch(`${base}/api/sessions/${id}/prompt`, { method: "POST", headers, body: JSON.stringify({ text: "from phone" }) });
	await h.until(() => h.settledCount() >= 2);
	const session = await waitFor((s) => !s.busy && s.messages.some((m) => m.text === "echo: from phone"));
	assert.deepEqual(session.messages.map((m) => m.text), ["from terminal", "echo: from terminal", "from phone", "echo: from phone"]);
	// The phone prompt lands in the same Pi transcript the terminal renders.
	assert.ok(h.session.messages.some((m) => m.role === "user" && m.content.some?.((p) => p.text === "from phone")));
	await h.session.prompt("/rc off");
	assert.deepEqual(await (await fetch(`${base}/api/sessions`, { headers })).json(), []);
	await h.session.prompt("/rc");
	assert.equal((await (await fetch(`${base}/api/sessions`, { headers })).json()).length, 1);
	await h.session.reload();
	jobs = 1;
	await h.session.prompt("healthy reload");
	await waitFor(s => s.messages?.some(m => m.text === "echo: healthy reload"));
	// A one-time snapshot exception must not delete the row or require a manual /rc.
	faults = 1;
	await h.session.reload();
	assert.equal(failures, 1);
	assert.ok((await (await fetch(`${base}/api/sessions`, { headers })).json()).some(s => s.id === id), "reload preserves the existing row");
	await h.session.prompt("after reload");
	await waitFor(s => s.messages?.some(m => m.text === "echo: after reload"));
	const fresh = async () => (await (await fetch(`${base}/api/sessions`, { headers })).json()).find(s => s.id === id);
	assert.equal((await fresh()).waiting, 1, "the fresh snapshot includes the active job");
	assert.equal((await fresh()).stale, undefined);
	// Persistent failure stops after the single retry and removes the stale row.
	faults = 3;
	await h.session.reload();
	const rows = async () => (await fetch(`${base}/api/sessions`, { headers })).json();
	for (let i = 0; i < 100 && (failures < 3 || (await rows()).length); i++) await delay(25);
	assert.equal(failures, 3);
	assert.deepEqual(await rows(), []);
	assert.equal(faults, 1);
	faults = 0;
	await h.session.prompt("/rc");
	faults = 1;
	await h.session.reload();
	await h.session.prompt("/rc off");
	assert.equal(failures, 4);
	assert.deepEqual(await rows(), [], "manual off cancels recovery and removes the preserved row");
	await h.session.prompt("/rc");
	await h.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
	assert.deepEqual(await (await fetch(`${base}/api/sessions`, { headers })).json(), [], "closing Pi takes its session off the hub (the hub itself is the service's)");
});
