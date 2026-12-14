// @area relay/pins @speed pr
// @passes-on-base speed-up only (poll instead of a fixed 4 s wait), same check
// brook 11-09 (deploy #2): at 21:02 every Mac hub logged "error" and then nothing: no "closed", no new route, so the
// phone could not reach the Mac for over an hour and the deploy post-check saw it offline. A socket error must always
// lead to a reconnect, whether or not the socket later fires "close".
import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:net";
import { createJiti } from "jiti";

test("a relay socket error always reconnects, even when no close event follows", async () => {
	const { startRemoteRelayAgent } = await createJiti(import.meta.url).import("../../../../plugins/remote/transports/cloudflare/relay-agent.ts");
	// A server that accepts TCP and then resets: the WebSocket handshake errors.
	const srv = createServer(s => s.destroy()); await new Promise(r => srv.listen(0, "127.0.0.1", r));
	const states = [];
	const RealWS = globalThis.WebSocket;
	// A socket that only ever fires "error" (the hang seen live): never "close".
	globalThis.WebSocket = class extends EventTarget { constructor() { super(); setTimeout(() => this.dispatchEvent(new Event("error")), 10); } close() {} send() {} };
	const agent = startRemoteRelayAgent({ origin: `http://127.0.0.1:${srv.address().port}`, secret: "s".repeat(32), localBase: "http://127.0.0.1:1", localToken: "t", onState: s => states.push(s), router: { pick: () => "proxy", fail() {}, ok() {} } });
	agent.ready?.catch?.(() => {});
	// brook 2026-12-02 (test cost): wait for the second route instead of a fixed 4 s
	for (const t0 = Date.now(); states.filter(s => s.startsWith("route")).length < 2 && Date.now() - t0 < 8000;) await new Promise(r => setTimeout(r, 25));
	agent.stop(); srv.close(); globalThis.WebSocket = RealWS;
	assert.ok(states.filter(s => s.startsWith("route")).length >= 2, "reconnected after the error: " + states.join(","));
});
