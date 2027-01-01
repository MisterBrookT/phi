// @area ui-phone @speed pr
// @passes-on-base 2027-01-02 cases taken over from phi's add-on, which tested phi's page; the page itself did not change
// brook 11-09 (via 4u): "resume after an app switch must keep the last page (no blank page with 'Reconnecting...')".
// iPadOS may freeze the page (stream drops) or discard it (full reload while the Mac is slow to answer).
// Either way the last page stays on screen: the chat, the 4u rows, the subagent lines.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

for (const [layout, viewport] of [["iPhone", { width: 390, height: 844 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`resume after an app switch (${layout}): the last page stays, never a blank 'Reconnecting' page`, async t => {
		const { chromium } = await import("playwright");
		const d = mkdtempSync(join(tmpdir(), "resume-")), token = "r".repeat(32);
		const hub = await startRemoteHub({ token, port: 0, home: d });
		const browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close().catch(() => {}); });
		const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
		const big = Array.from({ length: 80 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? "assistant" : "user", text: `message ${i} ` + "long text ".repeat(400) }));
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "Work", named: true, cwd: d, busy: false, messages: big, screen: [{ kind: "subagents", subagents: [{ agent: "worker", task: "split core", model: "opus 5.5", running: true, startedAt: Date.now() }] }] }) });
		const ctx = await browser.newContext({ viewport, hasTouch: layout !== "monitor" }), page = await ctx.newPage();
		await page.addInitScript(() => { localStorage.phiWs = JSON.stringify({ insp: true }); /* brook 11-26: these rows live in the inspector now */ localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`);
		await page.getByText("message 79").waitFor();
		await page.waitForTimeout(1500); // the page saves its last view after 1 s
		// App switch: hidden, the Mac stops answering, back to visible.
		await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
		await ctx.route("**/api/**", r => new Promise(() => {})); // the Mac hangs
		await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: false, configurable: true }); Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
		await page.waitForTimeout(800);
		assert.ok(await page.getByText("message 79").isVisible(), "frozen and back: the page is still there");
		// Discarded: iPadOS reloads the page while the Mac is still unreachable.
		await page.reload({ waitUntil: "domcontentloaded" });
		await page.getByText("message 79").waitFor({ timeout: 4000 });
		assert.equal(await page.locator("#helpers .sa-row").count(), 1, "the subagent line comes back too");
		await page.screenshot({ path: `.shots/resume-${layout}.png` });
	});
}

// brook 11-09, iPad screenshot ("sometimes the looking becomes this, very weird"): after an app switch the app was squeezed to the top and
// the sidebar cut off: the space kept for the keyboard was still there. And what the Mac did meanwhile must show once the link is back.
test("back from an app switch with the keyboard open (iPad): the app fills the screen, and the Mac's newer state arrives", async t => {
	const { chromium } = await import("playwright");
	const token = "q".repeat(32), hub = await startRemoteHub({ token, port: 0, home: mkdtempSync(join(tmpdir(), "resume2-")) }), browser = await chromium.launch();
	t.after(async () => { await browser.close(); await hub.close().catch(() => {}); });
	const base = `http://127.0.0.1:${hub.port}`, helper = n => ({ agent: "worker", task: `part ${n}`, running: true, startedAt: Date.now() });
	const put = n => fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "Work", named: true, cwd: "/tmp", busy: false, messages: [{ id: "m", role: "assistant", text: "Morning brook" }], screen: [{ kind: "subagents", subagents: Array.from({ length: n }, (_, i) => helper(i)) }] }) });
	await put(1);
	const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true }), page = await ctx.newPage(), rows = page.locator("#helpers .sa-row");
	await page.addInitScript(() => { localStorage.phiWs = JSON.stringify({ insp: true }); localStorage.phiRemoteSession = "s1"; });
	await page.goto(`${base}/#token=${token}`); await page.getByText("Morning brook").waitFor(); await rows.first().waitFor();
	const show = on => page.evaluate(on => { Object.defineProperty(document, "hidden", { value: !on, configurable: true }); Object.defineProperty(document, "visibilityState", { value: on ? "visible" : "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, on);
	await page.evaluate(() => document.documentElement.style.setProperty("--keyboard-offset", "700px"));
	await show(false); await ctx.setOffline(true); await put(2); await show(true);
	await page.waitForFunction(() => document.querySelector(".app").getBoundingClientRect().height > 800, null, { timeout: 3000 });
	assert.ok(await page.evaluate(() => document.querySelector("aside.list").getBoundingClientRect().height) > 800, "the sidebar is not cut off"); assert.ok(await page.getByText("Morning brook").isVisible(), "the chat stays while the link is down");
	await ctx.setOffline(false); await show(false); await show(true);
	await rows.nth(1).waitFor({ timeout: 8000 }); assert.equal(await rows.count(), 2);
});
