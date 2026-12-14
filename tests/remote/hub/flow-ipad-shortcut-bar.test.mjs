// @area ui-phone @speed pr
// brook 2026-11-23 (iPad screenshot): with a hardware keyboard, iPadOS shows only a small floating shortcut bar (A, up,
// down). It shrinks the visual viewport by ~60px, and the page lifted the composer for it, leaving an empty band under the
// input; it showed more often after a session switch (each refocus re-measured). The bar floats over the page: an offset
// under 160px (the same line hardwareKeyboard uses) leaves no room; a real on-screen keyboard still lifts the composer.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`keyboard offset (${layout}): a small floating bar leaves no band; a real keyboard lifts the composer`, async t => {
		const { chromium } = await import("playwright");
		const d = mkdtempSync(join(tmpdir(), "kbd-")), token = "k".repeat(32);
		const hub = await startRemoteHub({ token, port: 0, home: d }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close().catch(() => {}); });
		const base = `http://127.0.0.1:${hub.port}`;
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "w", named: true, cwd: d, busy: false, messages: [{ id: "m", role: "user", text: "hello" }] }) });
		const page = await browser.newPage({ viewport, hasTouch: layout !== "monitor" });
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`);
		await page.getByText("hello", { exact: true }).waitFor();
		await page.focus("#input");
		const offsetFor = async shrink => page.evaluate(h => {
			const vv = window.visualViewport;
			Object.defineProperty(vv, "height", { value: innerHeight - h, configurable: true });
			Object.defineProperty(vv, "offsetTop", { value: 0, configurable: true });
			Object.defineProperty(document, "hasFocus", { value: () => true, configurable: true });
			vv.dispatchEvent(new Event("resize"));
			return getComputedStyle(document.documentElement).getPropertyValue("--keyboard-offset").trim();
		}, shrink);
		assert.equal(await offsetFor(60), "0px", "floating shortcut bar: no band");
		assert.equal(await offsetFor(320), "320px", "on-screen keyboard: composer lifts");
	});
}
