// @area ui-phone @speed pr
// brook 11-25: "On iPad, the phd session opens to a blank pane, while 4u loads fine."
// Root cause (phone-link.log): phd's open request timed out over the relay (62 timeouts, 50 in one minute while phd
// was busy). open() only logged the error, so the pane stayed blank for good, and every session patch the page
// could not apply fired yet another open, piling requests onto a link that was already slow.
// Rule: one open request per session at a time, and a failed open tries again until the chat is painted.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

test("iPad 1180: a session whose open request fails paints once the Mac answers, with one request in flight at a time", async t => {
	const { chromium } = await import("playwright");
	const d = mkdtempSync(join(tmpdir(), "openblank-")), token = "o".repeat(32);
	const hub = await startRemoteHub({ token, port: 0, home: d });
	const browser = await chromium.launch();
	t.after(async () => { await browser.close(); await hub.close().catch(() => {}); });
	const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
	const msgs = n => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? "assistant" : "user", text: `phd message ${i}` }));
	await fetch(`${base}/agent/phd`, { method: "PUT", headers: h, body: JSON.stringify({ name: "phd", named: true, cwd: d, busy: true, messages: msgs(40) }) });
	const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true }), page = await ctx.newPage();
	let fails = 3, inFlight = 0, maxInFlight = 0;
	await ctx.route("**/api/sessions/phd?**", async r => {
		if (r.request().url().includes("before=")) return r.continue(); // earlier messages, once it is painted: not an open
		inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
		await new Promise(res => setTimeout(res, 300));
		inFlight--;
		if (fails-- > 0) return r.fulfill({ status: 504, contentType: "application/json", body: JSON.stringify({ error: "Mac did not respond" }) });
		return r.continue();
	});
	await page.addInitScript(() => { localStorage.phiRemoteSession = "phd"; });
	await page.goto(`${base}/#token=${token}`);
	// The busy Mac keeps pushing patches while the open is failing.
	for (let i = 41; i < 46; i++) await fetch(`${base}/agent/phd`, { method: "PUT", headers: h, body: JSON.stringify({ name: "phd", named: true, cwd: d, busy: true, messages: msgs(i) }) });
	await page.getByText("phd message 44").waitFor({ timeout: 15000 });
	assert.ok(maxInFlight <= 1, `one open request at a time, saw ${maxInFlight}`);
});
