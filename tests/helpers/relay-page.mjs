// The page as an iPad has it: from a relay, paired, with the hub behind the encrypted link, and pages on the Mac's own ports.
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { startRemoteHub } from "../../plugins/remote/hub/remote-hub.ts";
import { renderRemoteMarkdown } from "../../plugins/remote/session/remote-markdown.ts";
import { startRemoteRelayAgent } from "../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { remoteAppHtml } from "../../plugins/remote/web/build.ts";
import { remoteRelayWebScript } from "../../plugins/remote/web/remote-relay-web.ts";
import { remoteServiceWorker } from "../../plugins/remote/web/remote-sw.ts";

const TOKEN = "l".repeat(32);
/** A made-up page on the Mac; body(path) is its HTML. Port 0: any free one. */
export async function macPage(t, body) {
	const srv = createServer((q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(body(q.url)); });
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	const stop = () => new Promise(r => { srv.closeAllConnections(); srv.close(r); });
	t.after(stop);
	return { port: srv.address().port, stop };
}
/** One session "s1" with these messages. relay: the page's address with its key; mac: the same page on the Mac itself. */
export async function relayPage(t, texts) {
	const html = remoteAppHtml.replace("<script>", `<script>\n${remoteRelayWebScript}\n`);
	const srv = createServer((q, r) => {
		if (q.url === "/sw.js") { r.writeHead(200, { "content-type": "text/javascript", "service-worker-allowed": "/" }); return r.end(remoteServiceWorker); }
		if (q.url.startsWith("/pin/")) { r.writeHead(503, { "content-type": "text/html" }); return r.end("no worker"); }
		r.writeHead(200, { "content-type": "text/html" }); r.end(html);
	});
	const rooms = new Map(), wss = new WebSocketServer({ noServer: true });
	srv.on("upgrade", (q, sock, head) => {
		const m = q.url.match(/^\/socket\/([a-f0-9]{64})\/(agent|phone)$/); if (!m) return sock.destroy();
		wss.handleUpgrade(q, sock, head, ws => {
			const r = rooms.get(m[1]) ?? { agent: new Set(), phone: new Set() }; rooms.set(m[1], r); r[m[2]].add(ws);
			ws.on("message", d => { if (String(d) === "ping") return ws.send("pong"); for (const p of r[m[2] === "phone" ? "agent" : "phone"]) p.send(String(d)); });
			ws.on("close", () => r[m[2]].delete(ws));
		});
	});
	await new Promise(r => srv.listen(0, "127.0.0.1", r));
	const origin = `http://127.0.0.1:${srv.address().port}`, secret = randomBytes(32).toString("base64url"), hub = await startRemoteHub({ token: TOKEN, port: 0 }), local = `http://127.0.0.1:${hub.port}`;
	const messages = texts.map((text, i) => ({ id: "m" + i, role: "assistant", text, html: renderRemoteMarkdown(text), timestamp: Date.now() - 60_000 }));
	await fetch(`${local}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ name: "garden", named: true, cwd: "/tmp", footer: { model: "m" }, messages }) });
	const agent = startRemoteRelayAgent({ origin: origin + "/", secret, localBase: local, localToken: TOKEN });
	await agent.ready;
	t.after(async () => { agent.stop(); await hub.close(); wss.close(); srv.closeAllConnections(); srv.close(); });
	return { origin, relay: `${origin}/#key=${secret}`, mac: `${local}/#token=${TOKEN}` };
}
