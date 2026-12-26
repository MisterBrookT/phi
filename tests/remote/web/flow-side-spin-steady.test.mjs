// @area ui-phone @speed pr
// brook 2026-12-20 (overnight addendum §1): "the running ring on busy sessions in the sidebar jitters."
// Cause: each sidebar redraw (renderList on every sessions/groups event) rebuilt every row,
// so the busy spinner was a new element and its CSS rotation restarted at 0deg: the ring jumped back.
// Rule: at monitor 1920 and iPhone 402, a busy session's spinner stays the
// same element across sidebar redraws over ~1 s, its rotation keeps running (currentTime only grows), and its row is the
// same element with the same content.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { startFakeHub } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const token = "r".repeat(32), browser = useBrowser();
let hub;
test.before(async () => { hub = await startFakeHub(remoteAppHtml); });
test.after(() => hub.close());

// The fake hub's fixture has busy sessions "ask" and "empty".
const spin = '#sessions .row[data-id="empty"] .state.working svg';
for (const [layout, viewport] of [["monitor", { width: 1920, height: 1080 }], ["iPhone", { width: 402, height: 874 }]]) {
	test(`${layout} ${viewport.width}: the busy ring keeps turning across sidebar redraws`, async t => {
		const page = await newPage(t, { viewport, colorScheme: "dark" }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${token}`);
		await page.waitForFunction(sel => document.querySelector(sel), spin, { timeout: 20000 });
		// Hold the spinner and its row, then redraw the list five times over ~1 s (plus the page's own poll / stream ticks).
		const got = await page.evaluate(async sel => {
			const rowOf = el => el.closest(".row-wrap"), el = document.querySelector(sel), row = rowOf(el), html = row.outerHTML;
			const time = () => Number(el.getAnimations()[0]?.currentTime ?? -1), times = [time()];
			for (let i = 0; i < 5; i++) {
				const t0 = performance.now(); while (performance.now() - t0 < 200) await new Promise(r => requestAnimationFrame(r));
				renderList(); times.push(time());
			}
			const now = document.querySelector(sel);
			return { same: now === el, rowSame: rowOf(now) === row, htmlSame: rowOf(now).outerHTML === html, times, connected: el.isConnected };
		}, spin);
		assert.ok(got.connected && got.same, "the spinner is the same element after the redraws");
		assert.ok(got.rowSame && got.htmlSame, "the busy row is the same element with the same content");
		assert.ok(got.times[0] >= 0, "the spinner is animated");
		for (let i = 1; i < got.times.length; i++) assert.ok(got.times[i] > got.times[i - 1], `the rotation never restarts: ${got.times.join(", ")}`);
		assert.deepEqual(errors, []);
	});
}
