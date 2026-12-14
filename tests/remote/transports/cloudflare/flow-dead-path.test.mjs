// @area relay/pins @speed pr
// brook 11-26 ("I will take my iPad outside, hope it works well"): on a dead path (Wi-Fi -> 4G, a tunnel) the phone's
// socket gets no close frame; close() then waits for a handshake that never comes and the page sat 18-37 s offline on the
// live relay. A socket silent for 25 s (no pong) is dropped at once and a new one opened: back within 30 s (was 38 s), no reload.
// Real Chromium at 1180, a local stand-in relay that can go silent, the real Mac relay agent and hub.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";
import { chromium } from "playwright";
import worker from "../../../../plugins/remote/transports/cloudflare/worker/src/index.ts";
import { startRelayAgents } from "../../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { startRemoteHub } from "../../../../plugins/remote/hub/remote-hub.ts";

test("dead path at 1180px: a silent socket is replaced within 30 s without a page reload", { timeout: 120_000 }, async t => {
	const html = (await (await worker.fetch(new Request("https://rc.test/"), { PHI_SLOT: "blue" })).text()).replace(/<script nonce="[^"]*"/g, "<script");
	const rooms = new Map(), wss = new WebSocketServer({ noServer: true }), silent = new WeakSet();
	const room = id => rooms.get(id) ?? rooms.set(id, { agent: new Set(), phone: new Set() }).get(id);
	const srv = createServer((req, res) => { if (req.url.split("?")[0] === "/") { res.writeHead(200, { "content-type": "text/html" }); return res.end(html); } res.writeHead(404); res.end(); });
	srv.on("upgrade", (req, sock, head) => {
		const m = new URL(req.url, "http://x").pathname.match(/^\/socket\/([a-f0-9]{64})\/(agent|phone)$/); if (!m) return sock.destroy();
		wss.handleUpgrade(req, sock, head, ws => {
			const r = room(m[1]), role = m[2]; r[role].add(ws);
			if (role === "agent") for (const p of r.phone) p.send(JSON.stringify({ signal: "agent-online" }));
			else ws.send(JSON.stringify({ signal: r.agent.size ? "agent-online" : "agent-offline" }));
			ws.on("message", x => { if (silent.has(ws)) return; const s = String(x); if (s === "ping") return ws.send("pong"); for (const p of r[role === "phone" ? "agent" : "phone"]) if (!silent.has(p)) p.send(s); });
			ws.on("close", () => r[role].delete(ws));
		});
	});
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	const origin = `http://127.0.0.1:${srv.address().port}`;
	const token = "d".repeat(32), secret = randomBytes(32).toString("base64url");
	const hub = await startRemoteHub({ token, port: 0 }), base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, messages: [{ id: "a", role: "assistant", text: "hello" }] }) });
	const agents = startRelayAgents({ origin: origin + "/", secret, localBase: base, localToken: token, route: () => ({ pick: () => "proxy", ok() {}, fail() {} }) }); await agents.ready;
	const browser = await chromium.launch();
	t.after(async () => { await browser.close(); agents.stop(); await hub.close(); wss.close(); srv.close(); });
	const page = await (await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: "block" })).newPage();
	let loads = 0; page.on("load", () => loads++);
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	await page.goto(`${origin}/#key=${secret}`);
	await page.waitForFunction(() => relayEvents?.online, null, { timeout: 20_000 });
	// The path dies: the phone's socket stays "open" but nothing comes back, and no close frame is sent.
	// Like a real dead path, even the close handshake gets no answer (the raw socket is paused).
	for (const r of rooms.values()) for (const p of r.phone) { silent.add(p); p._socket.pause(); }
	const old = await page.evaluateHandle(() => relaySocket);
	const t0 = Date.now();
	await page.waitForFunction(s => relaySocket && relaySocket !== s && relaySocket.readyState === 1 && relayEvents.online, old, { timeout: 60_000, polling: 100 });
	const ms = Date.now() - t0;
	assert.ok(ms < 30_000, `back in ${ms} ms`);
	assert.equal(await page.evaluate(() => relayApi("/api/sessions").then(() => "ok")), "ok");
	assert.equal(loads, 1, "no page reload");
});
