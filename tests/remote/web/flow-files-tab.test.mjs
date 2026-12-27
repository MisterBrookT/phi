// @area ui-phone @speed pr
// @passes-on-base Files moved from ⌘⇧F to ⌘E (brook 12-13, Otty keys); ⌘E was already its second key, so only the key pressed changed
// @passes-on-base brook 12-05: the Work-pane check moved from #inspHelpers (now empty when no helpers) to #inspWork; 12-13 inspector PR 3: the first tab is Info (was Work)
// brook 2026-12-04: "Cmd+Shift+F toggles Files open/closed (Mac browser and iPad hardware keyboard)." "Files becomes just
// one tab in the inspector, not its own panel (he can't see how to close it)." "Bug: while Files is open, Shift+Enter in
// the composer doesn't insert a newline ... The composer must keep Shift+Enter = newline." "Remove the 'Links' section
// (e.g. 'Memory') at the bottom of Files." One case per layout: iPhone 402, iPad 1180, monitor 1920.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iphone: { width: 402, height: 874, mobile: true }, ipad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };

for (const vp of Object.keys(LAYOUTS)) test(`Files is an inspector tab (${vp} ${LAYOUTS[vp].width}): ⌘E toggles, Shift+Enter stays a newline, no Links`, async t => {
	const hub = await startFakeHub(remoteAppHtml);
	hub.extra = { "/api/sessions/work/files": () => ({ path: "/tmp/w", home: "/tmp/w", parent: "", entries: [{ name: "notes.md", path: "/tmp/w/notes.md", kind: "markdown", size: 120 }, { name: "src", path: "/tmp/w/src", kind: "folder", dir: true }] }),
		"/api/links": () => [{ label: "Experiments", url: "http://127.0.0.1:1/x" }] };
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const v = LAYOUTS[vp];
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	const filesOpen = () => page.evaluate(() => document.body.classList.contains("files-open"));

	// ⌘E opens Files: the inspector shows, on its Files tab.
	await page.keyboard.press("Meta+KeyE"); await page.waitForFunction(() => document.body.classList.contains("files-open") === true);
	assert.equal(await filesOpen(), true, "⌘E opens Files");
	assert.equal(await page.isVisible("#inspector"), true, "Files lives in the inspector");
	assert.equal(await page.evaluate(() => !!document.getElementById("filesPanel").closest("#inspector")), true, "the Files panel sits inside the inspector");
	const tabs = await page.locator("#inspector [data-insp-tab]").allTextContents();
	assert.ok(tabs.includes("Files") && tabs.length >= 2, `Files is one tab among others: ${tabs}`);
	assert.equal(await page.getAttribute('#inspector [data-insp-tab="files"]', "aria-selected"), "true");
	await page.locator("#fileList .file-row").first().waitFor();
	assert.equal(await page.isVisible("#inspHelpers"), false, "the other tab's content is hidden");
	const box = await page.locator("#inspector").boundingBox();
	assert.ok(Math.abs(box.x + box.width - v.width) <= 1, "on the right edge");
	if (vp !== "iphone") {
		const main = await page.locator("main.main").boundingBox();
		assert.ok(main.x + main.width <= box.x + 1, `docked: the chat sits beside it (main ${main.x + main.width}, inspector ${box.x})`);
	}
	// No Links section (Memory, Filtered, hub links) at the bottom of Files.
	assert.equal(await page.locator("#linksGroup, #links, #memoryLink").count(), 0, "no Links section");
	assert.doesNotMatch(await page.innerText("#inspector"), /Links|Memory/);

	// Shift+Enter in the composer with Files open inserts a newline; focus stays in the composer.
	if (vp !== "iphone") {
		await page.click("#input");
		await page.keyboard.type("one");
		await page.keyboard.press("Shift+Enter");
		await page.keyboard.type("two");
		assert.equal(await page.inputValue("#input"), "one\ntwo", "Shift+Enter = newline with Files open");
		assert.equal(await page.evaluate(() => document.activeElement?.id), "input", "Files does not steal focus");
		assert.equal(await filesOpen(), true);
	}

	// The other tab, then back; ⌘E closes it again.
	if (vp !== "iphone") await page.click("#inspector .insp-pick"); // wide: the tabs are in a popup picker (12-27: on the iPad too)
	await page.click('#inspector [data-insp-tab="info"]'); await page.waitForFunction(() => document.body.classList.contains("files-open") === false);
	assert.equal(await filesOpen(), false, "the Info tab hides Files");
	assert.equal(await page.isVisible("#inspWork"), true);
	if (vp !== "iphone") await page.click("#inspector .insp-pick"); // wide: the tabs are in a popup picker (12-27: on the iPad too)
	await page.click('#inspector [data-insp-tab="files"]'); await page.waitForFunction(() => document.body.classList.contains("files-open") === true);
	assert.equal(await filesOpen(), true);
	await page.keyboard.press("Meta+KeyE"); await page.waitForFunction(() => document.body.classList.contains("files-open") === false);
	assert.equal(await filesOpen(), false, "⌘E closes Files");
	assert.equal(await page.isVisible("#inspector"), false, "and the inspector with it");
	await page.keyboard.press("Meta+KeyE"); await page.waitForFunction(() => document.body.classList.contains("files-open") === true);
	assert.equal(await filesOpen(), true, "⌘E toggles");
	if (process.env.PHI_SHOTS) await page.screenshot({ path: `.shots/files-tab-${vp}.png` });
	assert.deepEqual(errors, []);
});
