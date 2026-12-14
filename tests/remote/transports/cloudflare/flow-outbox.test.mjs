// @area relay/pins @speed pr
// brook 11-25 (~10:15 and 11:15 UTC, Mac under load): the iPad logged 'not-connected' and 'timeout' for
// /api/sessions/<id>/prompt and brook's message was not sent; progress froze. "A message is never lost": a prompt the
// link cannot carry waits in the page's outbox (localStorage phiOutbox) and goes out again, same cid, when the Mac is
// back; the hub queues a cid once, so it arrives exactly once. The composer says "Sending" (plain text) meanwhile, then
// nothing. Real Chromium at iPhone 402 and iPad 1180, a local stand-in relay, the real Mac relay agent and hub.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer } from "ws";
import { chromium } from "playwright";
import worker from "../../../../plugins/remote/transports/cloudflare/worker/src/index.ts";
import { startRelayAgents } from "../../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { startRemoteHub } from "../../../../plugins/remote/hub/remote-hub.ts";

async function fakeRelay() {
	const html = (await (await worker.fetch(new Request("https://rc.test/"), { PHI_SLOT: "blue" })).text()).replace(/<script nonce="[^"]*"/g, "<script");
	const rooms = new Map(), wss = new WebSocketServer({ noServer: true });
	const room = id => rooms.get(id) ?? rooms.set(id, { agent: new Set(), phone: new Set() }).get(id);
	const srv = createServer((req, res) => {
		if (req.url.split("?")[0] === "/") { res.writeHead(200, { "content-type": "text/html" }); return res.end(html); }
		res.writeHead(404); res.end();
	});
	srv.on("upgrade", (req, sock, head) => {
		const m = new URL(req.url, "http://x").pathname.match(/^\/socket\/([a-f0-9]{64})\/(agent|phone)$/); if (!m) return sock.destroy();
		wss.handleUpgrade(req, sock, head, ws => {
			const r = room(m[1]), role = m[2];
			if (role === "agent") { r.agent.add(ws); for (const p of r.phone) p.send(JSON.stringify({ signal: "agent-online" })); }
			else { r.phone.add(ws); ws.send(JSON.stringify({ signal: r.agent.size ? "agent-online" : "agent-offline" })); }
			ws.on("message", x => { const s = String(x); if (s === "ping") return ws.send("pong"); for (const p of r[role === "phone" ? "agent" : "phone"]) p.send(s); });
			ws.on("close", () => { r[role].delete(ws); if (role === "agent" && !r.agent.size) for (const p of r.phone) p.send(JSON.stringify({ signal: "agent-offline" })); });
		});
	});
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	const agents = () => [...rooms.values()].reduce((n, r) => n + r.agent.size, 0);
	return { agents, origin: `http://127.0.0.1:${srv.address().port}`, close: () => { wss.close(); srv.close(); } };
}

for (const width of [402, 1180]) {
	test(`outbox at ${width}px: Mac offline, send, Mac back: the hub gets the prompt exactly once; composer says Sending, then nothing`, { timeout: 90_000 }, async t => {
		const home = mkdtempSync(join(tmpdir(), "phi-outbox-")), prevHome = process.env.PHI_HOME; process.env.PHI_HOME = home;
		const relay = await fakeRelay();
		const token = "o".repeat(32), secret = randomBytes(32).toString("base64url");
		const hub = await startRemoteHub({ token, port: 0, home }), base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, messages: [{ id: "a", role: "assistant", text: "hello" }] }) });
		const startAgents = async () => { const a = startRelayAgents({ origin: relay.origin + "/", secret, localBase: base, localToken: token, route: () => ({ pick: () => "proxy", ok() {}, fail() {} }) }); await a.ready; return a; };
		let agents = await startAgents();
		const browser = await chromium.launch();
		t.after(async () => { if (prevHome === undefined) delete process.env.PHI_HOME; else process.env.PHI_HOME = prevHome; await browser.close(); agents.stop(); await hub.close(); relay.close(); });
		const page = await (await browser.newContext({ viewport: { width, height: width < 600 ? 874 : 820 }, hasTouch: true, serviceWorkers: "block" })).newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${relay.origin}/#key=${secret}`);
		await page.waitForSelector("#messages .msg", { timeout: 20_000 });
		await page.waitForFunction(() => relayEvents.online);
		// The Mac goes away.
		agents.stop();
		for (let i = 0; i < 100 && relay.agents(); i++) await new Promise(r => setTimeout(r, 50));
		await page.waitForFunction(() => !relayEvents.online);
		await page.fill("#input", "kept for later");
		await page.dispatchEvent("#input", "input");
		await page.evaluate(() => $("form").requestSubmit()); /* the Send button or Enter, whichever this layout uses */
		// After the page's 12 s wait for the Mac: in the outbox, "Sending" shown, no "Not sent", no error text.
		await page.waitForFunction(() => (localStorage.phiOutbox || "").includes("kept for later"), null, { timeout: 30_000 });
		assert.equal(await page.textContent("#composerStatus"), "Sending");
		assert.equal(await page.isVisible("#outboxCancel"), true, "can cancel");
		assert.equal(await page.inputValue("#input"), "", "the text is not put back as failed");
		// The Mac comes back: sent once, the status clears.
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, messages: [{ id: "a", role: "assistant", text: "hello" }] }) });
		agents = await startAgents();
		await page.waitForFunction(() => !localStorage.phiOutbox, null, { timeout: 20_000 });
		await page.waitForFunction(() => document.querySelector("#composerStatus").textContent === "", null, { timeout: 10_000 });
		assert.equal(await page.isVisible("#outboxCancel"), false);
		// A second resend of the same cid (e.g. the reply was lost) is still queued once.
		const cid = await page.evaluate(() => pendingPrompts.find(p => p.text === "kept for later")?.cid);
		// A slow machine can let the stand-in session go stale (nothing polls /next here): it says it is still there.
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, messages: [{ id: "a", role: "assistant", text: "hello" }] }) });
		if (cid) await page.evaluate(c => relayApi("/api/sessions/s1/prompt", { method: "POST", body: JSON.stringify({ cid: c, text: "kept for later", images: [] }) }), cid);
		const got = await fetch(`${base}/agent/s1/next`, { headers: auth }).then(r => r.json());
		assert.deepEqual(got.prompts.map(p => p.text), ["kept for later"], "exactly once");
	});
}

test("page: Cancel takes a waiting message back into the box", { timeout: 60_000 }, async t => {
	const hub = await startRemoteHub({ token: "c".repeat(32), port: 0, home: mkdtempSync(join(tmpdir(), "phi-outbox-")) });
	const browser = await chromium.launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${"c".repeat(32)}` }, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, messages: [{ id: "a", role: "assistant", text: "hello" }] }) });
	const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
	await page.goto(`${base}/#token=${"c".repeat(32)}`);
	await page.waitForSelector("#messages .msg");
	await page.evaluate(() => { outboxAdd({ cid: "x1", sid: "s1", text: "take me back", body: "{}" }); pendingPrompts.push({ id: 99, cid: "x1", session: "s1", text: "take me back", known: new Set(), failed: false }); });
	assert.equal(await page.textContent("#composerStatus"), "Sending");
	await page.click("#outboxCancel");
	assert.equal(await page.inputValue("#input"), "take me back");
	assert.equal(await page.evaluate(() => localStorage.phiOutbox ?? null), null);
	assert.equal(await page.textContent("#composerStatus"), "");
});
