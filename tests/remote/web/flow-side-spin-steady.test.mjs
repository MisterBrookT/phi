// @area ui-phone @speed pr
// brook 2026-12-20 (overnight addendum §1): "the running ring on busy sessions in the sidebar jitters."
// Cause: each sidebar redraw (v2 sideRender on every poll, v1 renderList on every sessions/groups event) rebuilt every row,
// so the busy spinner was a new element and its CSS rotation restarted at 0deg: the ring jumped back.
// Rule: on the new page (/v2/) and today's page (/v1/), at monitor 1920 and iPhone 402, a busy session's spinner stays the
// same element across sidebar redraws over ~1 s, its rotation keeps running (currentTime only grows), and its row is the
// same element with the same content.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { startFakeHub } from "../../helpers/ui-net.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-spin-"));
process.env.STATE_EVENTS = join(dir, "events");
const { emit } = await import("../../../state/index.ts");
emit("session", "S-busy", "started", { fields: { pid: process.pid, cwd: "/w/tools/phi", name: "busy-one" } });
emit("session", "S-busy", "busy");
const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");

const token = "r".repeat(32), browser = useBrowser();
let v2Hub, v2Base, v1Hub;
test.before(async () => {
	v2Hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") });
	v2Base = `http://127.0.0.1:${v2Hub.port}`;
	v1Hub = await startFakeHub(remoteAppHtml);
});
test.after(async () => { await fetch(`${v2Base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await v2Hub.close(); await v1Hub.close(); });

const PAGES = {
	v2: { url: () => `${v2Base}/v2/#token=${token}`, spin: '#rows .row[data-id="S-busy"] .badge.spin', row: el => el.closest(".row"), redraw: "sideRender()",
		ready: () => document.body.dataset.ready === "1" && document.querySelector('#rows .row[data-id="S-busy"] .badge.spin') },
	// The fake hub's fixture has busy sessions "ask" and "empty".
	v1: { url: () => `${v1Hub.base}/#token=${token}`, spin: '#sessions .row[data-id="empty"] .state.working svg', row: el => el.closest(".row-wrap"), redraw: "renderList()",
		ready: () => document.querySelector('#sessions .row[data-id="empty"] .state.working svg') },
};
for (const [name, P] of Object.entries(PAGES)) for (const [layout, viewport] of [["monitor", { width: 1920, height: 1080 }], ["iPhone", { width: 402, height: 874 }]]) {
	test(`${name} ${layout} ${viewport.width}: the busy ring keeps turning across sidebar redraws`, async t => {
		const page = await newPage(t, { viewport, colorScheme: "dark" }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		if (name === "v1") await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(P.url());
		await page.waitForFunction(P.ready, null, { timeout: 20000 });
		// Hold the spinner and its row, then redraw the list five times over ~1 s (plus the page's own poll / stream ticks).
		const got = await page.evaluate(async ([sel, rowFn, redraw]) => {
			const rowOf = eval(rowFn), el = document.querySelector(sel), row = rowOf(el), html = row.outerHTML;
			const time = () => Number(el.getAnimations()[0]?.currentTime ?? -1), times = [time()];
			for (let i = 0; i < 5; i++) {
				const t0 = performance.now(); while (performance.now() - t0 < 200) await new Promise(r => requestAnimationFrame(r));
				eval(redraw); times.push(time());
			}
			const now = document.querySelector(sel);
			return { same: now === el, rowSame: rowOf(now) === row, htmlSame: rowOf(now).outerHTML === html, times, connected: el.isConnected };
		}, [P.spin, P.row.toString(), P.redraw]);
		assert.ok(got.connected && got.same, "the spinner is the same element after the redraws");
		assert.ok(got.rowSame && got.htmlSame, "the busy row is the same element with the same content");
		assert.ok(got.times[0] >= 0, "the spinner is animated");
		for (let i = 1; i < got.times.length; i++) assert.ok(got.times[i] > got.times[i - 1], `the rotation never restarts: ${got.times.join(", ")}`);
		assert.deepEqual(errors, []);
	});
}
