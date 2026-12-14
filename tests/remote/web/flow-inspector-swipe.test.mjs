// @area ui-phone @speed pr
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 2026-12-08: "Today on iPhone, a finger moving right (from the chat) drags the sessions sidebar in from the left.
// brook wants the mirror: a finger moving left drags the inspector in from the right. That is the phone's version of
// Cmd+Shift+I ... which opens the inspector on its last tab. With the inspector open, a finger moving right closes it."
// "Keep the existing guards: skip when a horizontally scrollable element (code block, table) can still scroll that way."
// "On wide layouts (>=761px), where the inspector is a docked column, leave the gesture as is." One case per layout.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iphone: { width: 402, height: 874, mobile: true }, ipad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };

// One finger: touchstart, a few touchmoves (the live drag), touchend, on whatever sits under the start point.
const swipe = (page, x0, x1, y = 300, sel = null) => page.evaluate(([x0, x1, y, sel]) => {
	const el = sel ? document.querySelector(sel) : document.elementFromPoint(x0, y), T = x => new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
	const fire = (type, x, on) => el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: on ? [T(x)] : [], changedTouches: [T(x)] }));
	fire("touchstart", x0, true); for (let i = 1; i <= 4; i++) fire("touchmove", x0 + (x1 - x0) * i / 4, true); fire("touchend", x1, false);
}, [x0, x1, y, sel]);
const cls = (page, c) => page.evaluate(c => document.body.classList.contains(c), c);

for (const vp of Object.keys(LAYOUTS)) test(`swipe left opens the inspector on iPhone only (${vp} ${LAYOUTS[vp].width})`, async t => {
	const hub = await startFakeHub(remoteAppHtml), browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const v = LAYOUTS[vp], ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; localStorage.phiWs = JSON.stringify({ insp: false, inspTab: "files" }); });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`); await settle(page);
	const W = v.width;
	// A wide code block that can still scroll left (its start is in view).
	await page.evaluate(() => { const p = document.createElement("pre"); p.id = "widePre"; p.style.cssText = "overflow-x:auto;width:200px;white-space:pre"; p.textContent = "x".repeat(400); document.querySelector("#chat .inner, #chat").prepend(p); p.scrollIntoView({ block: "center" }); });
	const preBox = await page.locator("#widePre").boundingBox();
	await swipe(page, preBox.x + 150, preBox.x + 20, preBox.y + preBox.height / 2, "#widePre"); await settle(page);
	assert.equal(await cls(page, "insp-open"), false, "a code block that can still scroll keeps the swipe");
	await swipe(page, W * .7, W * .15); await settle(page);
	if (vp !== "iphone") {
		assert.equal(await cls(page, "insp-open"), false, "wide layouts: unchanged, no swipe-open");
		assert.deepEqual(errors, []); return;
	}
	assert.equal(await cls(page, "insp-open"), true, "a left swipe from the chat opens the inspector");
	assert.equal(await page.evaluate(() => wsState.inspTab), "files", "on its last tab");
	assert.equal(await page.isVisible("#inspector"), true);
	assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("shade")).opacity), "1", "shade over the chat");
	await swipe(page, W - 200, W - 40, 300, "#inspector"); await settle(page);
	assert.equal(await cls(page, "insp-open"), false, "a right swipe closes it");
	assert.equal(await page.isVisible("#inspector"), false);
	await swipe(page, W * .7, W * .62); await settle(page);
	assert.equal(await cls(page, "insp-open"), false, "under 25% of its width snaps back");
	await swipe(page, 60, 340); await settle(page);
	assert.equal(await cls(page, "open"), true, "a right swipe still opens sessions");
	assert.equal(await cls(page, "insp-open"), false);
	assert.deepEqual(errors, []);
});
