// @area ui-phone @speed pr
// brook 2026-12-28 (via tools): no Settings shortcut of its own for one device. ⌘, is the only key, where the system delivers it; no hint
// names another. The gear opens Settings by click or tap on every layout.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { settle, startFakeHub } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
useBrowser();
let hub;
test.before(async () => { hub = await startFakeHub(remoteAppHtml); });
test.after(() => hub.close());

const IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
for (const [name, width, height, options] of [["iPhone 402", 402, 874, { hasTouch: true, isMobile: true }], ["iPad 1180", 1180, 820, { hasTouch: true, isMobile: true, userAgent: IPAD_UA }], ["monitor 1920", 1920, 1080, {}]]) test(`${name}: the gear and ⌘, open Settings, ⌘; does nothing, no hint names it`, async t => {
	const page = await newPage(t, { viewport: { width, height }, reducedMotion: "reduce", ...options });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await page.waitForFunction(() => typeof current !== "undefined" && current?.id === "work"); await settle(page);
	const open = () => page.evaluate(() => !$("sheet").hidden && $("sheet").classList.contains("appearance-sheet"));
	await page.keyboard.press("Meta+Semicolon"); await settle(page); assert.equal(await open(), false, "⌘; is free");
	await page.keyboard.press("Meta+Comma"); await settle(page); assert.equal(await open(), true, "⌘, opens");
	assert.deepEqual(await page.evaluate(() => [keyLabel("settings"), keyEntries().find(x => x.id === "settings").keys.length]), ["⌘,", 1]);
	assert.doesNotMatch(await page.locator("#sheet").evaluate(e => e.textContent), /⌘;/);
	await page.keyboard.press("Meta+Comma"); await settle(page); assert.equal(await open(), false, "⌘, closes");
	if (width <= 760) { await page.locator(".open-sessions").tap(); await settle(page); }
	const gear = page.locator("#appearanceButton"); await (options.hasTouch ? gear.tap() : gear.click()); await settle(page);
	assert.equal(await open(), true, "the gear opens");
});
