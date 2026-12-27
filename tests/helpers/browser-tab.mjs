// The rules of the browser tab, for each size and engine (tests/remote/web/flow-browser-tab*.test.mjs).
import assert from "node:assert/strict";
import test from "node:test";
import { macPage, relayPage } from "./relay-page.mjs";

const TAB = "#wsPane .web-doc:not([hidden])", FIELD = `${TAB} .web-bar input`;
const shop = path => `<title>Shop ${path}</title><h1>${path}</h1><a id=next href="${path}x">next</a><a id=root href="/other">other</a><button id=spa onclick="history.pushState(null,'','${path}state')">state</button>`;
const site = name => ({ contentType: "text/html", body: `<title>${name}</title><h1>${name}</h1><a id=in href="/inside">inside</a>` });

export function browserTabRules(newPage, { width, height, finger }) {
	async function open(t, { mac = false } = {}) {
		const page1 = await macPage(t, shop), page2 = await macPage(t, shop), links = `[Garden shop](http://localhost:${page1.port}/) and [Second](http://localhost:${page2.port}/two), [Site A](https://a.test/) [Site B](https://b.test/) [Locked](https://locked.test/)`;
		const at = await relayPage(t, [...Array.from({ length: 40 }, (_, i) => `Line ${i}`), links]);
		const page = await newPage(t, { viewport: { width, height }, hasTouch: finger, isMobile: finger, reducedMotion: "reduce" }), errors = [];
		page.on("pageerror", e => errors.push(e.message)); t.after(() => assert.deepEqual(errors, []));
		for (const name of ["a", "b"]) await page.context().route(`https://${name}.test/**`, r => r.fulfill(site(name)));
		// window.away: addresses handed to the browser. __blocked: the browser refuses a new tab.
		await page.addInitScript(() => { if (window !== top) return; localStorage.phiRemoteSession = "s1"; window.away = []; window.open = u => { window.away.push(String(u)); return window.__blocked ? null : {}; }; });
		await page.goto(mac ? at.mac : at.relay);
		await page.locator("#messages a", { hasText: "Garden shop" }).waitFor();
		return { page, at, p1: page1, p2: page2 };
	}
	const tabs = page => page.$$eval("#wsTabs .ws-tab", n => n.map(x => (x.dataset.wsTab === "chat" ? "Chat" : x.querySelector(".ws-t").textContent) + (x.classList.contains("preview") ? " (preview)" : "") + (x.classList.contains("on") ? " *" : "")));
	const chat = page => page.locator('#wsTabs [data-ws-tab="chat"]').click();
	const tap = (page, text) => page.locator("#messages a", { hasText: text }).click();
	const inside = page => page.frameLocator(`${TAB} iframe.ws-web`);
	const reads = (page, text) => page.waitForFunction(([s, x]) => document.querySelector(s)?.value === x, [FIELD, text]);
	const type = async (page, text) => { await page.locator(FIELD).fill(text); await page.locator(FIELD).press("Enter"); };
	const newTab = async page => { await page.locator(".ws-plus").click(); await page.locator("[data-ws-new=web]").click(); };
	const rule = (name, f) => test(`${width}px: ${name}`, f);

	// A page through /pin/ is on our own address: back, forward, address and title follow what he does inside it; the address never reads /pin/.
	rule("a Mac page: address, title, back and forward follow him inside it", async t => {
		const { page, at, p1 } = await open(t), host = `localhost:${p1.port}`, bar = k => page.locator(`${TAB} [data-web=${k}]`);
		await tap(page, "Garden shop"); await reads(page, host); await inside(page).locator("#next").click();
		await reads(page, `${host}/x`); await page.locator("#wsTabs .on", { hasText: "Shop /x" }).waitFor();
		await bar("back").click(); await reads(page, host);
		await page.waitForFunction(s => document.querySelector(s).disabled, `${TAB} [data-web=back]`); // at the first page Back is off: it never takes Phi away
		await bar("forward").click(); await reads(page, `${host}/x`);
		// a page that changes its address without loading, too
		await inside(page).locator("#spa").click(); await reads(page, `${host}/xstate`);
		// the way he came: after Back, a new link drops what was ahead
		await bar("back").click(); await reads(page, `${host}/x`); await page.waitForFunction(s => !document.querySelector(s).disabled, `${TAB} [data-web=forward]`);
		// a link from the server's root stays on its port, and does not open Phi inside Phi
		await inside(page).locator("#root").click(); await reads(page, `${host}/other`); await inside(page).locator("h1", { hasText: "/other" }).waitFor();
		assert.equal(await page.evaluate(s => document.querySelector(s).disabled, `${TAB} [data-web=forward]`), true);
		assert.equal(await page.getAttribute(`${TAB} .web-out`, "href"), `${at.origin}/pin/${p1.port}/other`, "Open in Safari: where he is now");
		// tabs return after a reload, where he was
		await page.reload(); await inside(page).locator("h1", { hasText: "/other" }).waitFor(); await reads(page, `${host}/other`);
	});

	// One tap uses the preview tab again; the same address never opens twice; x goes back to the chat, which keeps its scroll and draft.
	rule("one tap uses the preview tab again, a typed address keeps its tab, nothing opens twice", async t => {
		const { page, p1, p2 } = await open(t);
		await page.locator("#input").fill("half a sentence"); const below = () => page.evaluate(() => Math.round($("chat").scrollHeight - $("chat").clientHeight - $("chat").scrollTop)), at = await below();
		await tap(page, "Garden shop"); await inside(page).locator("h1").waitFor(); await chat(page);
		await tap(page, "Second"); await inside(page).locator("h1", { hasText: "/two" }).waitFor();
		assert.deepEqual(await tabs(page), ["Chat", "Shop /two (preview) *"]);
		await newTab(page); await type(page, String(p1.port)); await inside(page).locator("h1").waitFor();
		await page.waitForFunction(() => document.querySelector("#wsTabs .on .ws-t").textContent === "Shop /");
		assert.deepEqual(await tabs(page), ["Chat", "Shop /two (preview)", "Shop / *"]);
		await newTab(page); await type(page, `localhost:${p2.port}/two`); // open already: its tab comes to the front and stays; the empty one goes
		await page.waitForFunction(() => document.querySelectorAll("#wsTabs .ws-tab").length === 3);
		assert.deepEqual(await tabs(page), ["Chat", "Shop /two *", "Shop /"]);
		await page.locator("#wsTabs .on [data-ws-close]").click();
		assert.deepEqual(await tabs(page), ["Chat *", "Shop /"]);
		assert.deepEqual([await page.inputValue("#input"), await below()], ["half a sentence", at]);
	});

	// A double tap on a link keeps its tab, also when the second tap comes after the tab is there. A page behind another tab does not load again.
	rule("a double tap keeps the tab, and a page behind another tab stays as it is", async t => {
		const { page } = await open(t), box = await page.locator("#messages a", { hasText: "Garden shop" }).boundingBox(), x = box.x + 10, y = box.y + box.height / 2;
		await page.mouse.dblclick(x, y); await inside(page).locator("h1").waitFor();
		await page.waitForFunction(() => document.querySelector("#wsTabs .on .ws-t").textContent === "Shop /");
		assert.deepEqual(await tabs(page), ["Chat", "Shop / *"]);
		await inside(page).locator("h1").evaluate(e => { e.textContent = "touched"; });
		await chat(page); await tap(page, "Second"); await inside(page).locator("h1", { hasText: "/two" }).waitFor();
		await page.locator("#wsTabs .ws-tab").nth(1).click(); await inside(page).locator("h1", { hasText: "touched" }).waitFor();
	});

	// "+", Browser: the address field has the focus, below it the Mac pages this session posted, and whether they still answer.
	rule("+ opens an empty tab with the pages this session posted", async t => {
		const { page, p1, p2 } = await open(t); await p2.stop(); await newTab(page);
		assert.equal(await page.evaluate(s => document.activeElement === document.querySelector(s), FIELD), true, "ready to type");
		await page.waitForFunction(() => [...document.querySelectorAll(".web-page small")].map(e => e.textContent).join() === "Running,Not running");
		assert.deepEqual(await page.$$eval(".web-page", n => n.map(e => [...e.children].slice(0, 2).map(c => c.textContent))), [["Garden shop", `localhost:${p1.port}`], ["Second", `localhost:${p2.port}/two`]]);
		await page.locator(".web-page").first().click(); await inside(page).locator("h1").waitFor();
		assert.equal((await tabs(page)).length, 2, "it opens in the same tab");
	});

	// A port no session posted is not opened by typing: "Not open yet", and why. A page that does not run says so, and Reload brings it. Words are no address.
	for (const mac of [false, true]) rule(`${mac ? "on the Mac" : "through the relay"}: a port nobody posted stays closed`, async t => {
		const { page } = await open(t, { mac }), other = await macPage(t, shop); let asked = 0;
		page.on("request", q => { if (q.url().includes(`:${other.port}/`) || q.url().includes(`/pin/${other.port}/`)) asked++; });
		await newTab(page); await type(page, String(other.port)); await page.locator(".web-note", { hasText: "Not open yet" }).waitFor();
		assert.match(await page.innerText(".web-note"), new RegExp(`No session posted localhost:${other.port}`));
		assert.deepEqual([await page.locator("iframe.ws-web").count(), asked], [0, 0]);
		await type(page, "how to bake bread"); await page.locator(".web-say", { hasText: "is not an address" }).waitFor();
		assert.equal(await page.inputValue(FIELD), "how to bake bread", "his words stay in the field");
	});

	// Another site hides where he goes in it: no back and forward, the address stays the one opened and turns grey. Reload goes to it again.
	rule("another site has no back or forward, and an old address looks old", async t => {
		const { page } = await open(t); await page.evaluate(() => webChecks.set("https://a.test/", { ok: true }));
		await newTab(page); await type(page, "a.test"); await inside(page).locator("h1").waitFor();
		assert.deepEqual([await page.isVisible(`${TAB} [data-web=back]`), await page.isVisible(`${TAB} [data-web=forward]`), await page.inputValue(FIELD), await page.locator(`${FIELD}.web-old`).count()], [false, false, "a.test", 0]);
		await inside(page).locator("#in").click(); await page.locator(`${FIELD}.web-old`).waitFor();
		assert.equal(await page.inputValue(FIELD), "a.test");
		await page.evaluate(() => webChecks.set("https://a.test/", { ok: true })); await page.locator(`${TAB} [data-web=reload]`).click();
		await page.waitForFunction(s => !document.querySelector(s).classList.contains("web-old"), FIELD);
	});

	// A site that refuses framing opens outside, said in one line. When the browser refuses the new tab, the link is there to tap. A reload of Phi opens nothing.
	rule("a site that refuses framing opens outside", async t => {
		const { page } = await open(t), refuse = () => page.evaluate(() => webChecks.set("https://locked.test/", { ok: false, reason: "X-Frame-Options: DENY" }));
		await refuse(); await newTab(page); await type(page, "locked.test"); await page.locator(".web-note", { hasText: "It opened in" }).waitFor();
		assert.deepEqual(await page.evaluate(() => window.away), ["https://locked.test/"]);
		await page.evaluate(() => { window.newTab = () => null; }); await refuse(); await type(page, "locked.test");
		await page.waitForFunction(() => { const n = document.querySelector(".web-note"); return n && !/It opened/.test(n.textContent) && n.querySelector("a.web-link")?.href === "https://locked.test/"; });
	});

	// Reload shows that it runs, and a page that stopped says so.
	rule("reload shows that it runs, and says when the page is gone", async t => {
		const { page, p1 } = await open(t); await tap(page, "Garden shop"); await inside(page).locator("h1").waitFor(); await p1.stop();
		const busy = await page.evaluate(s => { const b = document.querySelector(s); b.click(); return [b.getAttribute("aria-label"), b.classList.contains("web-busy")]; }, `${TAB} [data-web=reload]`);
		assert.deepEqual(busy, ["Loading", true]);
		await page.locator(".web-note", { hasText: "Nothing is running on the Mac" }).waitFor();
		assert.equal(await page.getAttribute(`${TAB} [data-web=reload]`, "aria-label"), "Reload");
	});

	// "+" stands at the end of the title strip without tabs, and beside the last tab with them; the tabs scroll, "+" stays in sight.
	rule("+ stands beside the last tab and stays reachable", async t => {
		const { page } = await open(t), box = s => page.locator(s).boundingBox();
		const alone = await box(".ws-plus"), main = await box("main.main"); assert.ok(main.x + main.width - alone.x - alone.width <= 8);
		await tap(page, "Garden shop"); await inside(page).locator("h1").waitFor();
		const last = await page.locator("#wsTabs .ws-tab").last().boundingBox(), plus = await box(".ws-plus");
		assert.ok(plus.x - last.x - last.width >= 0 && plus.x - last.x - last.width <= 4, `beside the last tab: ${plus.x} after ${last.x + last.width}`);
		await page.evaluate(() => { for (let i = 0; i < 30; i++) ws.open("job", "j" + i, "a long job name " + i); ws.focus("chat"); });
		const edge = await box("#wsTabs"), now = await box(".ws-plus"); assert.ok(now.x + now.width <= edge.x + edge.width + 0.5);
		const left = () => page.evaluate(() => $("wsTabs").scrollLeft), was = await left(); // a tap on it moves no tab (the mouse itself: locator.click() scrolls first)
		await page.mouse.click(now.x + now.width / 2, now.y + now.height / 2); await page.locator("[data-ws-new=web]").waitFor(); assert.equal(await left(), was);
		await page.locator("[data-ws-new=web]").click(); await page.waitForFunction(s => document.activeElement === document.querySelector(s), FIELD);
		const on = await box("#wsTabs .on"), at = await box(".ws-plus"); assert.ok(on.x + on.width <= at.x + 0.5, `the shown tab is not under it: ${on.x + on.width} against ${at.x}`);
	});

	// The address field ends as far from the card's edge as the text of the tabs, in every state.
	rule("the address field has the same side margins in every state", async t => {
		const { page } = await open(t), sides = () => page.evaluate(s => { const c = $("card").getBoundingClientRect(), f = document.querySelector(s).getBoundingClientRect(); return [f.left - c.left, c.right - f.right].map(Math.round); }, FIELD);
		await newTab(page); const empty = await sides(); assert.equal(empty[0], empty[1]);
		assert.equal(empty[0], await page.evaluate(() => Math.round(document.querySelector("#wsTabs .ws-t").getBoundingClientRect().left - $("card").getBoundingClientRect().left)));
		await type(page, "4000"); await page.locator(".web-note").waitFor(); assert.equal((await sides())[1], empty[1]);
	});

	// In a split an address open in one half is not opened again in the other: that half gets the focus, and its page is still there.
	if (width >= 900) rule("a split: the same address never opens twice", async t => {
		const { page } = await open(t); await tap(page, "Garden shop"); await inside(page).locator("h1").waitFor();
		await page.keyboard.press("Meta+D"); await page.frameLocator("#wsOtherPane iframe.ws-web").locator("h1").waitFor();
		await tap(page, "Garden shop"); await inside(page).locator("h1").waitFor();
		assert.equal(await page.evaluate(() => wsState.split.focus), "a"); assert.equal(await page.locator("iframe.ws-web").count(), 1);
	});

	// A finger has 44 px on every target; the bar has a file tab's height; nothing sticks out of the screen.
	if (finger) rule("44 px for a finger", async t => {
		const { page } = await open(t); await tap(page, "Garden shop"); await inside(page).locator("#next").click(); await page.waitForFunction(s => !document.querySelector(s).disabled, `${TAB} [data-web=back]`);
		const got = await page.evaluate(() => [...document.querySelectorAll(".web-doc:not([hidden]) :is(.web-btn,.web-out,.web-bar form),#wsTabs .ws-plus,.ws-tab .ws-x,.ws-tab")].filter(e => e.checkVisibility()).map(e => {
			const r = e.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2, on = (x, y) => { const q = document.elementFromPoint(x, y); return !!q && e.contains(q); };
			const run = (dx, dy) => { let n = 0; while (n < 60 && on(cx + dx * (n + 1), cy + dy * (n + 1))) n++; return n; };
			return [e.className || e.tagName, run(-1, 0) + run(1, 0) + 1, run(0, -1) + run(0, 1) + 1];
		}));
		assert.ok(got.length >= 7, String(got)); assert.deepEqual(got.filter(([, w, h]) => w < 43.5 || h < 43.5), []);
		assert.equal((await page.locator(`${TAB} .web-bar`).boundingBox()).height, 44);
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
	});
}
