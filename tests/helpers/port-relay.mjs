// The real relay on this machine for tests of Mac pages at addresses of their own: the router and both slot Workers in Node,
// told apart by host name (*.localhost is this machine in Chromium and WebKit), rooms as in worker/src Room, the real Mac
// side (hub, relay agents, tickets), and a Phi page paired with it. pages: false = a relay without the host names.
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer } from "ws";
import { startRemoteHub } from "../../plugins/remote/hub/remote-hub.ts";
import { portTickets } from "../../plugins/remote/transports/cloudflare/port-tickets.ts";
import { startRelayAgents } from "../../plugins/remote/transports/cloudflare/relay-agent.ts";
import router, { resetLiveCache } from "../../plugins/remote/transports/cloudflare/worker/router/index.ts";
import worker from "../../plugins/remote/transports/cloudflare/worker/src/index.ts";

export const until = async (what, f, ms = 10_000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw Error(`never: ${what}`); };

/** delay: ms each way for every answer and frame, to stand in for a real line. */
export async function portRelay({ pages = true, delay = 0 } = {}) {
	const state = { live: "blue" }, rooms = new Map(), wss = new WebSocketServer({ noServer: true }), seen = [], line = f => delay ? setTimeout(f, delay) : f();
	const srv = createServer(), env = {};
	await new Promise(r => srv.listen(0, r));
	const port = srv.address().port, phi = `http://rc.localhost:${port}`;
	if (pages) Object.assign(env, { PORT_PAGES: `http://*-pi.localhost:${port}`, PHI_ORIGIN: phi });
	const slot = name => ({ fetch: q => worker.fetch(q, { ...env, PHI_SLOT: name, ROOMS: { idFromName: n => n, get: n => ({ fetch: () => new Response(null, { headers: { "x-room": `${name}/${n}` } }) }) } }) });
	const relayEnv = { ...env, LIVE: { get: async () => state.live }, BLUE: slot("blue"), GREEN: slot("green"), PASSKEYS: { idFromName: n => n, get: () => ({ fetch: async () => new Response("{}") }) } };
	const answer = req => { resetLiveCache(); return router.fetch(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers }), relayEnv); };
	srv.on("request", async (req, res) => {
		const r = await answer(req), headers = Object.fromEntries(r.headers);
		seen.push({ host: req.headers.host, url: req.url, status: r.status });
		// http here, https there: the page's own policy otherwise stays as it is.
		if (headers["content-security-policy"]) headers["content-security-policy"] = headers["content-security-policy"].replace("frame-src https:", "frame-src http:").replace("wss://", "ws://");
		const body = Buffer.from(await r.arrayBuffer());
		line(() => { res.writeHead(r.status, headers); res.end(body); });
	});
	srv.on("upgrade", async (req, sock, head) => {
		const r = await answer(req), id = r.headers.get("x-room");
		seen.push({ host: req.headers.host, url: req.url, status: r.status, room: id });
		if (!id) return sock.end(`HTTP/1.1 ${r.status} no\r\n\r\n`);
		const role = new URL(req.url, "http://x").pathname.split("/").pop(), other = role === "agent" ? "phone" : "agent";
		wss.handleUpgrade(req, sock, head, ws => {
			const room = rooms.get(id) ?? rooms.set(id, { agent: new Set(), phone: new Set() }).get(id), signal = on => JSON.stringify({ signal: on ? "agent-online" : "agent-offline" });
			if (role === "agent") for (const old of room.agent) { room.agent.delete(old); old.close(1000, "replaced"); }
			room[role].add(ws);
			if (role === "agent") for (const p of room.phone) p.send(signal(true)); else ws.send(signal(room.agent.size));
			ws.on("message", x => { const s = String(x); line(() => { if (s === "ping") ws.send("pong"); else for (const p of room[other]) p.send(s); }); });
			ws.on("close", () => { if (room[role].delete(ws) && role === "agent" && !room.agent.size) for (const p of room.phone) p.send(signal(false)); });
		});
	});
	/** Agent sockets in a slot's rooms of tickets and of Phi. */
	const agents = name => [...rooms].filter(([k]) => k.startsWith(name)).reduce((n, [, r]) => n + r.agent.size, 0);
	return {
		phi, mac: `http://127.0.0.1:${port}`, state, seen, rooms, agents, env: relayEnv,
		host: p => `http://${p}-pi.localhost:${port}`,
		/** What a deploy does to a slot: its sockets drop. */
		restart: name => { for (const [k, r] of rooms) if (k.startsWith(name)) for (const w of [...r.agent, ...r.phone]) w.terminate(); },
		close: () => { for (const w of wss.clients) w.terminate(); srv.closeAllConnections(); srv.close(); },
	};
}

/** The Mac: its own hub, a session that posted `posted`, the agents of Phi's link and the tickets. `now` moves the tickets' clock. */
export async function portMac(t, relay, { posted = [], plugins = [], clock = { skew: 0 }, checkMs = 200 } = {}) {
	const token = randomBytes(24).toString("base64url"), secret = randomBytes(32).toString("base64url"), dir = mkdtempSync(join(tmpdir(), "port-tickets-")), path = join(dir, "port-tickets.json");
	const hub = await startRemoteHub({ token, port: 0, plugins }), localBase = `http://127.0.0.1:${hub.port}`, route = () => ({ pick: () => "proxy", ok() {}, fail() {} });
	const post = ports => fetch(`${localBase}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "s", cwd: "/tmp", messages: [{ id: "a", role: "assistant", text: `ready here ${ports.map(p => `http://localhost:${p}/`).join(" ")}`, timestamp: Date.now() }] }) });
	await post(posted);
	const make = () => portTickets({ origin: relay.mac, localBase, localToken: token, dir, route, now: () => Date.now() + clock.skew, checkMs, retryMs: 100 });
	const mac = { hub, token, secret, path, clock, post, make, tickets: make() };
	await mac.tickets.ready;
	const agents = startRelayAgents({ origin: relay.mac, secret, localBase, localToken: token, tickets: { page: b => mac.tickets.page(b), code: a => mac.tickets.code(a) }, route });
	await agents.ready; await until("the Mac is in both slots", () => agents.allUp());
	t.after(async () => { mac.tickets.stop(); agents.stop(); await hub.close(); });
	return mac;
}
/** Phi's page, paired. Playwright's WebKit answers nothing more from a page that a worker claims while it is open (today's Phi page
 *  too), so there Phi goes without its own worker; pages at their own address do not need it. */
export async function phiPage(page, relay, mac) {
	const own = page.context().browser().browserType().name() !== "webkit";
	await page.addInitScript(([phi, own]) => { if (location.origin !== phi) return; localStorage.phiPasskeyNo = "1"; if (!own) navigator.serviceWorker.register = () => new Promise(() => {}); }, [relay.phi, own]);
	await page.goto(`${relay.phi}/#key=${mac.secret}`);
	await page.waitForFunction(own => (!own || !!navigator.serviceWorker.controller) && relayEvents?.online, own);
	return page;
}
