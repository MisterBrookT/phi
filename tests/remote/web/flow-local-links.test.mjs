// @area relay/pins @speed pr @deploy
// brook 11-09 (iPad screenshot, Phi-to app, Mon 9 Nov 16:51): tapping the Experiments link opened Safari at raw localhost:3320,
// "Safari can't open the page because it couldn't connect to the server." On a remote device every http://localhost:<port> link
// a session posts goes to the relay pin proxy (/pin/<port>/...), even on a fresh load before the service worker controls the
// page; a port with nothing listening on the Mac shows a note in its tab (brook 12-08: links open as tabs beside Chat), never a dead Safari page.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";
import { chromium } from "playwright";
const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const { remoteRelayWebScript } = await import("../../../plugins/remote/web/remote-relay-web.ts");
const { remoteServiceWorker } = await import("../../../plugins/remote/web/remote-sw.ts");
const { startRemoteRelayAgent } = await import("../../../plugins/remote/transports/cloudflare/relay-agent.ts");
const { renderRemoteMarkdown } = await import("../../../plugins/remote/session/remote-markdown.ts");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");

async function rig(t) {
	/* brook 11-09 deploy #3: the real Experiments server (python http.server) answers HEAD with 501; the pane said "Nothing is running" and the live check failed. Any answer means a server is there. */
	const exp = createServer((q, r) => { if (q.method === "HEAD") { r.writeHead(501); return r.end(); } r.writeHead(200, { "content-type": "text/html" }); r.end("<table id=runs><tr><td>exp 112</td><td>0.123</td></tr></table>"); });
	await new Promise(r => exp.listen(0, "127.0.0.1", r));
	const dead = createServer(); await new Promise(r => dead.listen(0, "127.0.0.1", r)); const deadPort = dead.address().port; dead.close();
	const port = exp.address().port, expUrl = `http://localhost:${port}`, deadUrl = `http://localhost:${deadPort}/kairos/results-preview`;
	// brook 11-13: a localhost link a session posted opens with no pin; one posted more than a day ago says it expired.
	const fresh = createServer((q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end("<h1 id=dev>dev server</h1>"); });
	await new Promise(r => fresh.listen(0, "127.0.0.1", r)); t.after(() => fresh.close());
	const freshUrl = `http://localhost:${fresh.address().port}/`, oldUrl = "http://localhost:20001/";
	const linkMsg = (id, label, url, timestamp) => ({ id, role: "assistant", text: `[${label}](${url})`, html: renderRemoteMarkdown(`[${label}](${url})`), timestamp });
	const extra = [linkMsg("b", "fresh dev page", freshUrl, Date.now() - 60_000), linkMsg("c", "old dev page", oldUrl, Date.now() - 25 * 3600_000), linkMsg("d", "the review", deadUrl, Date.now() - 60_000)];
	const page = remoteAppHtml.replace("<script>", `<script>\n${remoteRelayWebScript}\n`);
	const srv = createServer((req, res) => {
		if (req.url === "/sw.js") { res.writeHead(200, { "content-type": "text/javascript", "service-worker-allowed": "/" }); return res.end(remoteServiceWorker); }
		if (req.url.startsWith("/pin/")) { res.writeHead(503, { "content-type": "text/html" }); return res.end("no worker"); }
		res.writeHead(200, { "content-type": "text/html" }); res.end(page);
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
	const origin = `http://127.0.0.1:${srv.address().port}`, token = "l".repeat(32), secret = randomBytes(32).toString("base64url");
	const hub = await startRemoteHub({ token, port: 0 });
	await fetch(`http://127.0.0.1:${hub.port}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "phi", cwd: "/tmp", footer: { model: "m" }, messages: [{ id: "a", role: "assistant", text: `See [the runs](${expUrl}/) now`, html: renderRemoteMarkdown(`See [the runs](${expUrl}/) now`), timestamp: Date.now() - 60_000 }, ...extra] }) });
	const agent = startRemoteRelayAgent({ origin: origin + "/", secret, localBase: `http://127.0.0.1:${hub.port}`, localToken: token });
	await agent.ready;
	t.after(async () => { agent.stop(); await hub.close(); wss.close(); srv.close(); exp.close(); });
	return { origin, secret, expUrl, deadUrl, deadPort };
}

const shots = process.env.PHI_LINK_SHOTS;
for (const width of [1180, 390, 1440]) test(`local links open through the pin proxy on a fresh load, never raw localhost (${width}px)`, async t => {
	const r = await rig(t), browser = await chromium.launch(); t.after(() => browser.close());
	const ctx = await browser.newContext({ viewport: { width, height: 860 }, hasTouch: width < 1400 });
	const raw = []; ctx.on("request", q => { if (/^http:\/\/localhost:/.test(q.url())) raw.push(q.url()); });
	ctx.on("page", async p => { if (!page || p === page) return; await p.waitForLoadState().catch(() => {}); raw.push("popup " + p.url() + " " + step); });
	let page, step = "chat"; page = await ctx.newPage();
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	await page.goto(`${r.origin}/#key=${r.secret}`);
	await page.waitForSelector("#messages >> text=See");
	await page.click("#messages a:has-text('the runs')");
	await page.waitForTimeout(1500);
	if (shots) await page.screenshot({ path: `${shots}-${width}.png` });
	await page.waitForSelector("#wsPane:not([hidden])");
	await page.frameLocator("#wsPane iframe.ws-web").locator("table#runs").waitFor({ timeout: 15000 });
	await page.click('#wsTabs [data-ws-tab="chat"]');
	step = "dead"; await page.click("#messages a:has-text('the review')");
	await page.waitForSelector("#wsPane:not([hidden])");
	await page.getByText(`Nothing is running on the Mac at localhost:${r.deadPort}`).waitFor({ timeout: 15000 });
	assert.deepEqual(raw, [], "no raw localhost navigation or popup");
});

for (const width of [402, 1180, 1920]) test(`a session's localhost link opens with no pin; a day-old one shows a plain "expired" note (${width}px)`, async t => {
	const r = await rig(t), browser = await chromium.launch(); t.after(() => browser.close());
	const ctx = await browser.newContext({ viewport: { width, height: 860 }, hasTouch: width < 1400 });
	const page = await ctx.newPage();
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	await page.goto(`${r.origin}/#key=${r.secret}`);
	await page.click("#messages a:has-text('fresh dev page')");
	await page.waitForSelector("#wsPane:not([hidden])", { timeout: 15000 });
	await page.frameLocator("#wsPane iframe.ws-web").locator("#dev").waitFor({ timeout: 15000 });
	await page.click('#wsTabs [data-ws-tab="chat"]');
	await page.click("#messages a:has-text('old dev page')");
	await page.waitForSelector("#wsPane:not([hidden])");
	await page.getByText(/This link expired: a session posted localhost:20001 more than a day ago/).waitFor({ timeout: 15000 });
	assert.equal(await page.getByText("Not shared").count(), 0);
	if (shots) await page.screenshot({ path: `${shots}-expired-${width}.png` });
});
