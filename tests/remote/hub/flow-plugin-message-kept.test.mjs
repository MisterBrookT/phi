// @area relay/pins @speed pr
// 2026-12-30: an alert was marked as told once it was in a busy session's queue, and only phone messages in that queue were saved:
// a hub restart before the session took it lost it for good. Rule: a plugin's message is there after a hub restart, until the
// session says it took it, and then comes no more. It is never marked as typed by brook.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { tempDir } from "../../helpers/temp-dir.mjs";
const dir = tempDir("phi-kept-"); process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "c".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
let hub, base, ctx;
const start = async () => { hub = await startRemoteHub({ token, port: 0, transports: [], phiHome: dir, home: dir, sessionsDir: join(dir, "s"), termSocket: join(dir, "t.sock"), plugins: [c => { ctx = c; return {}; }] }); base = `http://127.0.0.1:${hub.port}`; };
const put = busy => fetch(`${base}/agent/A-1`, { method: "PUT", headers, body: JSON.stringify({ name: "a", cwd: dir, busy, messages: [], pid: process.pid }) });
const next = async got => (await (await fetch(`${base}/agent/A-1/next?wait=0&got=${got}`, { headers, signal: AbortSignal.timeout(3000) }).catch(() => ({ json: () => ({ prompts: [] }) }))).json()).prompts ?? [];
test.after(() => hub.close());

test("a plugin's message to a busy session is kept over a hub restart until it is taken", async () => {
	await start(); await put(true);
	assert.equal(ctx.queue("A-1", "phi (nightly): red"), true);
	await hub.close(); await start(); await put(true);
	const [p, ...more] = await next("");
	assert.deepEqual([p?.text, p?.mode, p?.brook, more.length], ["phi (nightly): red", "followUp", undefined, 0]);
	ctx.queue("A-1", "second");
	assert.deepEqual((await next(p.cid)).map(x => x.text), ["second"], "taken once");
});
