// @area relay/pins @speed pr
// @passes-on-base only its cleanup changed (2026-12-26): an unset PHI_HOME is deleted again, not set to the text undefined
// brook 11-17 ~19:58: "about 1h ago, my phone cannot connect to it. so if the blue-green ready, later hope the connection
// is stable?" One stuck case: the live slot loses the Mac's socket (the Mac still holds the other slot) and the phone sits
// on "agent-offline" forever. Real Chromium at iPhone 402 and iPad 1180, a local stand-in for router + both slots, the real
// Mac relay agents and hub: blue's Mac socket goes down and stays down; the phone moves to green within ~3 s (+ slack),
// never reloads, keeps working, and its link log records the fallback and reaches ~/.phi/phone-link.log.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer } from "ws";
import { chromium } from "playwright";
import worker from "../../../../plugins/remote/transports/cloudflare/worker/src/index.ts";
import { startRelayAgents } from "../../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { startRemoteHub } from "../../../../plugins/remote/hub/remote-hub.ts";

const htmlFor = async slot => (await (await worker.fetch(new Request("https://rc.test/"), { PHI_SLOT: slot })).text()).replace(/<script nonce="[^"]*"/g, "<script");

async function fakeRelay() {
	const state = { live: "blue", pages: { blue: await htmlFor("blue"), green: await htmlFor("green") }, loads: 0, blocked: new Set() };
	const rooms = new Map(), wss = new WebSocketServer({ noServer: true });
	const roomOf = (slot, id) => { const k = slot + id; if (!rooms.has(k)) rooms.set(k, { agent: new Set(), phone: new Set() }); return rooms.get(k); };
	const pick = url => { const s = url.searchParams.get("slot"); return s === "blue" || s === "green" ? s : state.live; };
	const srv = createServer((req, res) => {
		const url = new URL(req.url, "http://x"), slot = pick(url);
		if (url.pathname === "/slots") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ live: state.live, slots: ["blue", "green"] })); }
		if (url.pathname === "/version") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ build: "same", slot, live: state.live })); }
		if (url.pathname === "/") { state.loads++; res.writeHead(200, { "content-type": "text/html" }); return res.end(state.pages[slot].replace(/PHI_BUILD="[^"]+"/, 'PHI_BUILD="same"')); }
		res.writeHead(404); res.end();
	});
	srv.on("upgrade", (req, sock, head) => {
		const url = new URL(req.url, "http://x"), m = url.pathname.match(/^\/socket\/([a-f0-9]{64})\/(agent|phone)$/); if (!m) return sock.destroy();
		const slot = pick(url);
		if (m[2] === "agent" && state.blocked.has(slot)) return sock.destroy();
		wss.handleUpgrade(req, sock, head, ws => {
			const r = roomOf(slot, m[1]), role = m[2];
			if (role === "agent") { for (const o of r.agent) o.close(1000, "replaced"); r.agent.add(ws); for (const p of r.phone) p.send(JSON.stringify({ signal: "agent-online" })); }
			else { r.phone.add(ws); ws.send(JSON.stringify({ signal: r.agent.size ? "agent-online" : "agent-offline" })); }
			ws.on("message", x => { const s = String(x); if (s === "ping") return ws.send("pong"); for (const p of r[role === "phone" ? "agent" : "phone"]) p.send(s); });
			ws.on("close", () => { r[role].delete(ws); if (role === "agent" && !r.agent.size) for (const p of r.phone) p.send(JSON.stringify({ signal: "agent-offline" })); });
		});
	});
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	/** The Mac's socket on one slot dies and cannot come back (the 10:58Z case as far as it can be guessed). */
	const cutAgent = slot => { state.blocked.add(slot); for (const [k, r] of rooms) if (k.startsWith(slot)) for (const w of r.agent) w.terminate(); };
	const agents = slot => [...rooms].filter(([k]) => k.startsWith(slot)).reduce((n, [, r]) => n + r.agent.size, 0);
	return { state, cutAgent, agents, origin: `http://127.0.0.1:${srv.address().port}`, close: () => { wss.close(); srv.close(); } };
}

for (const width of [402, 1180]) {
	test(`slot fallback at ${width}px: the live slot loses the Mac, the phone moves to the other slot within ~3 s, no reload`, { timeout: 60_000 }, async t => {
		const home = mkdtempSync(join(tmpdir(), "phi-fallback-")), prevHome = process.env.PHI_HOME; process.env.PHI_HOME = home;
		const relay = await fakeRelay();
		const token = "t".repeat(32), secret = randomBytes(32).toString("base64url");
		const hub = await startRemoteHub({ token, port: 0 }), base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, messages: [{ id: "a", role: "assistant", text: "hello" }] }) });
		const agents = startRelayAgents({ origin: relay.origin + "/", secret, localBase: base, localToken: token, route: () => ({ pick: () => "proxy", ok() {}, fail() {} }) });
		await agents.ready;
		for (let i = 0; i < 100 && (relay.agents("green") < 1 || relay.agents("blue") < 1); i++) await new Promise(r => setTimeout(r, 50));
		const browser = await chromium.launch();
		t.after(async () => { if (prevHome === undefined) delete process.env.PHI_HOME; else process.env.PHI_HOME = prevHome; await browser.close(); agents.stop(); await hub.close(); relay.close(); });
		const page = await (await browser.newContext({ viewport: { width, height: width < 600 ? 874 : 820 }, hasTouch: true, serviceWorkers: "block" })).newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${relay.origin}/#key=${secret}`);
		await page.waitForSelector("#messages .msg", { timeout: 20_000 });
		await page.waitForFunction(() => relayEvents.online);
		assert.equal(await page.evaluate(() => relaySlot), "blue");
		relay.cutAgent("blue");
		const t0 = Date.now();
		await page.waitForFunction(() => relaySlot === "green" && relayEvents.online, null, { timeout: 8_000 });
		const ms = Date.now() - t0;
		console.log(`# ${width}px fallback blue -> green in ${ms} ms`);
		assert.ok(ms < 4_500, `moved in ${ms} ms`);
		// Live still says blue: the 5 s /slots poll must not pull the phone back onto the dead slot.
		await page.waitForTimeout(6_000);
		assert.equal(await page.evaluate(() => relaySlot), "green", "stays off the slot whose Mac socket is down");
		assert.equal(relay.state.loads, 1, "no reload");
		const sessions = await page.evaluate(() => relayApi("/api/sessions"));
		assert.ok(sessions.some(s => s.id === "s1"), "requests work on the new slot");
		const ring = await page.evaluate(() => JSON.parse(localStorage.phiLinkLog).map(x => x.e));
		for (const e of ["agent-offline", "fallback", "moved"]) assert.ok(ring.includes(e), `${e} in ${ring}`);
		await page.evaluate(() => phiLinkFlush());
		const file = join(home, "phone-link.log");
		for (let i = 0; i < 40 && !(existsSync(file) && /fallback/.test(readFileSync(file, "utf8"))); i++) await new Promise(r => setTimeout(r, 100));
		const lines = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
		assert.ok(lines.some(l => l.e === "fallback" && l.to === "green"));
		assert.equal(lines[0].device, width < 600 ? "iPhone" : "iPad");
	});
}
