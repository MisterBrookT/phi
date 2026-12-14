// @area relay/pins @speed pr
// @passes-on-base brook 12-09 prepare for public: the example host replaces brook's real one; same behaviour checked
// brook 11-06: a share link opens ONLY Exp 112 (dashkit :3320 /x112 and its /api/x112c fetches), read-only, expiring and
// revocable, with its own key; the pairing key is never shared.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer, WebSocket as WS } from "ws";
import { chromium } from "playwright";
process.env.PHI_SHARES_PATH = join(mkdtempSync(join(tmpdir(), "shares-")), "shares.json");
const S = await import("../../../../plugins/remote/transports/cloudflare/share-links.ts");
const { remoteServiceWorker, pinSigninHtml } = await import("../../../../plugins/remote/web/remote-sw.ts");
const { sealRelayFrame, openRelayFrame, relayRoom } = await import("../../../../plugins/remote/transports/cloudflare/relay-agent.ts");
const EXP = { port: 3320, label: "Exp 112", paths: ["/x112", "/api/x112c*"] };

test("scope: the page and its curve fetches, GET only; not the dashboard, other paths, ports, or tricks", () => {
	const s = S.createShare(EXP);
	for (const path of ["/x112", "/api/x112c?sizing=start", "/api/x112c"]) assert.ok(S.inScope(s, { port: 3320, path, method: "GET" }), path);
	for (const [port, path, method] of [[3320, "/", "GET"], [3320, "/x112/", "GET"], [3320, "/x1123", "GET"], [3320, "/api/runs", "GET"], [3301, "/x112", "GET"],
		[3320, "/x112", "POST"], [3320, "/api/x112c/../runs", "GET"], [3320, "/api/x112c%2f..%2fruns", "GET"], [3320, "//x112", "GET"]])
		assert.ok(!S.inScope(s, { port, path, method }), `${port} ${method} ${path}`);
	assert.match(S.shareUrl("https://rc.example.com", s), /^https:\/\/rc\.example\.com\/pin\/3320\/x112#share=/);
});

test("answers: pi-rc requests and hello get nothing; out of scope 403; expired and revoked 403", async () => {
	const s = S.createShare(EXP), fetcher = async u => new Response(`ok ${u}`, { headers: { "content-type": "text/html" } });
	const ask = (path, method = "GET", outer = "/api/pin-proxy") => S.answerShare(S.loadShares().find(x => x.id === s.id), { kind: "request", id: "1", path: outer, method: "POST", body: JSON.stringify({ port: 3320, path, method }) }, { fetcher });
	assert.equal(await S.answerShare(s, { kind: "hello", active: "" }), undefined);
	assert.equal((await ask("/x112", "GET", "/api/sessions")).status, 403, "no sessions, no other hub API");
	const ok = await ask("/x112"); assert.equal(ok.status, 200); assert.equal(Buffer.from(ok.body.data, "base64").toString(), "ok http://127.0.0.1:3320/x112");
	assert.equal((await ask("/")).status, 403);
	assert.equal((await S.answerShare(s, { kind: "request", id: "1", path: "/api/pin-proxy", method: "POST", body: JSON.stringify({ port: 3320, path: "/x112" }) }, { fetcher, now: Date.parse(s.expires) + 1 })).status, 403, "expired");
	assert.ok(S.revokeShare(s.id)); assert.equal((await ask("/x112")).status, 403, "revoked");
	assert.equal(S.createShare({ ...EXP, days: 14 }, undefined, 0).expires, new Date(14 * 86400000).toISOString());
});

// End to end: a stand-in relay (rooms by path, phone<->agent forwarding like worker/src) + the real share agent + a fresh browser.
async function rig(t) {
	const dash = createServer((req, res) => {
		if (req.url === "/x112") { res.writeHead(200, { "content-type": "text/html" }); return res.end(`<title>Exp 112</title><h1 id=h>Exp 112</h1><script>fetch('api/x112c?sizing=start').then(r=>r.text()).then(t=>document.getElementById('h').textContent+=' '+t)</script>`); }
		if (req.url.startsWith("/api/x112c")) { res.writeHead(200, { "content-type": "application/json" }); return res.end('"curves"'); }
		res.writeHead(200, { "content-type": "text/html" }); res.end("<h1>FULL DASHBOARD</h1>");
	});
	await new Promise(r => dash.listen(0, "127.0.0.1", r));
	const srv = createServer((req, res) => {
		if (req.url === "/sw.js") { res.writeHead(200, { "content-type": "text/javascript", "service-worker-allowed": "/" }); return res.end(remoteServiceWorker); }
		if (req.url.startsWith("/pin/")) { res.writeHead(200, { "content-type": "text/html" }); return res.end(pinSigninHtml); }
		res.writeHead(200, { "content-type": "text/html" }); res.end("<h1>pi-rc</h1>");
	});
	const rooms = new Map(), wss = new WebSocketServer({ noServer: true });
	srv.on("upgrade", (req, sock, head) => {
		const m = req.url.match(/^\/socket\/([a-f0-9]{64})\/(agent|phone)$/); if (!m) return sock.destroy();
		wss.handleUpgrade(req, sock, head, ws => {
			const r = rooms.get(m[1]) ?? { agent: new Set(), phone: new Set() }; rooms.set(m[1], r); r[m[2]].add(ws);
			ws.on("message", d => { if (String(d) === "ping") return ws.send("pong"); for (const p of r[m[2] === "phone" ? "agent" : "phone"]) p.send(String(d)); });
			ws.on("close", () => r[m[2]].delete(ws));
		});
	});
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	const base = `http://127.0.0.1:${srv.address().port}`, port = dash.address().port;
	const s = S.createShare({ port, label: "Exp 112", paths: ["/x112", "/api/x112c*"] });
	const agents = S.startShareAgents({ origin: base, socket: u => new WS(u), everyMs: 300 });
	t.after(() => { agents.stop(); wss.close(); srv.close(); dash.close(); });
	return { base, port, s, rooms, agents };
}
const body = p => p.evaluate(() => document.body.innerText);
const until = (p, re, timeout = 15000) => p.waitForFunction(r => new RegExp(r).test(document.body.innerText), re.source, { timeout });

for (const [n, w] of [["iPhone", 390], ["iPad", 1240]]) test(`fresh profile at ${w}: the share link loads Exp 112 with its curves; the dashboard is refused (${n})`, async t => {
	const r = await rig(t);
	const b = await chromium.launch(); t.after(() => b.close());
	const ctx = await b.newContext({ viewport: { width: w, height: 900 } }); const p = await ctx.newPage();
	await p.goto(S.shareUrl(r.base, r.s)); await until(p, /Exp 112 "curves"/);
	assert.ok(!p.url().includes(r.s.secret), "key leaves the address bar");
	const q = await ctx.newPage(); await q.goto(`${r.base}/pin/${r.port}/`); await until(q, /Not shared|Paste the pairing link/);
	assert.ok(!/FULL DASHBOARD/.test(await body(q)));
	const other = await ctx.newPage(); await other.goto(`${r.base}/pin/3301/`); await until(other, /Paste the pairing link/);
});

test("the share key in pi-rc or as a pairing key opens nothing: its room has no sessions, other ports have no key", async t => {
	const r = await rig(t);
	const ws = new WS(`${r.base.replace("http", "ws")}/socket/${relayRoom(r.s.secret)}/phone`); await new Promise(o => ws.on("open", o));
	const got = []; ws.on("message", d => { try { got.push(openRelayFrame(r.s.secret, String(d))); } catch {} });
	ws.send(sealRelayFrame(r.s.secret, { kind: "hello", active: "" }));
	ws.send(sealRelayFrame(r.s.secret, { kind: "request", id: "a", path: "/api/sessions", method: "GET", body: "" }));
	ws.send(sealRelayFrame(r.s.secret, { kind: "request", id: "b", path: "/api/pin-proxy", method: "POST", body: JSON.stringify({ port: r.port, path: "/", method: "GET" }) }));
	await new Promise(o => setTimeout(o, 800)); ws.close();
	assert.deepEqual(got.map(m => [m.id, m.status]).sort(), [["a", 403], ["b", 403]], "no sessions event, both refused");
});

test("revoking closes the share's room within the sync interval; a loaded link then gets refused", async t => {
	const r = await rig(t);
	const b = await chromium.launch(); t.after(() => b.close());
	const p = await (await b.newContext()).newPage();
	await p.goto(S.shareUrl(r.base, r.s)); await until(p, /Exp 112/);
	S.revokeShare(r.s.id);
	// The next sync (every 300 ms here) closes the agent; wait for the room to empty, not a fixed sleep a loaded Mac outruns.
	const agents = () => r.rooms.get(relayRoom(r.s.secret))?.agent.size ?? 0;
	for (const end = Date.now() + 10000; agents() && Date.now() < end;) await new Promise(o => setTimeout(o, 50));
	assert.equal(agents(), 0, "no agent in the room");
	await p.reload(); await until(p, /did not answer|Paste the pairing link|Not shared|Mac did not answer/, 40000);
	assert.ok(!/Exp 112 "curves"/.test(await body(p)));
});
