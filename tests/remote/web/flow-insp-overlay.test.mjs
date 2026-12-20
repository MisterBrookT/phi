// @area ui-phone @speed pr
// brook 2026-12-20 (via tools): "below ~1000 px viewport width, the inspector on today's page opens as an OVERLAY like on
// the phone (shade behind, tap outside or swipe to close), not as a third column, so iPad portrait (820) keeps a full-width
// chat and footer. At 1000 px and up it stays a column as today." A fresh page in overlay mode never opens the overlay by
// itself, even with a saved insp:true from the wide layout. One case per layout: iPad portrait 820 and landscape 1180.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const SHOTS = process.env.INSP_OVERLAY_SHOTS; // optional dir for before/after screenshots
const box = (page, sel) => page.evaluate(s => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? { x: Math.round(r.x), w: Math.round(r.width) } : null; }, sel);
const shot = async (page, name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };

async function open(browser, hub, width, height) {
	const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, reducedMotion: "reduce", colorScheme: "light", locale: "en-US", serviceWorkers: "block" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.phiWs = JSON.stringify({ insp: true, inspTab: "info" }); } });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`); await settle(page);
	return { page, errors };
}

test("iPad portrait 820: the inspector is an overlay, never opened by a saved state", async t => {
	const hub = await startFakeHub(remoteAppHtml), browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const { page, errors } = await open(browser, hub, 820, 1180);
	await shot(page, "820-closed");
	assert.equal(await page.evaluate(() => document.body.classList.contains("insp-open")), false, "saved insp:true does not open the overlay on a fresh page");
	assert.equal(await page.isVisible("#inspector"), false);
	const main = await box(page, ".main"), footer = await box(page, "#form");
	const sideOpen = await box(page, "aside.list");
	console.log(`# 820 chat ${main.w}px (sidebar ${sideOpen.w}px), form ${footer.w}px`);
	assert.equal(main.x + main.w, 820, "the chat reaches the right edge");
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	await shot(page, "820-open");
	assert.equal(await page.isVisible("#inspector"), true);
	assert.deepEqual(await box(page, ".main"), main, "chat width unchanged: the inspector lies over it");
	assert.deepEqual(await box(page, "#form"), footer, "footer width unchanged");
	assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("shade")).opacity), "1", "shade behind the overlay");
	await page.mouse.click(40, 600); await settle(page);
	assert.equal(await page.evaluate(() => document.body.classList.contains("insp-open")), false, "a tap on the shade closes it");
	await page.evaluate(() => document.body.classList.add("side-hidden")); await settle(page);
	console.log(`# 820 chat with sidebar closed ${(await box(page, ".main")).w}px`);
	assert.deepEqual(errors, []);
});

test("iPad landscape 1180: the inspector stays a column", async t => {
	const hub = await startFakeHub(remoteAppHtml), browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const { page, errors } = await open(browser, hub, 1180, 820);
	await shot(page, "1180");
	assert.equal(await page.isVisible("#inspector"), true, "saved insp:true applies in column mode");
	const main = await box(page, ".main"), insp = await box(page, "#inspector");
	assert.ok(main.x + main.w <= insp.x + 1, "the chat ends where the inspector column starts");
	assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("shade")).opacity), "0", "no shade");
	// Rotating to portrait closes it (column -> overlay).
	await page.setViewportSize({ width: 820, height: 1180 });
	const closed = await page.waitForFunction(() => !document.body.classList.contains("insp-open"), null, { timeout: 3000 }).then(() => true, () => false);
	assert.equal(closed, true, "rotating to 820 closes the column");
	assert.deepEqual(errors, []);
});
