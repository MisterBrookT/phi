// @area ui-phone @speed pr
// @passes-on-base the Inbox PR adds a menu entry; the test only learns its name
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 11-17: "Change a bit current ui, top line (current now, left is phi, righter is icon, drop all of them, leave the space
// for main content.) all thing use shortcut is okay." "also drop 'resume sessions' in sidebar, i never used it."
// "folder still use command shift + o ... dont set hyper key, use command shift + some". No top bar: the chat starts at the top.
// No Resume session row. Keys ⌘E Files, ⌘⇧X Crop (Code is the /code command), listed and editable in Settings > Keyboard
// (brook 12-13: every action of the shared keymap is listed there, grouped like Otty's).
// Touch: long-press "Sessions" in the sidebar opens Folder, Crop, Feed.
// @passes-on-base only adds the preload test-run already gives; a bare node --test now matches CI
// brook 2026-12-14 (a local run matches CI): load the hermetic env here too, so a bare `node --test` never sees this Mac's ~/.phi.
import '../../helpers/hermetic.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`no top bar, no Resume row, ⌘⇧ shortcuts in Settings, long-press menu (${layout} ${viewport.width})`, async t => {
		const token = "t".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "phi", cwd: "/tmp", busy: false, messages: [{ id: "u", role: "user", text: "top fixture" }] }) });
		const touch = layout !== "monitor";
		const page = await (await browser.newContext({ viewport, hasTouch: touch })).newPage();
		const errors = []; page.on("pageerror", e => errors.push(e.message));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`); await page.getByText("top fixture").waitFor();
		await page.evaluate(() => { window.__code = 0; window.phiOpenCode = () => { window.__code++; }; });
		const top = await page.evaluate(() => ({ header: document.querySelectorAll("main > header").length, chat: Math.round(document.getElementById("chat").getBoundingClientRect().top), ids: ["menu", "snipButton", "clipButton", "expandButton", "filesButton", "pinnedChip", "resumeSession"].filter(id => document.getElementById(id)) }));
		// brook 12-03 (Otty look): the only thing above the chat is the title tab strip (the session name), no icons.
		assert.equal(top.header, 0, "no top bar"); assert.ok(top.chat <= 60, "content starts right under the title tabs"); assert.deepEqual(top.ids, [], "top-bar icons and Resume row gone");
		assert.equal(await page.getByText("Resume session").count(), 0);
		await page.screenshot({ path: `.shots/no-topbar-${layout}.png` });
		// Shortcuts trigger.
		// brook 12-13: Files is ⌘E (⌘⇧F is Search everywhere, Otty).
		await page.keyboard.press("Meta+KeyE");
		assert.ok(await page.evaluate(() => document.body.classList.contains("files-open")), "⌘E opens files");
		await page.keyboard.press("Meta+KeyE");
		await page.keyboard.press("Meta+Shift+KeyE"); assert.equal(await page.evaluate(() => window.__code), 0, "no Code shortcut");
		await page.keyboard.press("Meta+Shift+KeyX"); assert.ok(await page.locator("#snipLayer").count(), "⌘⇧X crop"); await page.keyboard.press("Escape");
		// Settings lists them; one can be changed.
		await page.evaluate(() => showAppearance());
		const key = id => page.locator(`[data-sc-edit="${id}"]`).textContent();
		assert.deepEqual([await key("palette"), await key("files"), await key("crop"), await key("clip")], ["⇧⌘P", "⌘E", "⇧⌘X", "⇧⌘V"]);
		assert.ok((await page.locator("#shortcutRows .sc-key").count()) >= 30, "every action of the keymap is listed");
		await page.evaluate(() => setPage("keys"));
		if (layout !== "iPhone") await page.screenshot({ path: `.shots/shortcuts-settings-${layout}.png` });
		await page.locator('[data-sc-edit="crop"]').click(); await page.keyboard.press("Meta+Shift+KeyY");
		assert.equal(await page.locator('[data-sc-edit="crop"]').textContent(), "⇧⌘Y", "edited");
		assert.equal(JSON.parse(await page.evaluate(() => localStorage.phiShortcuts)).crop, "Meta+Shift+KeyY");
		await page.evaluate(() => sheet(""));
		await page.keyboard.press("Meta+Shift+KeyY"); assert.ok(await page.locator("#snipLayer").count(), "the new key crops"); await page.keyboard.press("Escape");
		// Long-press "Sessions" (touch): Folder, Crop, Feed.
		if (touch) {
			if (layout === "iPhone") await page.evaluate(() => setDrawer(true));
			await page.waitForTimeout(300);
			const hold = () => page.evaluate(() => { const h = document.getElementById("sessionsTitle"), r = h.getBoundingClientRect(), tp = new Touch({ identifier: 1, target: h, clientX: r.left + 5, clientY: r.top + 5 }); h.dispatchEvent(new TouchEvent("touchstart", { touches: [tp], changedTouches: [tp], bubbles: true })); });
			await hold();
			// 500 ms hold timer: wait for the menu itself, not a fixed 700 ms (raced under full-suite load, brook 11-20).
			await page.locator("#sheetBody [data-sc-run] b").first().waitFor({ timeout: 5000 });
			assert.deepEqual(await page.locator("#sheetBody [data-sc-run] b").allTextContents(), ["Inbox", "Files", "Crop"]); // Inbox (⌘⇧A, otty top 5) joins the shortcut menu
			await page.screenshot({ path: `.shots/longpress-menu-${layout}.png` });
		}
		assert.deepEqual(errors, []);
	});
}
