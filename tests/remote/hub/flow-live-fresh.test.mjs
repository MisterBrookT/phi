// @area relay/pins @speed pr
// @passes-on-base only the /rc call and option names changed for phi-rc transports (tests/remote/transports/index.test.mjs carries the rule)
// 4u 11-10 (brook 11-09 "can we solve this inconsistency?"): Otty said "2 workers running" while the hub said nothing.
// The hub must never keep an older state: a change to busy, live or workers is pushed at once, and only a snapshot equal in
// every field is skipped. A worker that starts while the session is idle shows in the hub's live within 2 s.
import assert from "node:assert/strict";
import { sessionHub } from "../../helpers/session-hub.mjs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import registerRemote from "../../../plugins/remote/index.ts";
import { setScreenPart } from "../../../plugins/core/screen-state.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { piSession, say } from "../../helpers/pi-session.mjs";

test("a worker that starts while idle shows in the hub's live within 2 s, and its end clears it within 2 s", async t => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "phi-hub-fresh-")));
	t.after(() => { setScreenPart("subagents", undefined); return rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
	const tokenPath = join(dir, "token");
	const probe = await sessionHub(t, tokenPath), port = probe.port;
	const h = await piSession(t, () => say("ok"), { tools: [], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [] })] });
	await h.session.prompt("/rc");
	const id = h.session.sessionManager.getSessionId(), base = `http://127.0.0.1:${port}`;
	const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}` };
	const live = async () => ((await (await fetch(`${base}/api/sessions`, { headers })).json()).find(s => s.id === id) || {}).live ?? "";
	const within = async (ms, want) => { const end = Date.now() + ms; let got; while (Date.now() < end) { if ((got = await live()) === want) return; await new Promise(r => setTimeout(r, 50)); } assert.equal(got, want); };
	for (let i = 0; i < 100 && !(await (await fetch(`${base}/api/sessions`, { headers })).json()).some(s => s.id === id); i++) await new Promise(r => setTimeout(r, 30));
	await new Promise(r => setTimeout(r, 300));
	assert.equal(await live(), "", "idle, nothing running");
	setScreenPart("subagents", [{ agent: "worker", task: "x", running: true }]);
	await within(2000, "1 worker running");
	setScreenPart("subagents", []);
	await within(2000, "");
});
