// @area relay/pins @speed pr
// dashkit / for-you 11-06: brook opens /pin/<port>/ links directly (Chrome, phone). They must work with no pi-rc tab:
// the service worker opens its own encrypted relay link with the pairing key this browser stored. A fresh browser with no
// key gets a sign-in page (paste the pairing link once), never a bare 404/503, and nothing is reachable without the key.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";
import { chromium } from "playwright";
import { remoteServiceWorker, pinSigninHtml } from "../../../plugins/remote/web/remote-sw.ts";
import { relayRoom, sealRelayFrame, openRelayFrame } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";

// A stand-in relay plus Mac: /sw.js, /pin/* = the relay's sign-in page, and the phone socket of the paired room answers
// /api/pin-proxy like the hub (sealed frames only). Any other room is refused, like a wrong key.
async function relay(t) {
	const secret = randomBytes(32).toString("base64url"), room = relayRoom(secret), seen = [];
	const srv = createServer((req, res) => {
		if (req.url === "/sw.js") { res.writeHead(200, { "content-type": "text/javascript", "service-worker-allowed": "/" }); return res.end(remoteServiceWorker); }
		if (req.url.startsWith("/pin/")) { res.writeHead(200, { "content-type": "text/html" }); return res.end(pinSigninHtml); }
		res.writeHead(404); res.end("Not found");
	});
	const wss = new WebSocketServer({ noServer: true });
	srv.on("upgrade", (req, sock, head) => {
		if (req.url !== `/socket/${room}/phone`) { sock.destroy(); return; }
		wss.handleUpgrade(req, sock, head, ws => ws.on("message", d => {
			if (String(d) === "ping") return ws.send("pong");
			const m = openRelayFrame(secret, String(d)); seen.push(m);
			if (m.kind !== "request" || m.path !== "/api/pin-proxy") return;
			const q = JSON.parse(m.body);
			ws.send(sealRelayFrame(secret, { kind: "response", id: m.id, status: 200, body: { status: 200, type: "text/html", data: Buffer.from(`<h1>Mac page ${q.port} ${q.path}</h1>`).toString("base64") } }));
		}));
	});
	await new Promise(r => srv.listen(0, "127.0.0.1", r)); t.after(() => { wss.close(); srv.close(); });
	return { base: `http://127.0.0.1:${srv.address().port}`, secret, seen };
}
const text = p => p.evaluate(() => document.body.innerText);
const until = (p, re, timeout = 15000) => p.waitForFunction(r => new RegExp(r).test(document.body.innerText), re.source, { timeout });

test("fresh profile with only the pin URL: sign-in page; a pairing link once; then the Mac page, with no pi-rc tab ever open", async t => {
	const r = await relay(t);
	const b = await chromium.launch(); t.after(() => b.close());
	const ctx = await b.newContext(); const p = await ctx.newPage();
	await p.goto(r.base + "/pin/3320/x112");
	await until(p, /Paste the pairing link/);
	assert.ok(!/Mac page/.test(await text(p)), "nothing from the Mac without the key");
	assert.equal(r.seen.length, 0, "no request reached the Mac");
	await p.fill("#k", "not a link"); await p.click("form button"); await until(p, /not a phi pairing link/);
	await p.fill("#k", `${r.base}/#key=${r.secret}`); await p.click("form button");
	await until(p, /Mac page 3320 \/x112/);
	// Later, a new tab straight to another pin URL loads directly: the worker uses the stored key.
	await p.close(); const q = await ctx.newPage(); await q.goto(r.base + "/pin/3301/runs?x=1");
	await until(q, /Mac page 3301 \/runs\?x=1/);
	assert.ok(r.seen.every(m => m.kind === "request" && m.path === "/api/pin-proxy"), "only pin-proxy requests");
});

test("a pairing link with the pin URL (#key=) pairs a fresh browser in one tap and drops the key from the address", async t => {
	const r = await relay(t);
	const b = await chromium.launch(); t.after(() => b.close());
	const p = await (await b.newContext()).newPage();
	await p.goto(`${r.base}/pin/3320/#key=${r.secret}`);
	await until(p, /Mac page 3320 \//);
	assert.ok(!p.url().includes(r.secret), "key not left in the address bar");
});

test("a wrong key reaches nothing: sign-in page says the Mac did not answer", async t => {
	const r = await relay(t);
	const b = await chromium.launch(); t.after(() => b.close());
	const p = await (await b.newContext()).newPage();
	await p.goto(`${r.base}/pin/3320/#key=${randomBytes(32).toString("base64url")}`);
	await until(p, /did not answer|Paste the pairing link/, 30000);
	assert.ok(!/Mac page/.test(await text(p))); assert.equal(r.seen.length, 0);
});
