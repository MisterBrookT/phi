// @area ui-phone @speed pr
// brook 2026-12-03 (iPhone, after the Otty look #99): "Input box: its font size and font family must match the conversation
// (the theme tokens from 00-theme.ts), consistent across iPhone, iPad and desktop." brook 12-04: the 16px minimum is gone;
// the viewport meta (maximum-scale=1) stops the focus zoom. Remove the voice input (mic) button from the input bar. Keep voice input available from a
// secondary place." Plus a guard: nothing covers the textarea (a single tap must reach it).
import assert from "node:assert/strict";
import test from "node:test";
import { launch, openPage, settle, startFakeHub, VIEWPORTS } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iphone: 402, ipad: 1180, mac: 1920 };

for (const [vp, width] of Object.entries(LAYOUTS)) {
	test(`input font = conversation font at ${width}px`, async t => {
		const hub = await startFakeHub(remoteAppHtml), browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const was = VIEWPORTS[vp].width; VIEWPORTS[vp].width = width; t.after(() => { VIEWPORTS[vp].width = was; });
		const { page } = await openPage(browser, hub, vp);
		const f = await page.evaluate(() => {
			const cs = s => getComputedStyle(document.querySelector(s));
			return { chat: [cs(".msg.assistant .bubble").fontSize, cs(".msg.assistant .bubble").fontFamily], input: [cs("#input").fontSize, cs("#input").fontFamily] };
		});
		assert.deepEqual(f.input, f.chat, "same size and family");
		assert.match(f.input[1], /^-apple-system/, "the theme's UI font (Phi next, 12-26: chat text is prose, code and steps stay mono)");
		assert.equal(f.input[0], "14px", "the theme's text size; iOS focus zoom is off by the viewport meta (brook 12-04)");
	});
}

test("iPhone 402: nothing covers the textarea; no mic in the bar; voice sits in the + menu", async t => {
	const hub = await startFakeHub(remoteAppHtml), browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const was = VIEWPORTS.iphone.width; VIEWPORTS.iphone.width = 402; t.after(() => { VIEWPORTS.iphone.width = was; });
	const { page } = await openPage(browser, hub, "iphone");
	const top = await page.evaluate(() => { const r = document.getElementById("input").getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.id; });
	assert.equal(top, "input", "elementFromPoint at the textarea's center is the textarea");
	await page.tap("#input");
	assert.equal(await page.evaluate(() => document.activeElement?.id), "input", "a tap focuses it");
	assert.equal(await page.locator(".box #mic, .box .mic").count(), 0, "no mic button in the input bar");
	// Speech exists in Chromium (webkitSpeechRecognition): the + menu offers Voice.
	await page.evaluate(() => document.activeElement.blur());
	await page.tap("#attach"); await settle(page);
	const voice = page.locator('#actions [data-action="voice"]');
	assert.equal(await voice.isVisible(), true, "Voice in the + menu");
	await page.evaluate(() => { window.__started = 0; window.webkitSpeechRecognition.prototype.start = function () { window.__started++; }; });
	await voice.tap();
	assert.equal(await page.evaluate(() => window.__started), 1, "it starts voice input");
});
