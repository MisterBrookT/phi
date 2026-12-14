// @area chat @speed pr
// @passes-on-base repo split (2026-12-11): the Mac TUI case moved to phi-personal; the phone cases are unchanged
// brook 11-11 (via 4u): "show a quiet 'queue N' count in the row above the input (Mac TUI and phone), only when N>0."
// Phone: the hub page at iPhone 402 and iPad 1180, fed the Mac's screen model. brook 2026-12-11: the Mac TUI case moved to
// phi-personal with the footer plugin that draws the row.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { startRemoteHub } from "../../plugins/remote/hub/remote-hub.ts";
import { screenRows, statusPart } from "../../plugins/core/screen-state.ts";
mkdirSync(".shots", { recursive: true });


for (const [layout, viewport] of [["402", { width: 402, height: 874 }], ["1180", { width: 1180, height: 820 }]]) {
	test(`phone row above the input shows 'queue 2' (${layout}), nothing at 0`, async t => {
		const token = "q".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
		const put = s => fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "work", named: true, cwd: "/tmp", messages: [{ id: "m", role: "user", text: "go" }], screen: screenRows({ status: statusPart(s) }), footer: { notices: "talk mode", ...(s ? { status: s } : {}) }, busy: false }) });
		await put("queue 2");
		const page = await browser.newPage({ viewport, hasTouch: true });
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`);
		await page.getByText("go", { exact: true }).waitFor();
		await page.waitForFunction(() => [...document.querySelectorAll("#wsStrip button")].some(b => b.textContent === "queue 2")); // brook 12-03: the one strip
		await page.screenshot({ path: `.shots/talkq-${layout}.png` });
		await put("");
		await page.waitForFunction(() => document.getElementById("wsStrip").hidden);
		assert.equal(await page.evaluate(() => document.getElementById("phoneWaits").getBoundingClientRect().height), 0, "N=0: no row");
	});
}
