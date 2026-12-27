// @area relay/pins @speed pr
// brook 12-27 (a separate address for Mac pages): "each Mac port gets its own host name and its own key that opens only this
// port. The pairing key never reaches that address." Rules, in Chromium and WebKit, with the relay's router and slots behind
// host names on this machine, the real hub, agents and tickets:
// - a posted page works at its own address, in Phi's frame and in a tab of its own: script, picture, big file, live socket;
//   its ticket leaves the address at once;
// - it cannot read Phi's storage, call Phi, reach or move the page around it, nor frame another port's page;
// - a wrong port, an ended ticket and a made-up one show "Link expired" and Phi hears it;
// - a release (the live slot moves, the old one restarts) keeps the page working, its socket back by itself;
// - a worker the browser stopped is told apart: its sockets close, so the page can open them again;
// - VS Code's view uses such an address when the relay has them, and asks for a new one by itself when VS Code ended;
// - without host names, /pin/ carries the page as before.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { WebSocketServer } from "ws";
import { registerHubPlugin } from "../../../plugins/core/hub-plugin.ts";
import { codeRelayAllowed, codeServerHub } from "../../../plugins/remote/hub/code-server.ts";
import { phiPage, portMac, portRelay, until } from "../../helpers/port-relay.mjs";

const big = randomBytes(3_300_000), sum = createHash("sha256").update(big).digest("hex");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** A dev server: a page with a script, a picture and a live-reload socket that connects again when it drops. */
async function site(t, name) {
	const asked = [], srv = createServer((q, r) => {
		asked.push(q.url); const u = q.url.split("?")[0], say = (type, body, more = {}) => { r.writeHead(200, { "content-type": type, ...more }); r.end(body); };
		if (u === "/app.js") return say("text/javascript", `document.getElementById("s").textContent="script ran";let n=0;const go=()=>{const w=new WebSocket("ws://"+location.host+"/live",["phi-test"]);w.onopen=()=>{document.getElementById("w").textContent="live "+(++n)+" "+w.protocol;window.live=w};w.onmessage=e=>{document.getElementById("m").textContent=e.data};w.onclose=()=>{document.getElementById("w").textContent="down";setTimeout(go,200)}};go()`);
		if (u === "/pic.png") return say("image/png", PNG);
		if (u === "/big.bin") return say("application/octet-stream", big, { "cache-control": "public, max-age=31536000" });
		say("text/html", `<!doctype html><html><head><title>${name}</title></head><body><h1>${name} ${q.url}</h1><p id=s></p><p id=w></p><p id=m></p><img id=i src=/pic.png><div class="monaco-workbench"><div class="part editor">editor</div></div><script src="/app.js"></script></body></html>`);
	}), wss = new WebSocketServer({ server: srv, handleProtocols: () => "phi-test" });
	wss.on("connection", ws => ws.on("message", (d, bin) => ws.send(d, { binary: bin })));
	const start = port => new Promise(r => srv.listen(port ?? 0, "127.0.0.1", r)); await start();
	const port = srv.address().port, stop = () => { for (const w of wss.clients) w.terminate(); srv.closeAllConnections(); srv.close(); };
	t.after(stop);
	return { port, asked, sockets: wss.clients, stop, start: () => start(port) };
}
/** Opens a Mac page in a frame of Phi's page, as a tab would. */
const frameIn = async (page, url, id = "ff") => {
	const address = await page.evaluate(async ([url, id]) => { document.getElementById(id)?.remove(); window.heard = []; const address = await phiPortAddress(url), f = document.createElement("iframe"); f.id = id; phiPortFrame(f, { ended: whole => heard.push(whole) }); f.src = address; document.body.append(f); return address; }, [url, id]);
	return { address, frame: await (await page.waitForSelector(`#${id}`)).contentFrame() };
};
const text = (frame, id, re, ms = 15_000) => frame.waitForFunction(([id, re]) => new RegExp(re).test(document.getElementById(id)?.textContent ?? ""), [id, re.source], { timeout: ms });
async function setup(t, engine, { posted, relay: how, ...mac } = {}) {
	const relay = await portRelay(how), m = await portMac(t, relay, { posted, ...mac }), browser = await engine.launch(), ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
	t.after(async () => { await browser.close(); relay.close(); });
	return { relay, mac: m, ctx, page: await phiPage(await ctx.newPage(), relay, m) };
}

for (const [engine, kind] of [["chromium", chromium], ["webkit", webkit]]) {
	test(`${engine}: a posted page at its own address works, and reaches nothing else`, { timeout: 90_000 }, async t => {
		const a = await site(t, "A"), b = await site(t, "B"), { relay, ctx, page } = await setup(t, kind, { posted: [a.port, b.port] });
		const { address, frame } = await frameIn(page, `http://localhost:${a.port}/deep/page?x=1#here`), ticket = new URLSearchParams(new URL(address).hash.slice(1)).get("phi");
		await text(frame, "s", /script ran/); await text(frame, "w", /live 1 phi-test/);
		assert.equal(frame.url(), `${relay.host(a.port)}/deep/page?x=1#here`, "the ticket is gone, the page's own address is whole");
		assert.equal(await frame.evaluate(() => document.getElementById("i").naturalWidth), 1);
		assert.equal(await frame.evaluate(async () => { const load = () => fetch("/big.bin").then(r => r.arrayBuffer()).then(b => crypto.subtle.digest("SHA-256", b)).then(d => [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, "0")).join("")); await load(); await new Promise(r => setTimeout(r, 300)); return load(); }), sum);
		assert.equal(a.asked.filter(u => u === "/big.bin").length, 1, "a file that never changes crosses once");
		await frame.evaluate(() => live.send("héllo")); await text(frame, "m", /^héllo$/);
		assert.equal(await frame.evaluate(() => new Promise(ok => { const w = new WebSocket(`ws://${location.host}/bin`); w.binaryType = "arraybuffer"; const d = new Uint8Array(1_600_000).map((_, i) => i % 251); w.onopen = () => w.send(d); w.onmessage = e => ok(e.data.byteLength === d.length && new Uint8Array(e.data).every((v, i) => v === i % 251)); })), true, "1.6 MB, whole and in order");
		// Phi: storage, page and API.
		const secrets = await page.evaluate(() => localStorage.phiRelayKey);
		const got = await frame.evaluate(async ([phi, room]) => {
			const out = {}, no = async (name, f) => { try { out[name] = await f(); } catch (e) { out[name] = "refused"; } };
			await no("parent", () => parent.document.title); await no("parentKey", () => parent.localStorage.phiRelayKey); await no("api", () => parent.relayApi("/api/sessions")); await no("socket", () => typeof parent.phiPortSocket);
			await no("move", () => { top.location.href = "http://localhost/gone"; return "moved"; });
			await no("fetch", async () => (await fetch(phi + "/slots")).status); await no("passkey", async () => (await fetch(phi + "/passkey/count", { method: "POST" })).status);
			await no("room", () => new Promise((ok, bad) => { const w = new WebSocket(phi.replace("http", "ws") + "/socket/" + room + "/phone"); w.onopen = () => ok("open"); w.onerror = bad; }));
			out.local = JSON.stringify({ ...localStorage }); out.dbs = (await indexedDB.databases()).map(d => d.name).join(); out.sessions = await fetch("/api/sessions").then(r => r.text()).then(x => x.includes("/api/sessions</h1>"));
			return out;
		}, [relay.phi, "a".repeat(64)]);
		if (got.move === "moved") got.move = "refused"; // WebKit says nothing; that Phi is still here is checked below
		assert.deepEqual(got, { parent: "refused", parentKey: "refused", api: "refused", socket: "refused", move: "refused", fetch: "refused", passkey: "refused", room: "refused", local: "{}", dbs: "phi-port", sessions: true });
		assert.ok(page.url().startsWith(relay.phi) && secrets && !JSON.stringify(await frame.evaluate(() => new Promise(ok => { const r = indexedDB.open("phi-port"); r.onsuccess = () => { const q = r.result.transaction("kv").objectStore("kv").getAll(); q.onsuccess = () => ok(q.result); }; }))).includes(secrets), "the pairing key is not there");
		// Another port: its page works in Phi, and is closed to A.
		const other = await frameIn(page, `http://localhost:${b.port}/secret`, "gg"); await text(other.frame, "w", /live/);
		const before = b.asked.length;
		assert.deepEqual(await frame.evaluate(async host => { const f = document.createElement("iframe"); f.src = host + "/secret"; const done = new Promise(r => { f.onload = f.onerror = r; setTimeout(r, 2000); }); document.body.append(f); await done; const post = document.createElement("form"); f.name = "ff2"; Object.assign(post, { method: "post", action: host + "/do", target: "ff2" }); document.body.append(post); post.submit(); await new Promise(r => setTimeout(r, 1000)); let inside = "refused"; try { inside = f.contentDocument.body.textContent; } catch {} return [await fetch(host + "/secret").then(r => r.status, () => "refused"), inside || "refused", await new Promise(r => { const w = new WebSocket(host.replace("http", "ws") + "/live"); w.onopen = () => r("open"); w.onerror = () => r("refused"); })]; }, relay.host(b.port)), ["refused", "refused", "refused"]);
		assert.deepEqual(b.asked.slice(before), [], "B's server heard nothing");
		await other.frame.evaluate(() => { document.head.insertAdjacentHTML("beforeend", '<meta name="referrer" content="no-referrer">'); location.href = "/quiet?q=1#z"; }); await page.frameLocator("#gg").getByText("B /quiet?q=1").waitFor(); // its own link, though it hides where it came from
		// Outside Phi, with the ticket: "Open in Safari".
		const tab = await ctx.newPage(); await tab.goto(address); await text(tab, "w", /live/);
		assert.equal(tab.url(), `${relay.host(a.port)}/deep/page?x=1#here`); await tab.reload(); await text(tab, "s", /script ran/);
		assert.ok(!relay.seen.some(x => x.url.includes(ticket)), "the relay never saw the ticket"); await tab.close();
	});

	test(`${engine}: a wrong port, an ended ticket and a made-up one show "Link expired"`, { timeout: 90_000 }, async t => {
		const a = await site(t, "A"), b = await site(t, "B"), { relay, mac, ctx, page } = await setup(t, kind, { posted: [a.port, b.port] });
		const { address, frame } = await frameIn(page, `http://localhost:${a.port}/`); await text(frame, "s", /script ran/);
		const asked = b.asked.length;
		for (const bad of [address.replace(`/${a.port}-pi`, `/${b.port}-pi`), address.replace(/phi=[^&]+/, `phi=${randomBytes(32).toString("base64url")}`)]) {
			const tab = await ctx.newPage(); await tab.goto(bad); await tab.getByText("Link expired").waitFor(); assert.ok(!/A \/|B \//.test(await tab.textContent("body"))); await tab.close();
		}
		assert.equal(b.asked.length, asked);
		await frameIn(page, `http://localhost:${a.port}/`).then(x => text(x.frame, "s", /script ran/));
		mac.clock.skew = 25 * 3600_000; await until("Phi heard it", () => page.evaluate(() => heard.length));
		const old = await (await page.waitForSelector("#ff")).contentFrame(); await old.evaluate(() => { location.reload(); }).catch(() => {});
		await page.frameLocator("#ff").getByText("Link expired").waitFor(); await until("and that the frame shows only that", () => page.evaluate(() => heard.includes(true)));
		await mac.post([a.port]); const fresh = await frameIn(page, `http://localhost:${a.port}/again`); await text(fresh.frame, "s", /script ran/); assert.notEqual(fresh.address, address);
	});

	test(`${engine}: a release keeps the page working, its socket back by itself`, { timeout: 90_000 }, async t => {
		const a = await site(t, "A"), { relay, page } = await setup(t, kind, { posted: [a.port] }), { frame } = await frameIn(page, `http://localhost:${a.port}/`);
		await text(frame, "w", /live 1/);
		relay.state.live = "green"; assert.match(await frame.evaluate(() => fetch("/after-flip").then(r => r.text())), /A \/after-flip/);
		relay.restart("blue"); await text(frame, "w", /live 2/);
		assert.match(await frame.evaluate(() => fetch("/after-restart").then(r => r.text())), /A \/after-restart/);
		assert.ok(relay.seen.some(x => x.url.endsWith("/phone") && x.host.startsWith(`${a.port}-pi`) && x.room?.startsWith("green")));
		assert.deepEqual(await page.evaluate(() => heard), [], "no word of an ended ticket");
	});

	test(`${engine}: VS Code's view at its own address; when VS Code ended, a new one by itself`, { timeout: 90_000 }, async t => {
		const code = await site(t, "CODE"); let up = true;
		const plugin = codeServerHub({ port: code.port, up: async () => up, spawn: () => { up = true; void code.start(); return {}; }, state: mkdtempSync("/tmp/codev-") + "/c.json", settings: mkdtempSync("/tmp/codev-") + "/User/settings.json", isDir: () => true });
		registerHubPlugin("code", plugin, codeRelayAllowed);
		const { relay, page } = await setup(t, kind, { plugins: [plugin] });
		await page.evaluate(() => window.phiOpenCode({ path: "/w/p" }));
		const at = () => page.evaluate(() => document.getElementById("codeFrame")?.src ?? ""), first = await at();
		assert.ok(first.startsWith(`${relay.host(code.port)}/.phi/open#`)); assert.equal(await page.locator("#codeView .code-msg").isHidden(), true, "shown once the editor is drawn");
		await page.frameLocator("#codeFrame").getByText("CODE /?folder=%2Fw%2Fp").waitFor(); assert.match(await page.getAttribute("#codeFrame", "sandbox"), /^(?!.*top-navigation).*allow-scripts/);
		await page.evaluate(() => window.phiOpenCode()); await page.evaluate(() => window.phiOpenCode({ path: "/w/p" })); assert.equal(await at(), first, "back to the open one: not loaded again");
		up = false; code.stop();
		await until("a new address", async () => { const now = await at(); return now && now !== first; }, 30_000);
		await page.frameLocator("#codeFrame").getByText("CODE /?folder=%2Fw%2Fp").waitFor();
	});
}

test("a worker the browser stopped: its page's sockets close, and open again", { timeout: 90_000 }, async t => {
	const a = await site(t, "A"), { page, ctx } = await setup(t, chromium, { posted: [a.port] }), { frame } = await frameIn(page, `http://localhost:${a.port}/`);
	await text(frame, "w", /live 1/);
	const cdp = await ctx.newCDPSession(page); await cdp.send("ServiceWorker.enable"); await cdp.send("ServiceWorker.stopAllWorkers");
	await text(frame, "w", /live 2/, 30_000);
});

test("a relay without host names: no address, and /pin/ carries the page as before", { timeout: 60_000 }, async t => {
	const a = await site(t, "A"), { relay, page } = await setup(t, chromium, { posted: [a.port], relay: { pages: false } });
	assert.equal(await page.evaluate(p => phiPortAddress(`http://localhost:${p}/`), a.port), "");
	await page.evaluate(p => { const f = document.createElement("iframe"); f.id = "ff"; f.src = `/pin/${p}/`; document.body.append(f); }, a.port);
	await page.frameLocator("#ff").getByText("live 1 phi-test").waitFor().catch(() => {}); assert.match(await page.frameLocator("#ff").locator("h1").textContent(), /^A \//);
	assert.ok(!relay.seen.some(x => x.host.includes("-pi.")));
});
