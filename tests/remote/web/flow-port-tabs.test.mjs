// @area relay/pins @speed pr
// brook's address for Mac pages, step 2, 2026-12-27: "Posted pages use phiPortAddress(url), and phiPortFrame(frame,{ended}) before src is
// set; ended asks for a fresh address, with the same guard against loops as VS Code. 'Open in Safari' opens a fresh address ... open it
// inside the tap. When the address is '', /pin/ works exactly as today. The address bar and the tab's saved address keep showing
// localhost:<port>/path; a ticket or *-pi host is never shown, saved or logged."
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { phiPage, portMac, portRelay, until } from "../../helpers/port-relay.mjs";

const TAB = "#wsPane .web-doc:not([hidden])", FIELD = `${TAB} .web-bar input`, OUT = `${TAB} .web-out`;
async function setup(t, engine, { width = 1180, height = 820, pages = true } = {}) {
	const asked = [], srv = createServer((q, r) => { asked.push(q.url); r.writeHead(200, { "content-type": "text/html" }); r.end(`<title>Shop</title><h1>${q.url}</h1><a id=next href="/next">next</a>`); });
	await new Promise(r => srv.listen(0, "127.0.0.1", r)); const port = srv.address().port;
	const relay = await portRelay({ pages }), mac = await portMac(t, relay, { posted: [port] }), browser = await engine.launch(), ctx = await browser.newContext({ viewport: { width, height } }), page = await ctx.newPage(), logs = [];
	t.after(async () => { await browser.close(); relay.close(); srv.closeAllConnections(); srv.close(); });
	page.on("console", m => logs.push(m.text()));
	await page.addInitScript(() => { if (window === top) try { localStorage.phiRemoteSession = "s1"; } catch { /* a blank page */ } });
	await phiPage(page, relay, mac);
	await page.waitForFunction(() => current?.id === "s1");
	const url = `http://localhost:${port}/deep?x=1#here`, open = () => page.evaluate(u => { void openWebTab(u, "Garden shop"); }, url);
	const src = () => page.evaluate(s => document.querySelector(s + " iframe.ws-web")?.src ?? "", TAB), inside = page.frameLocator(`${TAB} iframe.ws-web`);
	/** Everything Phi shows, saves or logs. */
	const told = async () => JSON.stringify([await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }, location.href, document.title, document.body.innerText, [...document.querySelectorAll("a[href],[title],input")].map(e => [e.href, e.title, e.value])]), logs]);
	return { port, relay, mac, ctx, page, open, src, inside, told, asked, host: `${relay.host(port)}/`, stop: () => new Promise(r => { srv.closeAllConnections(); srv.close(r); }) };
}

for (const [engine, kind, width, height] of [["chromium", chromium, 402, 874], ["chromium", chromium, 1180, 820], ["chromium", chromium, 1920, 1080], ["webkit", webkit, 1180, 820]]) test(`${engine} ${width}: a posted page's tab is at its own address, and Phi says localhost`, { timeout: 90_000 }, async t => {
	const { port, relay, ctx, page, open, src, inside, told, host } = await setup(t, kind, { width, height });
	await open(); await inside.locator("h1", { hasText: "/deep?x=1" }).waitFor();
	const first = await src(), ticket = new URLSearchParams(new URL(first).hash.slice(1)).get("phi");
	assert.ok(first.startsWith(host)); assert.match(await page.getAttribute(`${TAB} iframe.ws-web`, "sandbox"), /^(?!.*top-navigation).*allow-modals/);
	assert.equal(await page.inputValue(FIELD), `localhost:${port}/deep?x=1#here`);
	assert.deepEqual([await page.isVisible(`${TAB} [data-web=back]`), await page.isVisible(`${TAB} [data-web=forward]`)], [false, false], "no button that does nothing");
	// He goes on inside it: Phi cannot see where, so the address turns grey. Reload opens the tab's own address again.
	await inside.locator("#next").click(); await inside.locator("h1", { hasText: "/next" }).waitFor(); await page.locator(`${FIELD}.web-old`).waitFor();
	await page.locator(`${TAB} [data-web=reload]`).click(); await inside.locator("h1", { hasText: "/deep?x=1" }).waitFor(); await page.waitForFunction(s => !document.querySelector(s).classList.contains("web-old"), FIELD);
	// Outside Phi: a real tap, a new tab, no way back into Phi from it.
	const [tab] = await Promise.all([ctx.waitForEvent("page"), page.click(OUT)]); await tab.locator("h1", { hasText: "/deep?x=1" }).waitFor();
	assert.deepEqual([tab.url(), await tab.evaluate(() => window.opener)], [`${host}deep?x=1#here`, null]); await tab.close();
	const all = await told(); assert.ok(ticket.length > 30 && !all.includes(ticket) && !all.includes("-pi."), "neither shown, saved nor logged");
	assert.ok(!relay.seen.some(x => x.url.startsWith("/pin/")), "nothing went by /pin/");
	await page.reload(); await inside.locator("h1", { hasText: "/deep?x=1" }).waitFor({ timeout: 30_000 }); assert.equal(await page.inputValue(FIELD), `localhost:${port}/deep?x=1#here`);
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

test("a relay without host names: the tab is under /pin/ as before", { timeout: 60_000 }, async t => {
	const { port, relay, page, open, src, inside } = await setup(t, chromium, { pages: false });
	await open(); await inside.locator("h1", { hasText: "/deep?x=1" }).waitFor(); assert.equal(await src(), `${relay.phi}/pin/${port}/deep?x=1#here`);
	await inside.locator("#next").click(); await page.waitForFunction(([s, v]) => document.querySelector(s).value === v, [FIELD, `localhost:${port}/next`]);
	assert.equal(await page.isVisible(`${TAB} [data-web=back]`), true); assert.equal(await page.getAttribute(OUT, "href"), `${relay.phi}/pin/${port}/next`);
	assert.ok(!relay.seen.some(x => x.host.includes("-pi.")));
});
