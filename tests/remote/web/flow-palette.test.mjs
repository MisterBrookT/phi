// @area ui-phone @speed pr
// @passes-on-base 12-26: today's page is used only once its chat is shown; same behaviour checked
// @passes-on-base flaky on base: the modal width was read mid open-animation (646px), green or red by timing
// brook 2026-12-12: "Build a command palette component for phi's phone/Mac pages, using the mature ninja-keys web component
// (npm ninja-keys@1.2.2, lit-based), vendored, not hand-written." paletteOpen(items) loads /term/ninja-keys.js once (with the
// page nonce), shows the items, runs the chosen one's handler and closes; Esc closes it; ninja binds no page key.
// Rule: on both pages (today's page and the new page /v2/), at iPhone 402, iPad 1180 and monitor 1920: type part of a title,
// Enter runs that item and closes the palette; Esc closes it; it fits the viewport; a phi key label shows whole; no page errors.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { settle, startFakeHub } from "../../helpers/ui-net.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-palette-"));
process.env.STATE_EVENTS = join(dir, "events"); // the new page's sidebar reads this state log, not the real one
const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const { termAsset } = await import("../../../plugins/remote/web/assets/term-assets.ts");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");

const token = "t".repeat(32), browser = useBrowser();
let oldHub, newHub;
test.before(async () => {
	oldHub = await startFakeHub(remoteAppHtml);
	newHub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") });
});
test.after(async () => { await oldHub.close(); await fetch(`http://127.0.0.1:${newHub.port}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await newHub.close(); });

// Today's page on the fake hub: /term/ninja-keys.js comes from termAsset, as the Mac hub and the relay serve it.
async function openOld(t, viewport) {
	const page = await newPage(t, { viewport }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.route("**/term/ninja-keys.js", r => { const a = termAsset("/term/ninja-keys.js"); return r.fulfill({ status: 200, contentType: a.type, body: a.body }); });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${oldHub.base}/#token=${token}`);
	// tools 2026-12-26: a bare ".msg" also matches the hidden "thinking" row, so this passed on a page without any data.
	await settle(page);
	await page.locator("#messages").getByText("Looks good, go on").waitFor();
	assert.equal(await page.evaluate(() => typeof paletteOpen), "function", "the page has the palette");
	return { page, errors };
}
async function openNew(t, viewport) {
	const page = await newPage(t, { viewport }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`http://127.0.0.1:${newHub.port}/v2/#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
	assert.equal(await page.evaluate(() => typeof paletteOpen), "function", "the page has the palette");
	return { page, errors };
}

const shown = page => page.evaluate(() => paletteOpenNow());
async function openWithItems(page) {
	await page.evaluate(() => {
		window.ran = [];
		const item = (id, title, section, hotkey) => ({ id, title, section, hotkey, handler: () => window.ran.push(id) });
		return paletteOpen([item("new", "New Terminal", "Tabs", "⌘⇧T"), item("theme", "Switch Theme", "Look"), item("keys", "Keyboard Shortcuts", "Help", "⌘,")]);
	});
	await page.waitForFunction(() => document.querySelector("ninja-keys")?.shadowRoot?.activeElement != null, null, { timeout: 5000 });
}

const LAYOUTS = [["iphone", { width: 402, height: 874 }], ["ipad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]];
for (const [name, open] of [["today's page", openOld], ["new page", openNew]]) {
	for (const [device, viewport] of LAYOUTS) {
		test(`${name}, ${device}: type, Enter runs the item and closes; Esc closes; fits the viewport`, async t => {
			const { page, errors } = await open(t, viewport);
			await openWithItems(page);
			assert.equal(await shown(page), true);
			// brook 2026-12-15 (local red): the open animation scales the modal to 1.01 (646px) mid-way; measure it at rest.
			await page.evaluate(() => Promise.all(document.querySelector("ninja-keys").shadowRoot.getAnimations({ subtree: true }).map(a => a.finished)));
			const box = await page.evaluate(() => { const r = document.querySelector("ninja-keys").shadowRoot.querySelector(".modal-content").getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom, w: r.width }; });
			assert.ok(box.x >= 0 && box.y >= 0 && box.r <= viewport.width && box.b <= viewport.height, `inside the viewport: ${JSON.stringify(box)}`);
			assert.ok(box.w <= 641, `at most 640px wide: ${box.w}`);
			// A phi key label shows as one key, whole, not split at '+' or ','.
			const keys = await page.evaluate(() => [...document.querySelector("ninja-keys").shadowRoot.querySelectorAll("ninja-action")].map(a => { const k = a.shadowRoot.querySelector(".ninja-hotkey"); return [a.shadowRoot.querySelector(".ninja-title").textContent, k?.textContent.replace(/\u2060/g, ""), k?.getClientRects().length]; }));
			assert.deepEqual(keys.find(k => k[0] === "New Terminal"), ["New Terminal", "⌘⇧T", 1], "one key, one line");
			assert.deepEqual(keys.find(k => k[0] === "Keyboard Shortcuts"), ["Keyboard Shortcuts", "⌘‚", 1], "',' is not split");
			const tall = await page.evaluate(() => [...document.querySelector("ninja-keys").shadowRoot.querySelectorAll("ninja-action")].map(a => a.shadowRoot.querySelector(".ninja-hotkey")).filter(Boolean).map(k => k.getBoundingClientRect().height));
			assert.ok(tall.every(h => h < 24), `key labels stay on one line: ${tall}`);

			await page.keyboard.type("swit");
			await page.waitForFunction(() => document.querySelector("ninja-keys").shadowRoot.querySelectorAll("ninja-action").length === 1);
			await page.keyboard.press("Enter");
			await page.waitForFunction(() => !paletteOpenNow());
			assert.deepEqual(await page.evaluate(() => window.ran), ["theme"], "Enter ran the typed item only");

			await openWithItems(page);
			await page.keyboard.press("ArrowDown");
			await page.keyboard.press("Escape");
			await page.waitForFunction(() => !paletteOpenNow());
			assert.deepEqual(await page.evaluate(() => window.ran), [], "Esc runs nothing");
			assert.equal(await page.evaluate(() => document.querySelectorAll("script[src='/term/ninja-keys.js']").length), 1, "loaded once");
			assert.deepEqual(errors, []);
		});
	}
}

test("ninja binds no page key: ⌘K and the items' hotkeys do nothing while it is closed", async t => {
	const { page, errors } = await openNew(t, { width: 1180, height: 820 });
	await openWithItems(page);
	await page.keyboard.press("Escape");
	await page.waitForFunction(() => !paletteOpenNow());
	await page.evaluate(() => document.activeElement?.blur());
	await page.keyboard.press("Meta+k");
	await page.keyboard.press("Control+k");
	await page.keyboard.press("Meta+Shift+t");
	assert.equal(await shown(page), false);
	assert.deepEqual(await page.evaluate(() => window.ran), []);
	assert.deepEqual(errors, []);
});
