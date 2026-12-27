// @area ui-phone @speed pr @mac
// @mac: a ⌘-tap is a plain navigation in Linux Chromium (macOS semantics)
// @passes-on-base test repair (12-09): the code changed on purpose or the test's setup was stale (CHANGELOG 2026-12-09)
// brook 2026-12-08: "Links open as a tab next to the chat. A tap on an http(s) link opens it as a tab in the focused pane's
// tab bar, beside Chat. Cmd+tap (or any modifier) is left to the browser. A site that refuses framing opens in a new browser
// tab instead of a blank tab. Remove the link-open setting entirely." Tests: tap opens a tab with the right title; Chat is
// still one tap away; a framing-refused site goes to a new tab; Cmd+tap is not intercepted. One case per layout.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iphone: { width: 402, height: 874, mobile: true }, ipad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };

for (const vp of Object.keys(LAYOUTS)) test(`links (${vp} ${LAYOUTS[vp].width}): a tap opens a tab beside Chat; refused frames and ⌘-taps go to the browser`, async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const frame = { "https://nofr.test/": { ok: false, reason: "X-Frame-Options: DENY" } };
	hub.extra = { "/api/frame-check": q => frame[q.get("url")] ?? { ok: true } };
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const v = LAYOUTS[vp];
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
	await ctx.route("https://ok.test/**", r => r.fulfill({ status: 200, contentType: "text/html", body: "<h1>Ok page</h1>" }));
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { if (window !== top) return; localStorage.phiRemoteSession = "work"; window.open = (u) => { (window.__opened ||= []).push(String(u)); return {}; }; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	const tap = async (url, text, mods = {}) => page.evaluate(([u, x, m]) => { const a = document.createElement("a"); a.href = u; a.textContent = x; document.getElementById("messages").append(a);
		const ev = new MouseEvent("click", { bubbles: true, cancelable: true, ...m }); const went = a.dispatchEvent(ev); a.remove(); return went; }, [url, text, mods]);

	await tap("https://ok.test/", "The ok page"); await settle(page);
	assert.deepEqual(await page.$$eval("#wsTabs .ws-t", n => n.map(x => x.textContent)), [vp === "iphone" ? "Chat" : "phi split", "The ok page"], "a tab beside Chat, titled by the link");
	assert.equal(await page.getAttribute("#wsPane iframe.ws-web", "src"), "https://ok.test/");
	assert.ok(await page.frameLocator("#wsPane iframe.ws-web").getByText("Ok page").isVisible());
	await page.click('#wsTabs [data-ws-tab="chat"]'); await settle(page);
	assert.equal(await page.isVisible("#wsPane"), false, "Chat is one tap away");
	assert.ok(await page.isVisible("#chat"));

	await tap("https://nofr.test/", "No frames"); await settle(page);
	assert.deepEqual(await page.evaluate(() => window.__opened), ["https://nofr.test/"], "a refused frame goes to a new browser tab");
	assert.equal(await page.locator("#wsTabs .ws-t", { hasText: "No frames" }).count(), 0, "no blank tab");

	const went = await tap("https://ok.test/other", "Other", { metaKey: true });
	assert.equal(went, true, "⌘-tap is not intercepted (default not prevented)");
	await settle(page);
	assert.equal(await page.locator("#wsTabs .ws-t", { hasText: "Other" }).count(), 0);

	assert.doesNotMatch(remoteAppHtml, /data-link-open|Open links in|phiLinkOpen|googlechrome/, "no link-open setting");
	assert.deepEqual(errors, []);
});
