// @area ui-phone @speed pr
// iPad (WebKit): a new page build reloads the open page; the draft and caret must come back (brook 11-02).
import assert from "node:assert/strict";
import test from "node:test";
import { webkit } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { pageUpdateScript } from "../../../plugins/remote/web/remote-relay-web.ts";

test("iPad WebKit: the page reloads for a new build and the draft comes back", async t => {
	const tk = "k".repeat(32), hub = await startRemoteHub({ token: tk, port: 0 }), browser = await webkit.launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" }, body: JSON.stringify({ name: "s1", cwd: "/tmp", messages: [{ id: "a", role: "assistant", text: "hi" }] }) });
	const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true, serviceWorkers: "block" }); // headless WebKit stalls when the SW registers (see remote-soak)
	let build = "b1", loads = 0;
	page.on("load", () => loads++);
	await page.route("**/version*", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ build }) }));
	// The relay injects this script and PHI_BUILD into the served page; do the same here.
	await page.addInitScript(s => { localStorage.phiRemoteSession ||= "s1"; window.PHI_BUILD = "b1"; addEventListener("DOMContentLoaded", () => new Function(s)()); }, pageUpdateScript);
	await page.clock.install();
	await page.goto(`${base}/#token=${tk}`);
	await page.waitForSelector("#messages .msg");
	await page.click("#input"); await page.keyboard.type("draft before the deploy");
	await page.keyboard.press("ArrowLeft");
	// brook 11-17: no reload within 60 s of use; this case is the idle page (last touch long ago).
	await page.evaluate(() => { document.querySelector("#input").blur(); window.phiLastKey = 0; window.phiLastUse = 0; });
	build = "b2";
	const before = loads;
	await page.clock.runFor(31_000);  // the 30 s update check
	await page.waitForFunction(() => document.readyState === "complete");
	await page.waitForTimeout(1500);
	assert.ok(loads > before, "the page reloaded for the new build");
	build = "b1";
	await page.waitForSelector("#messages .msg");
	await page.waitForFunction(() => document.querySelector("#input").value === "draft before the deploy");
	assert.equal(await page.evaluate(() => document.querySelector("#input").selectionStart), "draft before the deploy".length - 1);
});
