// @area ui-phone @speed pr
// brook 11-09 20:05 (live iPad shot): the sidebar still showed "Thinking..." next to the spinner on the phi session; he wants
// symbols only (f958533). With a busy session and a live line (the hub sends `live: "Thinking..."`), the session row in the
// sidebar (iPad, always shown) and in the drawer (iPhone) shows the spinner symbol and no live text, and so does the 4u row.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

for (const [layout, viewport] of [["iPad", { width: 1180, height: 820 }], ["iPhone", { width: 390, height: 844 }]]) {
	test(`sidebar row is symbol only while busy with a live line (${layout} ${viewport.width})`, async t => {
		const token = "y".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
		const put = (id, b) => fetch(`${base}/agent/${id}`, { method: "PUT", headers: h, body: JSON.stringify({ cwd: "/tmp/phi", named: true, ...b }) });
		await put("s1", { name: "phi", busy: true, streaming: "half", messages: [{ id: "u", role: "user", text: "symbol fixture" }] });
		await put("phi-foryou", { name: "4u", busy: true, messages: [{ id: "a", role: "assistant", text: "4u reply" }] });
		const list = await (await fetch(`${base}/api/sessions`, { headers: h })).json();
		const s1 = (Array.isArray(list) ? list : list.sessions).find(s => s.id === "s1");
		assert.match(String(s1.live || ""), /Thinking/, "fixture: the hub does send a live line");
		const page = await (await browser.newContext({ viewport, hasTouch: true })).newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`); await page.getByText("symbol fixture").waitFor();
		if (layout === "iPhone") await page.evaluate(() => document.body.classList.add("open"));
		await page.locator('#sessions .row[data-id="s1"] .state.working').waitFor();
		const rows = await page.evaluate(() => [document.querySelector('#sessions .row[data-id="s1"]'), document.querySelector("#sessions .row[data-id=phi-foryou]")].map(r => ({ text: r.innerText.replace(/\s+/g, " ").trim(), symbols: r.querySelectorAll(".state.working svg").length, live: r.querySelectorAll(".row-live").length })));
		assert.equal(rows[0].text, layout === "iPhone" ? "phi /tmp/phi" : "phi", `phi row: name only, on the iPhone also its path (12-27), got "${rows[0].text}"`);
		assert.equal(rows[0].symbols, 1, "phi row: one spinner symbol");
		assert.equal(rows[0].live, 0, "no live-text span");
		assert.doesNotMatch(rows[1].text, /Thinking|Working|…|\.\.\./, `4u row: "${rows[1].text}"`);
		assert.equal(rows[1].symbols, 1, "4u row: one spinner symbol");
	});
}
