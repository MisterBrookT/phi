// @area relay/pins @speed pr
// brook 12-27: VS Code on the iPad goes over the relay, "one way for every device", and the same way serves any server on the Mac
// with a live connection. Rules, through the real page, agent and hub with a local relay:
// - a page under /pin/<port>/ gets working WebSockets to that port: text and binary, big messages whole and in order, its protocol;
// - only a port an action opened, or one in a session's recent link, is reachable; any other local port is refused, and the
//   hub's own port always;
// - pages, and files without that mark, are asked for every time (brook 11-06: an old Exp 112 was shown);
// - a file over the relay's frame limit arrives whole, and one its server marks as never changing is asked for once;
// - a closed frame ends its sockets on the Mac, and so does a phone that goes away without a word.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import test from "node:test";
import { WebSocketServer } from "ws";
import { fakeRelay } from "../preview/rig.mjs";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { startRemoteRelayAgent } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { relayPorts } from "../../../plugins/remote/transports/cloudflare/relay-ports.ts";

useBrowser();
const big = randomBytes(3_300_000), sum = b => createHash("sha256").update(b).digest("hex");
const until = async (what, f) => { for (let i = 0; i < 200; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 25)); } assert.fail(`never: ${what}`); };

/** A server on the Mac: a page, a big file for ever, and an echo socket that also sends 60 numbered messages of mixed sizes. */
async function site(t) {
	const asked = [], live = new Set(), wss = new WebSocketServer({ noServer: true, handleProtocols: () => "phi-test" });
	const srv = createServer((q, r) => { asked.push(q.url); if (q.url === "/day.js") { r.writeHead(200, { "content-type": "text/javascript", "cache-control": "max-age=86400" }); return r.end("1"); } if (q.url === "/big.bin") { r.writeHead(200, { "content-type": "application/octet-stream", "cache-control": "public, max-age=31536000" }); return r.end(big); } r.writeHead(200, { "content-type": "text/html" }); r.end("<!doctype html><html><head><title>x</title></head><body>site</body></html>"); });
	srv.on("upgrade", (q, s, h) => wss.handleUpgrade(q, s, h, ws => { live.add(ws); ws.on("close", () => live.delete(ws)); ws.on("message", (d, bin) => { if (String(d) === "count") for (let i = 0; i < 60; i++) ws.send(`${i}:` + "x".repeat(i % 7 ? 10 : 90_000)); else ws.send(d, { binary: bin }); }); ws.headers = q.headers; }));
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	t.after(() => { for (const w of live) w.terminate(); srv.close(); });
	return { port: srv.address().port, asked, live };
}
async function paired(t) {
	const open = await site(t), shut = await site(t), token = "p".repeat(32), secret = randomBytes(32).toString("base64url");
	const hub = await startRemoteHub({ token, port: 0, plugins: [ctx => ({ route: (m, p) => p === "/api/launch" ? (ctx.openPort(open.port), { status: 200, body: {} }) : undefined })] });
	const relay = await fakeRelay(), agent = startRemoteRelayAgent({ origin: relay.origin + "/", secret, localBase: `http://127.0.0.1:${hub.port}`, localToken: token });
	await agent.ready;
	t.after(async () => { agent.stop(); relay.close(); await hub.close(); });
	await fetch(`http://127.0.0.1:${hub.port}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "s", cwd: "/tmp", messages: [{ id: "a", role: "assistant", text: "ready here", timestamp: Date.now() }] }) });
	const page = await newPage(t, { viewport: { width: 1180, height: 820 } });
	await page.goto(`${relay.origin}/#key=${secret}`);
	await page.waitForFunction(() => !!navigator.serviceWorker.controller && relayEvents?.online);
	return { page, open, shut, hub };
}
const frame = (page, port) => page.evaluate(p => new Promise(ok => { document.getElementById("ff")?.remove(); const f = document.createElement("iframe"); f.id = "ff"; f.onload = () => ok(f.contentDocument.body.innerText); f.src = `/pin/${p}/`; document.body.append(f); }), port);
/** Opens a socket inside the frame, or straight through the page (what a hostile frame could call). */
const dial = (page, port) => page.evaluate(p => new Promise(ok => { const s = window.phiPortSocket(p, "/", [], { open: () => ok("open"), message() {}, close: c => ok("closed " + c) }); void s; }), port);

test("a page under /pin/ has live sockets to its own port, and to no other", { timeout: 60_000 }, async t => {
	const { page, open, shut, hub } = await paired(t);
	assert.equal(await dial(page, open.port), "closed 1006", "nothing opened it yet");
	await page.evaluate(() => relayApi("/api/launch", { method: "POST", body: "{}" }));
	assert.equal(await frame(page, open.port), "site");
	const got = await page.evaluate(() => { const w = document.getElementById("ff").contentWindow; return w.eval(`new Promise((ok, bad) => {
		const s = new WebSocket("ws://" + location.host + location.pathname + "live?x=1", ["phi-test"]), nums = []; s.binaryType = "arraybuffer"; const out = {};
		s.onclose = () => bad(Error("closed"));
		s.onopen = () => { out.protocol = s.protocol; s.send("héllo"); };
		s.onmessage = e => { if (out.text === undefined) { out.text = e.data; const b = new Uint8Array(1600000); for (let i = 0; i < b.length; i++) b[i] = i % 251; s.send(b); return; }
			if (!out.binary) { const b = new Uint8Array(e.data); out.binary = b.length + ":" + b.every((v, i) => v === i % 251); s.send("count"); return; }
			nums.push(parseInt(e.data)); if (nums.length === 60) { out.order = nums.every((n, i) => n === i); ok(out); } }; })`); });
	assert.deepEqual(got, { protocol: "phi-test", text: "héllo", binary: "1600000:true", order: true });
	const [ws] = open.live;
	assert.equal(ws.headers.host, `127.0.0.1:${open.port}`);
	assert.ok(!/Bearer|token/i.test(JSON.stringify(ws.headers)), "Phi's login stays with the hub");
	assert.equal(await dial(page, shut.port), "closed 1006");
	assert.equal(await dial(page, hub.port), "closed 1006", "the hub's own port");
	assert.equal(shut.live.size + shut.asked.length, 0, "the other server never heard of it");
	await page.evaluate(() => { document.getElementById("ff").remove(); relayPortTick(); });
	await until("the Mac's end closes with the frame", () => open.live.size === 0);
});

test("a big file arrives whole, and one that never changes is asked for once", { timeout: 60_000 }, async t => {
	const { page, open } = await paired(t);
	await page.evaluate(() => relayApi("/api/launch", { method: "POST", body: "{}" }));
	await frame(page, open.port);
	const load = () => page.evaluate(() => document.getElementById("ff").contentWindow.eval(`fetch("big.bin").then(r => r.arrayBuffer()).then(b => crypto.subtle.digest("SHA-256", b)).then(d => [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, "0")).join(""))`));
	assert.equal(await load(), sum(big));
	await until("the device keeps it", () => page.evaluate(() => caches.open("phi-pin").then(c => c.keys()).then(k => k.length === 1)));
	assert.equal(await load(), sum(big));
	assert.equal(open.asked.filter(u => u === "/big.bin").length, 1);
	for (let i = 0; i < 2; i++) await page.evaluate(() => document.getElementById("ff").contentWindow.eval(`fetch("day.js").then(r => r.text())`));
	await frame(page, open.port);
	assert.equal(open.asked.filter(u => u === "/day.js").length, 2);
	assert.equal(open.asked.filter(u => u === "/").length, 2, "the page itself, each time");
});

test("a phone that goes away without a word: its sockets end; one that says it is there keeps them", { timeout: 20_000 }, async t => {
	const s = await site(t), sent = [];
	const base = createServer(); base.on("upgrade", (q, sock, head) => { const up = new URL(q.url, "http://x"); q.url = up.searchParams.get("path"); sock.on("error", () => {}); s.fwd(q, sock, head); });
	const wss = new WebSocketServer({ noServer: true }); let live = 0;
	s.fwd = (q, sock, head) => wss.handleUpgrade(q, sock, head, ws => { live++; ws.on("close", () => live--); });
	await new Promise(r => base.listen(0, "127.0.0.1", r)); t.after(() => base.close());
	const ports = relayPorts({ base: `http://127.0.0.1:${base.address().port}`, token: "t", quietMs: 300, send: m => sent.push(m) });
	t.after(() => ports.close());
	for (const sid of ["kept", "gone"]) ports.frame({ kind: "port-open", sid, port: s.port, path: "/" });
	await until("both open", () => live === 2);
	const beat = setInterval(() => ports.frame({ kind: "port-alive", sids: ["kept"] }), 50); t.after(() => clearInterval(beat));
	await until("the silent one ends", () => live === 1);
	assert.deepEqual(sent.filter(m => m.kind === "port-close").map(m => m.sid), ["gone"]);
	assert.equal(ports.size(), 1);
});
