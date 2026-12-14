// @area ui-phone @speed pr
// brook 11-17 (iPad shot): "'Mac did not respond' these now in the this place, pls move it. It should maybe on right upper
// corner of our chat window... Like reconnecting... Okay?" Link errors show only in the small top-right indicator (where
// "Reconnecting…" shows), muted, never in the chat or status rows; the next successful request clears it.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`link error shows top-right like Reconnecting, not in status rows, clears on success (${layout} ${viewport.width})`, async t => {
		const token = "k".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "phi", cwd: "/tmp", busy: false, messages: [{ id: "u", role: "user", text: "link fixture" }] }) });
		const page = await (await browser.newContext({ viewport, hasTouch: layout !== "monitor" })).newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`); await page.getByText("link fixture").waitFor();
		// The relay's timeout, as relayApi rejects it; and a caller that would have put it in the status row.
		await page.evaluate(() => { const real = apiRaw; window.__fail = true; apiRaw = (p, o) => window.__fail ? Promise.reject(new Error("Mac did not respond")) : real(p, o); });
		await page.evaluate(() => api("/api/mac").catch(e => composerStatus(e.message)));
		const c = page.locator("#connection");
		await page.waitForFunction(() => document.getElementById("connection").dataset.note === "Mac did not respond");
		const box = await c.boundingBox(), chat = await page.locator("#chat").boundingBox();
		assert.ok(box && box.y < 60 && box.x + box.width > chat.x + chat.width - 40, `top-right of the chat ${JSON.stringify(box)}`);
		assert.equal(await c.innerText(), "Mac did not respond", "the note is real text (brook 12-03: Not sent shares it)");
		assert.equal(await page.locator("#composerStatus").isHidden(), true, "not in the status row");
		assert.doesNotMatch(await page.locator("#phoneWaits, #messages").allInnerTexts().then(a => a.join(" ")), /did not respond/);
		await page.screenshot({ path: `.shots/link-note-${layout}.png` });
		await page.evaluate(() => { window.__fail = false; return api("/api/links"); });
		assert.equal(await c.isVisible(), false, "cleared on the next success");
	});
}
