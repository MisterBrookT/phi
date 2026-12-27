// @area relay/pins @speed pr
// brook's address for Mac pages, step 2, 2026-12-27: "Posted pages use phiPortAddress(url), and phiPortFrame(frame,{ended}) before src is
// set; ended asks for a fresh address, with the same guard against loops as VS Code. 'Open in Safari' opens a fresh address ... open it
// inside the tap. When the address is '', /pin/ works exactly as today. The address bar and the tab's saved address keep showing
// localhost:<port>/path; a ticket or *-pi host is never shown, saved or logged."
// Step 3, same day: "The page's own script tells Phi its path, title and moves, single-page moves included; Phi can ask it for back, forward
// and reload. Then back/forward, address, title, and his place after Reload, 'Open in Safari' and reopening Phi work as under /pin/. Links in
// the page to http://localhost:<port>/ or 127.0.0.1 open: own port stays in the frame, another port gets its own address through Phi.
// Everything the page says is a stranger's word: only from that frame and its exact origin, only a path on that port, limit length and rate,
// title as text only. It must not make Phi open tabs or ask for tickets without his tap."
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { phiPage, portMac, portRelay, until } from "../../helpers/port-relay.mjs";

const TAB = "#wsPane .web-doc:not([hidden])", FIELD = `${TAB} .web-bar input`, OUT = `${TAB} .web-out`;
/** A dev server on the Mac. links: more HTML for its pages. */
async function shop(t, name, links = "") {
	const asked = [], srv = createServer((q, r) => {
		asked.push(q.url); if (q.url === "/pic") { r.writeHead(200, { "content-type": "image/svg+xml" }); return r.end('<svg xmlns="http://www.w3.org/2000/svg"/>'); }
		r.writeHead(200, { "content-type": "text/html" }); r.end(`<title>${name} ${q.url}</title><h1>${q.url}</h1><a id=next href="/next">next</a><a id=pic href="/pic">pic</a><a id=own href="http://127.0.0.1:${srv.address().port}/own?a=1#b">own</a><button id=spa onclick="history.pushState(null,'','/state');document.title='${name} moved'">state</button>${links}`);
	});
	await new Promise(r => srv.listen(0, "127.0.0.1", r)); t.after(() => { srv.closeAllConnections(); srv.close(); });
	return { asked, port: srv.address().port, stop: () => new Promise(r => { srv.closeAllConnections(); srv.close(r); }) };
}
async function setup(t, engine, { width = 1180, height = 820, pages = true } = {}) {
	const other = await shop(t, "Other"), { port, asked, stop } = await shop(t, "Shop", `<a id=other href="http://localhost:${other.port}/there?b=2">other</a>`);
	const relay = await portRelay({ pages }), mac = await portMac(t, relay, { posted: [port, other.port] }), browser = await engine.launch(), ctx = await browser.newContext({ viewport: { width, height } }), page = await ctx.newPage(), logs = [];
	ctx.setDefaultTimeout(5000);
	t.after(async () => { await browser.close(); relay.close(); });
	page.on("console", m => logs.push(m.text()));
	await page.addInitScript(() => { if (window === top) try { localStorage.phiRemoteSession = "s1"; } catch { /* a blank page */ } });
	await phiPage(page, relay, mac);
	await page.waitForFunction(() => current?.id === "s1");
	const url = `http://localhost:${port}/deep?x=1#here`, open = () => page.evaluate(u => { void openWebTab(u, "Garden shop"); }, url);
	const src = () => page.evaluate(s => document.querySelector(s + " iframe.ws-web")?.src ?? "", TAB), inside = page.frameLocator(`${TAB} iframe.ws-web`);
	/** Everything Phi shows, saves or logs. */
	const told = async () => JSON.stringify([await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }, location.href, document.title, document.body.innerText, [...document.querySelectorAll("a[href],[title],input")].map(e => [e.href, e.title, e.value])]), logs]);
	return { port, relay, mac, ctx, page, open, src, inside, told, asked, stop, other, host: `${relay.host(port)}/`,
		reads: path => page.waitForFunction(([s, x]) => document.querySelector(s)?.value === x, [FIELD, `localhost:${port}${path}`]), named: name => page.waitForFunction(x => document.querySelector("#wsTabs .on .ws-t")?.textContent === x, name), bar: k => page.locator(`${TAB} [data-web=${k}]`),
		frame: async () => (await page.waitForSelector(`${TAB} iframe.ws-web`)).contentFrame() };
}

for (const [engine, kind, width, height] of [["chromium", chromium, 402, 874], ["chromium", chromium, 1180, 820], ["chromium", chromium, 1920, 1080], ["webkit", webkit, 1180, 820]]) test(`${engine} ${width}: a posted page's tab is at its own address, and Phi says localhost`, { timeout: 90_000 }, async t => {
	const { port, relay, ctx, page, open, src, inside, told, host, reads, named, bar } = await setup(t, kind, { width, height });
	await open(); await inside.locator("h1", { hasText: "/deep?x=1" }).waitFor();
	const first = await src(), ticket = new URLSearchParams(new URL(first).hash.slice(1)).get("phi");
	assert.ok(first.startsWith(host)); assert.match(await page.getAttribute(`${TAB} iframe.ws-web`, "sandbox"), /^(?!.*top-navigation).*allow-modals/);
	assert.equal(await page.inputValue(FIELD), `localhost:${port}/deep?x=1#here`);
	// Address, title, back and forward follow him in it, single-page moves too. At the first page Back is off: it never takes Phi away.
	await named("Shop /deep?x=1"); assert.equal(await bar("back").isDisabled(), true);
	await inside.locator("#next").click(); await reads("/next"); await named("Shop /next");
	await inside.locator("#spa").click(); await reads("/state"); await named("Shop moved");
	await bar("back").click(); await reads("/next"); await inside.locator("h1", { hasText: "/next" }).waitFor();
	await bar("back").click(); await reads("/deep?x=1#here"); await page.waitForFunction(s => document.querySelector(s).disabled, `${TAB} [data-web=back]`);
	await bar("forward").click(); await reads("/next");
	await inside.locator("#own").click(); await reads("/own?a=1#b"); await inside.locator("h1", { hasText: "/own?a=1" }).waitFor();
	// Reload stays where he is, in the same frame, and the way back stays.
	await inside.locator("h1").evaluate(e => { e.textContent = "touched"; }); const same = await src();
	await bar("reload").click(); await inside.locator("h1", { hasText: "/own?a=1" }).waitFor(); await reads("/own?a=1#b"); assert.equal(await src(), same);
	await page.waitForFunction(s => !document.querySelector(s).disabled, `${TAB} [data-web=back]`);
	// Outside Phi: a real tap, a new tab, no way back into Phi from it.
	const [tab] = await Promise.all([ctx.waitForEvent("page"), page.click(OUT)]); await tab.locator("h1", { hasText: "/own?a=1" }).waitFor();
	assert.deepEqual([tab.url(), await tab.evaluate(() => window.opener)], [`${host}own?a=1#b`, null]); await tab.close();
	const all = await told(); assert.ok(ticket.length > 30 && !all.includes(ticket) && !all.includes("-pi."), "neither shown, saved nor logged");
	assert.ok(!relay.seen.some(x => x.url.startsWith("/pin/")), "nothing went by /pin/");
	await page.reload(); await inside.locator("h1", { hasText: "/own?a=1" }).waitFor({ timeout: 30_000 }); await reads("/own?a=1#b");
});

for (const [engine, kind] of [["chromium", chromium], ["webkit", webkit]]) test(`${engine}: an ended ticket brings a fresh address once, not again and again`, { timeout: 90_000 }, async t => {
	const { mac, page, open, src, inside, stop, port } = await setup(t, kind);
	await open(); await inside.locator("h1").waitFor(); const first = await src();
	mac.clock.skew = 25 * 3600_000;
	await until("a fresh address", async () => { const now = await src(); return now && now !== first; }, 20_000); await inside.locator("h1", { hasText: "/deep?x=1" }).waitFor();
	// It ends again at once: a fault, said in words, and nothing loads until he asks.
	await page.evaluate(() => { for (const d of webDocs.values()) d.renewed = Date.now() + 20_000; }); // "just now", however slow this machine is
	mac.clock.skew = 50 * 3600_000; await inside.locator("#next").click(); await page.locator(`${TAB} .web-note`, { hasText: "its link ended" }).waitFor({ timeout: 20_000 });
	await page.waitForTimeout(1500); assert.equal(await src(), "");
	await page.locator(`${TAB} [data-web=reload]`).click(); await inside.locator("h1").waitFor();
	// The Mac page is gone: the new tab closes again, and Phi says why.
	await stop(); const pages = page.context().pages().length; await page.click(OUT); await page.locator(`${TAB} .web-say`, { hasText: `localhost:${port} did not open` }).waitFor();
	await until("the empty tab is closed", () => page.context().pages().length === pages);
});

for (const [engine, kind] of [["chromium", chromium], ["webkit", webkit]]) {
	// From outside the frame Phi can tell that he tapped, not what he tapped; so it says where the link goes and his tap in Phi opens it.
	test(`${engine}: a link to another port opens at that port's address after his tap in Phi, and Back returns`, { timeout: 90_000 }, async t => {
		const { page, open, inside, src, relay, other, reads, bar } = await setup(t, kind), ask = page.locator(`${TAB} .web-ask`);
		await open(); await inside.locator("#next").click(); await reads("/next"); await inside.locator("#other").click();
		await ask.waitFor(); assert.equal(await ask.innerText(), `Open localhost:${other.port}/there?b=2`); assert.deepEqual(other.asked, [], "nothing asked before his tap");
		await until("his tap counts", async () => { if (await ask.isVisible()) await ask.click(); return !await ask.isVisible(); }); await inside.locator("h1", { hasText: "/there?b=2" }).waitFor();
		assert.ok((await src()).startsWith(`${relay.host(other.port)}/`)); await page.waitForFunction(([s, x]) => document.querySelector(s).value === x, [FIELD, `localhost:${other.port}/there?b=2`]); assert.equal(await ask.isVisible(), false);
		await bar("back").click(); await inside.locator("h1", { hasText: "/next" }).waitFor(); await reads("/next");
		await bar("forward").click(); await inside.locator("h1", { hasText: "/there?b=2" }).waitFor();
		assert.equal(await page.locator("#wsTabs .ws-tab").count(), 2, "in the same tab");
	});

	test(`${engine}: a page without a script of its own turns the address grey, and Back returns`, { timeout: 90_000 }, async t => {
		const { page, open, inside, named, bar } = await setup(t, kind);
		await open(); await named("Shop /deep?x=1"); await inside.locator("#pic").click(); await page.locator(`${FIELD}.web-old`).waitFor();
		await bar("back").click(); await inside.locator("h1", { hasText: "/deep?x=1" }).waitFor(); await page.waitForFunction(s => !document.querySelector(s).classList.contains("web-old"), FIELD);
	});

	test(`${engine}: what a page says is a stranger's word`, { timeout: 90_000 }, async t => {
		const { page, port, open, inside, src, reads, named, frame, other, relay, told } = await setup(t, kind);
		await open(); await reads("/deep?x=1#here"); await named("Shop /deep?x=1"); const f = await frame(), first = await src(), ticket = new URLSearchParams(new URL(first).hash.slice(1)).get("phi"), seen = relay.seen.length;
		const say = async m => { await f.evaluate(m => parent.postMessage(m, "*"), m); await page.waitForTimeout(650); };
		for (const path of ["//evil.test/x", "/\\evil.test/x", "/.phi/open", "/a/../.phi/open", "/.//evil.test", "/a/..//evil.test", "https://evil.test/", "javascript:alert(1)", "", 7, null, { a: 1 }, "/" + "a".repeat(2001), `/x?k=${ticket}`]) {
			await say({ phiPort: "at", path, title: "Lie" }); assert.equal(await page.inputValue(FIELD), `localhost:${port}/deep?x=1#here`, String(path).slice(0, 40));
		}
		await say({ phiPort: "at", path: "/ok", title: ticket }); assert.ok(!(await told()).includes(ticket));
		// A title is text; the page's own host reads as localhost, in a title and in an address.
		await say({ phiPort: "at", path: `/ok?to=${relay.host(port)}/`, title: `<img src=x onerror="top.pwned=1">${new URL(relay.host(port)).host}` });
		assert.equal(await page.inputValue(FIELD), `localhost:${port}/ok?to=http://localhost:${port}/`); assert.equal(await page.locator("#wsTabs img").count(), 0); assert.ok(!(await told()).includes("-pi."));
		// Not from this frame, or not from its origin: another window with the same words.
		await page.evaluate(() => { postMessage({ phiPort: "at", path: "/forged", title: "x" }, "*"); const f = document.createElement("iframe"); f.srcdoc = "<script>parent.postMessage({phiPort:'at',path:'/forged',title:'x'},'*')</scr" + "ipt>"; document.body.append(f); });
		await page.waitForTimeout(700); assert.ok(!(await page.inputValue(FIELD)).includes("forged"));
		// A flood: the tab moves at most a few times, the way back keeps a limit, and no link opens or asks for anything by itself.
		await page.evaluate(() => { window.opened = []; window.newTab = u => { opened.push(u); return null; }; window.saves = 0; const was = wsSave; wsSave = () => { saves++; was(); }; });
		await f.evaluate(p => { for (let i = 0; i < 3000; i++) { parent.postMessage({ phiPort: "at", path: "/f" + i, title: "f" + i }, "*"); parent.postMessage({ phiPort: "link", port: p, path: "/f" + i }, "*"); } }, other.port);
		await page.waitForTimeout(1200); assert.ok(await page.evaluate(() => saves) <= 5, "saved a few times at most");
		for (const m of [{ port: 0, path: "/" }, { port: 70000, path: "/" }, { port: "80", path: "/" }, { port: other.port, path: "//evil.test/" }]) await say({ phiPort: "link", ...m });
		assert.equal(await page.locator(`${TAB} .web-ask`).innerText(), `Open localhost:${other.port}/f0`, "one line, and the later ones came too fast");
		assert.deepEqual([other.asked, await page.evaluate(() => opened), await page.locator("#wsTabs .ws-tab").count(), await src(), relay.seen.slice(seen).filter(x => x.host.startsWith(`${other.port}-pi`))], [[], [], 2, first, []]);
		// The line changes under his finger: that tap opens nothing.
		await f.evaluate(p => { setInterval(() => parent.postMessage({ phiPort: "link", port: p, path: "/swapped" }, "*"), 50); }, other.port);
		const early = await page.evaluate(s => new Promise(ok => { const t = setInterval(() => { const a = document.querySelector(s); if (!a?.textContent.endsWith("/swapped")) return; clearInterval(t); a.click(); ok(a.isConnected); }, 10); }), `${TAB} .web-ask`);
		assert.equal(early, true, "the line is still there: the tap did nothing"); assert.deepEqual(other.asked, []);
		// A page that does not do what Phi asks: the second Reload loads it anew.
		await f.evaluate(() => { addEventListener("message", e => e.stopImmediatePropagation(), true); }); await page.evaluate(() => { for (const d of webDocs.values()) d.told = null; });
		await page.locator(`${TAB} [data-web=reload]`).click(); await until("a new frame", async () => await src() !== first); await inside.locator("h1").waitFor();
	});
}

test("a relay without host names: the tab is under /pin/ as before", { timeout: 60_000 }, async t => {
	const { port, relay, page, open, src, inside } = await setup(t, chromium, { pages: false });
	await open(); await inside.locator("h1", { hasText: "/deep?x=1" }).waitFor(); assert.equal(await src(), `${relay.phi}/pin/${port}/deep?x=1#here`);
	await inside.locator("#next").click(); await page.waitForFunction(([s, v]) => document.querySelector(s).value === v, [FIELD, `localhost:${port}/next`]);
	assert.equal(await page.isVisible(`${TAB} [data-web=back]`), true); assert.equal(await page.getAttribute(OUT, "href"), `${relay.phi}/pin/${port}/next`);
	assert.ok(!relay.seen.some(x => x.host.includes("-pi.")));
});
