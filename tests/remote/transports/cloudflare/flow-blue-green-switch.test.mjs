// @area relay/pins @speed pr
// @passes-on-base test repair (12-09): the code changed on purpose or the test's setup was stale (CHANGELOG 2026-12-09)
// brook 11-17: "my goal is that when i worked on my ipad or iphone, even if i ship the new feature, my working not
// interupted. Instead, it just switched to new one without no relay. ... this should also made to some tests if possible.
// Which is robustness" and "when blue one is okay, then switch the old one to green one like within 1 seconds".
// Real Chromium at iPhone 402 and iPad 1180, a local stand-in for the router + two slot Workers (Node), the real Mac relay
// agents (one socket per slot) and the real local hub. A deploy restarts the idle slot (its sockets drop), then KV flips:
// the page moves its socket to the new slot with a link gap of at most 1.5 s, never shows offline, never reloads while
// in use, and a message typed and sent mid-switch reaches the Mac exactly once.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";
import { chromium } from "playwright";
import worker from "../../../../plugins/remote/transports/cloudflare/worker/src/index.ts";
import { startRelayAgents } from "../../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { startRemoteHub } from "../../../../plugins/remote/hub/remote-hub.ts";

const htmlFor = async slot => (await (await worker.fetch(new Request("https://rc.test/"), { PHI_SLOT: slot })).text()).replace(/<script nonce="[^"]*"/g, "<script");

/** Router + blue + green in one Node server, with the same room rules as worker/src (agent replaces agent, signals to phones). */
async function fakeRelay() {
	const state = { live: "blue", builds: { blue: "b1", green: "b1" }, pages: { blue: await htmlFor("blue"), green: await htmlFor("green") }, loads: 0 };
	const build0 = state.pages.blue.match(/PHI_BUILD="([^"]+)"/)[1];
	const rooms = new Map(), wss = new WebSocketServer({ noServer: true });
	const roomOf = (slot, id) => { const k = slot + id; if (!rooms.has(k)) rooms.set(k, { agent: new Set(), phone: new Set() }); return rooms.get(k); };
	const pick = url => { const s = url.searchParams.get("slot"); return s === "blue" || s === "green" ? s : state.live; };
	const srv = createServer((req, res) => {
		const url = new URL(req.url, "http://x"), slot = pick(url);
		if (url.pathname === "/slots") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ live: state.live, slots: ["blue", "green"] })); }
		if (url.pathname === "/version") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ build: state.builds[slot], slot, live: state.live })); }
		if (url.pathname === "/") { state.loads++; res.writeHead(200, { "content-type": "text/html" }); return res.end(state.pages[slot].replace(`PHI_BUILD="${build0}"`, `PHI_BUILD="${state.builds[slot]}"`)); }
		res.writeHead(404); res.end();
	});
	srv.on("upgrade", (req, sock, head) => {
		const url = new URL(req.url, "http://x"), m = url.pathname.match(/^\/socket\/([a-f0-9]{64})\/(agent|phone)$/); if (!m) return sock.destroy();
		const slot = pick(url);
		wss.handleUpgrade(req, sock, head, ws => {
			const r = roomOf(slot, m[1]), role = m[2]; ws.slot = slot;
			if (role === "agent") { for (const o of r.agent) o.close(1000, "replaced"); r.agent.add(ws); for (const p of r.phone) p.send(JSON.stringify({ signal: "agent-online" })); }
			else { r.phone.add(ws); ws.send(JSON.stringify({ signal: r.agent.size ? "agent-online" : "agent-offline" })); }
			ws.on("message", x => { const s = String(x); if (s === "ping") return ws.send("pong"); for (const p of r[role === "phone" ? "agent" : "phone"]) p.send(s); });
			ws.on("close", () => { r[role].delete(ws); if (role === "agent" && !r.agent.size) for (const p of r.phone) p.send(JSON.stringify({ signal: "agent-offline" })); });
		});
	});
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	/** A deploy of one slot: new build there, every socket on it drops (as a Worker deploy does). */
	const deploy = slot => { state.builds[slot] = "b" + Date.now(); for (const [k, r] of rooms) if (k.startsWith(slot)) for (const w of [...r.agent, ...r.phone]) w.terminate(); };
	const agents = slot => [...rooms].filter(([k]) => k.startsWith(slot)).reduce((n, [, r]) => n + r.agent.size, 0);
	return { state, deploy, agents, origin: `http://127.0.0.1:${srv.address().port}`, close: () => { wss.close(); srv.close(); } };
}

for (const width of [402, 1180]) {
	test(`blue/green flip at ${width}px: no offline, gap <= 1.5 s, no reload while in use, a mid-switch message arrives once`, { timeout: 60_000 }, async t => {
		const relay = await fakeRelay();
		const token = "t".repeat(32), secret = randomBytes(32).toString("base64url");
		const hub = await startRemoteHub({ token, port: 0 }), base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
		const put = () => fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "s1", cwd: "/tmp", busy: false, messages: [{ id: "a", role: "assistant", text: "hello" }] }) });
		await put();
		// The Mac side of the session: collect every prompt the hub hands to Pi.
		const prompts = []; let polling = true;
		(async () => { while (polling) { try { const r = await fetch(`${base}/agent/s1/next`, { headers: auth }); const v = await r.json(); prompts.push(...(v.prompts ?? [])); } catch { await new Promise(r => setTimeout(r, 100)); } } })();
		const agents = startRelayAgents({ origin: relay.origin + "/", secret, localBase: base, localToken: token, route: () => ({ pick: () => "proxy", ok() {}, fail() {} }) });
		await agents.ready;
		for (let i = 0; i < 100 && relay.agents("green") < 1; i++) await new Promise(r => setTimeout(r, 50));
		assert.equal(relay.agents("green"), 1, "the Mac holds a socket in the idle slot too");
		const browser = await chromium.launch();
		t.after(async () => { polling = false; await browser.close(); agents.stop(); await hub.close(); relay.close(); });
		const page = await (await browser.newContext({ viewport: { width, height: width < 600 ? 874 : 820 }, hasTouch: true, serviceWorkers: "block" })).newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; localStorage.phiPasskeyNo = "1"; });
		await page.goto(`${relay.origin}/#key=${secret}`);
		await page.waitForSelector("#messages .msg", { timeout: 20_000 });
		assert.equal(await page.evaluate(() => relaySlot), "blue");
		// Watch the link every 20 ms: the longest stretch without an open, Mac-online socket, and any offline badge.
		await page.evaluate(() => { window.gap = { max: 0, from: 0, offline: 0 }; setInterval(() => { const up = relaySocket?.readyState === 1 && relayEvents?.online; const now = performance.now(); if (!up) { gap.from ||= now; gap.max = Math.max(gap.max, now - gap.from); } else gap.from = 0; if (document.getElementById("connection").classList.contains("offline")) gap.offline++; }, 20); });
		// Ship: deploy green (its sockets drop; the Mac reconnects there), then flip KV once green is healthy.
		relay.deploy("green");
		for (let i = 0; i < 100 && relay.agents("green") < 1; i++) await new Promise(r => setTimeout(r, 50));
		await page.click("#input"); await page.keyboard.type("typed during the switch");
		relay.state.live = "green";
		await page.evaluate(() => relayEvents.slotCheck());
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => relaySlot === "green" && relayEvents.swaps >= 1, null, { timeout: 10_000 });
		await page.waitForFunction(() => !relayPending.size, null, { timeout: 10_000 });
		// Old blue now gets redeployed (next deploy): the page is on green and does not notice.
		relay.deploy("blue");
		await page.waitForTimeout(1500);
		const gap = await page.evaluate(() => window.gap);
		console.log(`# ${width}px link gap during flip: ${gap.max.toFixed(0)} ms, swap ${await page.evaluate(() => relayEvents.swapMs)} ms`);
		assert.ok(gap.max <= 1500, `gap ${gap.max} ms`);
		assert.equal(gap.offline, 0, "never shows offline");
		assert.equal(relay.state.loads, 1, "the page never reloaded");
		assert.equal(prompts.filter(p => (p.text ?? p) === "typed during the switch").length, 1, "the message reached the Mac once: " + JSON.stringify(prompts));
		// A new build is live, but brook just used the page: still no reload; the draft he types stays.
		await page.click("#input"); await page.keyboard.type("still typing");
		await page.evaluate(() => dispatchEvent(new Event("focus")));
		await page.waitForTimeout(500);
		assert.equal(relay.state.loads, 1, "no reload while in use");
		assert.equal(await page.inputValue("#input"), "still typing");
	});
}
