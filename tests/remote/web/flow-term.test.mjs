// @area relay/pins @speed pr @deploy
// brook 2026-12-11: "every tab is a terminal", ported from phi-exp's acceptance set. 2026-12-26: the page of terminals is gone; the
// terminals of today's page are in flow-term-middle and flow-term-tab. What stays here is the hub's part.
// Rule: without the token there is no terminal (API, socket); the engines and the font are served, an unknown asset is 404.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const dir = mkdtempSync(join(tmpdir(), "phi-term-"));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");

const token = "t".repeat(32);
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

test("login: no token, no terminal (API, socket)", async () => {
	assert.equal((await fetch(`${base}/api/term/tabs`)).status, 401);
	assert.equal((await fetch(`${base}/api/term/tabs`, { headers: { authorization: "Bearer nope" } })).status, 401);
	const refused = await new Promise(r => { const ws = new WebSocket(`ws://127.0.0.1:${hub.port}/api/term/ws/1?token=nope`); ws.onopen = () => r(false); ws.onerror = () => r(true); });
	assert.ok(refused, "a socket with a wrong token is refused");
});

test("terminal assets are served (engines, font); unknown ones are 404", async () => {
	for (const [n, type] of [["ghostty.js", /javascript/], ["xterm.js", /javascript/], ["xterm.css", /css/], ["mono.woff2", /font/]]) {
		const r = await fetch(`${base}/term/${n}`);
		assert.equal(r.status, 200, n); assert.match(r.headers.get("content-type"), type, n);
	}
	assert.equal((await fetch(`${base}/term/nope.js`)).status, 404);
});
