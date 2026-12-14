// @area relay/pins @speed pr
// brook 11-27 ("do all", test audit step 1): GET /agent/<id>/next?wait=0 answers at once with what is queued (maybe
// nothing) instead of holding the 25 s long-poll; without wait it still long-polls.
import assert from "node:assert/strict";
import test from "node:test";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

test("a wait=0 poll with nothing queued answers in under 1 s; a plain poll still waits", async t => {
	const token = "w".repeat(32), hub = await startRemoteHub({ token, port: 0 });
	t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${token}` };
	await fetch(`${base}/agent/s1`, { method: "PUT", headers, body: JSON.stringify({ name: "x", cwd: "/tmp", busy: false, messages: [] }) });
	const t0 = Date.now();
	const got = await (await fetch(`${base}/agent/s1/next?wait=0`, { headers, signal: AbortSignal.timeout(5000) })).json();
	assert.ok(Date.now() - t0 < 1000, "answered at once");
	assert.deepEqual(got, { prompts: [] });
	const held = await Promise.race([fetch(`${base}/agent/s1/next`, { headers, signal: AbortSignal.timeout(1500) }).then(() => "answered", () => "held"), new Promise(r => setTimeout(r, 1000, "held"))]);
	assert.equal(held, "held", "without wait the poll is held");
});
