// @area ui-phone @speed pr
// @passes-on-base over-tests 2026-12-25: drops the font-size and row-size cases; the picker, split and phone cases are unchanged
// brook 12-10: "Restyle phi's wide/Mac hub page to feel like Otty." Copy the style, not Otty's files or values.
// Rule: wide with a mouse, the inspector has a popup picker (icon, name, chevron) instead of the underlined tabs. In a split,
// no border on the focused pane: the other pane gets a dark overlay and a click still focuses it. The phone (402px) does
// not change: tabs and 44px touch targets stay. (Sizes and colours are design, not rules: over-tests 2026-12-25.)
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const now = Date.parse(STATE.now);

async function rig(t, v) {
	const hub = await startFakeHub(remoteAppHtml), w = hub.state.details.work;
	w.helpers = [{ id: "run-a", agent: "worker", task: "split css", line: "worker  split css  1m35s  opus", running: true, startedAt: now - 95_000 }];
	w.jobList = [{ id: "7", command: "npm test", label: "npm", state: "running", started: now - 61_000 }];
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, isMobile: v.mobile, reducedMotion: "reduce", colorScheme: "dark", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	return { page, errors };
}

test("Otty look (monitor 1920): inspector picker, split overlay", async t => {
	const { page, errors } = await rig(t, { width: 1920, height: 1080, mobile: false });
	assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".insp-pick")).display), "flex", "the picker shows");
	assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".insp-tabs")).display), "none", "the tab row is replaced by the picker");
	// The picker opens a menu of the existing tabs, a check on the active one; picking Files switches.
	await page.click(".insp-pick");
	assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".insp-tabs")).display), "flex", "menu opens");
	assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.insp-tabs [aria-selected="true"]'), "::before").content !== "none"), true, "check on the active tab");
	await page.click('.insp-tabs [data-insp-tab="files"]'); await settle(page);
	assert.equal(await page.evaluate(() => document.body.classList.contains("files-open")), true, "picking Files switches");
	assert.match(await page.textContent(".insp-pick"), /Files/);
	assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".insp-tabs")).display), "none", "menu closes");
	// Split: no border on the focused pane, an overlay on the other, a click on it focuses it.
	await page.keyboard.press("Meta+D"); await settle(page);
	const split = await page.evaluate(() => {
		const a = getComputedStyle(document.querySelector("main.main"), "::after"), o = getComputedStyle(document.querySelector("#wsOtherPane"), "::after");
		return { border: a.content !== "none" && a.borderTopWidth !== "0px", overlay: o.content !== "none" && o.opacity === "1" && /(0, 0, 0, 0\.25|0 0 0 \/ 0\.25)\)$/.test(o.backgroundColor), bg: o.backgroundColor, pe: o.pointerEvents };
	});
	assert.equal(split.border, false, "no border on the focused pane");
	assert.equal(split.overlay, true, `the other pane has a 25% dark overlay (${split.bg})`);
	assert.equal(split.pe, "none");
	const focusBefore = await page.evaluate(() => JSON.parse(localStorage.phiWs).split.focus);
	await page.locator("#wsOtherPane").click({ position: { x: 200, y: 400 } }); await settle(page);
	assert.notEqual(await page.evaluate(() => JSON.parse(localStorage.phiWs).split.focus), focusBefore, "a click focuses the other pane");
	assert.deepEqual(errors, []);
});

test("Otty look leaves the phone alone (iphone 402): tabs, no picker, 44px rows", async t => {
	const { page, errors } = await rig(t, { width: 402, height: 874, mobile: true });
	const s = await page.evaluate(() => ({
		tabs: getComputedStyle(document.querySelector(".insp-tabs")).display, picker: getComputedStyle(document.querySelector(".insp-pick")).display,
		tabH: document.querySelector(".insp-tabs button").getBoundingClientRect().height,
		rowH: document.querySelector(".insp-row").getBoundingClientRect().height,
		sessionRow: document.querySelector("#sessions .row").getBoundingClientRect().height,
	}));
	assert.equal(s.tabs, "flex"); assert.equal(s.picker, "none");
	assert.ok(s.tabH >= 36, `tab height ${s.tabH}`);
	assert.ok(s.rowH >= 44, `inspector rows keep 44px touch targets (${s.rowH})`);
	assert.ok(s.sessionRow >= 40, `session rows unchanged (${s.sessionRow})`);
	assert.deepEqual(errors, []);
});
