// @area ui-phone @speed pr
// brook 2026-12-16: "The inspector (right panel on the Mac app and the wide page) can't be dragged to change its width.
// Add a drag handle like the sidebar's, mirrored on the inspector's left edge; clamp; remember the width the same way the
// sidebar does. Only on wide layouts (the phone layout is unchanged)."
// Rule: on wide layouts the inspector's left edge drags its width (--insp-w, clamped like the sidebar), a reload keeps it
// (localStorage.phiInspW, beside phiSideW); the phone layout has no handle.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iphone: { width: 402, height: 874, mobile: true }, ipad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };

for (const vp of Object.keys(LAYOUTS)) test(`inspector edge drags its width (${vp} ${LAYOUTS[vp].width})`, async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const v = LAYOUTS[vp];
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, reducedMotion: "reduce", locale: "en-US" });
	const page = await ctx.newPage();
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	const grip = page.locator('#inspector [data-grip="insp"]');
	if (v.width < 761) { assert.equal(await grip.isVisible(), false, "the phone has no inspector handle"); return; }
	const g = await grip.boundingBox();
	assert.ok(g, "the handle is shown");
	await page.mouse.move(g.x + g.width / 2, 300); await page.mouse.down(); await page.mouse.move(v.width - 400, 300, { steps: 4 }); await page.mouse.up();
	const width = async () => (await page.locator("#inspector").boundingBox()).width;
	assert.ok(Math.abs(await width() - 400) <= 3, `dragged to 400, got ${await width()}`);
	assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--insp-w")), "400px");
	await page.mouse.move(v.width - 400, 300); await page.mouse.down(); await page.mouse.move(10, 300, { steps: 4 }); await page.mouse.up();
	assert.ok(await width() <= 561, "clamped to a max");
	await page.mouse.move(v.width - 560, 300); await page.mouse.down(); await page.mouse.move(v.width - 360, 300, { steps: 4 }); await page.mouse.up();
	await page.reload(); await settle(page);
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	assert.ok(Math.abs(await width() - 360) <= 3, `a reload keeps the width, got ${await width()}`);
});
