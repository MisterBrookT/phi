// @area ui-phone @speed pr
// iPhone: the keyboard can put the just-sent text back in the box (predictive text / dictation ends after the
// tap clears it). A second tap then sent it twice. The box clears at once, Send is locked while sending, and the
// same text re-tapped while its send is in flight or just acknowledged is not sent again.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`double tap and keyboard re-insert send once (${layout})`, async t => {
		const token = "d".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "work", named: true, cwd: "/tmp", busy: false, messages: [{ id: "m", role: "user", text: "go" }] }) });
		const page = await browser.newPage({ viewport, hasTouch: true });
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.route("**/prompt", async r => { await new Promise(x => setTimeout(x, 800)); await r.continue(); });
		await page.goto(`${base}/#token=${token}`);
		await page.getByText("go", { exact: true }).waitFor();
		const text = "No, I prefer chatting here";
		await page.fill("#input", text);
		await page.evaluate(() => document.querySelector("#form").requestSubmit());
		assert.equal(await page.inputValue("#input"), "", "box clears on the tap");
		assert.equal(await page.locator("#send").isDisabled(), true, "Send locked while sending");
		// The keyboard puts the text back (compositionend), and brook taps again.
		await page.evaluate(v => { const i = document.querySelector("#input"); i.value = v; i.dispatchEvent(new Event("input")); }, text);
		await page.waitForTimeout(50);
		assert.equal(await page.inputValue("#input"), "", "re-inserted copy of the sent text is dropped");
		await page.evaluate(() => document.querySelector("#form").requestSubmit());
		await page.waitForTimeout(1500);
		// After the ack, a keyboard re-insert + tap still must not resend.
		await page.evaluate(v => { const i = document.querySelector("#input"); i.value = v; i.dispatchEvent(new Event("input")); document.querySelector("#form").requestSubmit(); }, text);
		await page.waitForTimeout(1200);
		const got = await fetch(`${base}/agent/s1/next`, { headers: h }).then(r => r.json());
		assert.deepEqual(got.prompts.map(p => p.text ?? p), [text], "queued once");
	});
}
