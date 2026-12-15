// @area relay/pins @speed commit
// brook 2026-12-15 (code audit item 10): "typed message and tool shapes in remote-hub.ts, remote/index.ts and remote-state.ts:
// discriminated unions instead of optional-everything records and `any`, validated at the boundary".
// Rule: the hub takes a snapshot's messages only as objects with a known role (user, assistant, system); anything else a
// Mac plugin sends (a string, null, an unknown role) is dropped at the PUT, so the session list and reads keep working.
import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const { startRemoteHub } = await createJiti(import.meta.url).import("../../../plugins/remote/hub/remote-hub.ts");

test("a snapshot with malformed message rows lists and reads with only the valid rows", async (t) => {
	const token = "b".repeat(32), auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const hub = await startRemoteHub({ token, port: 0, transports: [] });
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	const messages = [{ id: "m1", role: "user", text: "hello", timestamp: 1 }, null, { id: "x", role: "robot", text: "?" }, "junk"];
	assert.equal((await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "S", cwd: "/tmp", busy: false, messages }) })).status, 200);
	const list = await fetch(`${base}/api/sessions`, { headers: auth });
	assert.equal(list.status, 200);
	const sessions = await list.json(), s = (Array.isArray(sessions) ? sessions : sessions.sessions).find(x => x.id === "s1");
	assert.ok(s, "listed");
	const read = await (await fetch(`${base}/api/sessions/s1?after=0&all=1`, { headers: auth })).json();
	assert.deepEqual(read.changed.map(([, m]) => m.id), ["m1"]);
});
