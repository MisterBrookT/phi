// @area ui-phone @speed pr
// @passes-on-base 12-20 insp-overlay: only adds an explicit inspector open (below 1000 px a saved insp:true no longer opens it); the base opens it from the saved state, so it passes there too
// brook 11-17, simplification step 5: "one renderer for Mac and phone: the hub sends the text once and both screens draw it".
// The Mac builds the final row text (helper line + glyph, status row, todo "(after …)", footer slots) in
// plugins/core/screen-state.ts and ships it in the snapshot; the phone draws exactly those strings and derives none:
// odd text the Mac could never build still shows verbatim, and fields the phone used to fall back on (an old
// `pinned` list, context tokens, a status equal to the working line) add nothing. One case per layout.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const screen = [
	{ kind: "status", status: { text: "STATUS-Z", kind: "other", spin: false } },
	{ kind: "todo", todo: { done: 0, total: 2, now: "NOW-X", items: [{ id: "1", text: "a", status: "active" }, { id: "2", text: "b", status: "pending", dependsOn: ["1"], after: " (AFTER-Q)" }] } },
	{ kind: "subagents", subagents: [{ agent: "ignored", task: "ignored", startedAt: 0, running: false, line: "LINE-A  task-b  dim-c", glyph: "G", stale: true }] },
	{ kind: "working", working: { text: "STATUS-Z-not", place: {} } },
];
const footer = { metrics: "METRICS-M", notices: "NOTICE-N", right: "RIGHT-R" };

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`phone (${layout}) draws exactly the Mac-built parts, nothing re-derived`, async t => {
		const token = "g".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "w", named: true, cwd: "/tmp", busy: true,
			pinned: [{ title: "Other", short: "OTHER-PIN", url: "https://o", kind: "link" }], context: { tokens: 5000, window: 200000 },
			messages: [{ id: "m", role: "user", text: "go" }], screen, footer }) });
		const page = await browser.newPage({ viewport, hasTouch: true });
		await page.addInitScript(() => { localStorage.phiWs = JSON.stringify({ insp: true }); /* brook 11-26: these rows live in the inspector now */ localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`);
		/* brook 12-20: below 1000 px a saved insp:true no longer opens the overlay on load; open it as the user would. */
		await page.waitForFunction(() => typeof ws === "object"); await page.evaluate(() => ws.toggleInspector(true));
		await page.waitForSelector("#helpers .sa-row");
		const sa = page.locator("#helpers .sa-row");
		assert.equal((await sa.textContent()).replace(/\s+/g, " ").trim(), "G LINE-A task-b dim-c");
		assert.equal(await sa.locator("b").textContent(), "LINE-A");
		assert.equal(await sa.locator(".sa-dim").textContent(), "dim-c");
		assert.match(await sa.getAttribute("class"), /stale/);
		assert.equal(await page.locator('#wsStrip [data-insp-go="waits"]').textContent(), "STATUS-Z", "brook 12-03: the status rides the one strip");
		const f = page.locator("#piFooter");
		assert.equal(await page.locator("#todoNow").textContent(), "NOW-X");
		await page.locator("#todoBar summary").click();
		assert.deepEqual(await page.locator("#todoList li").allTextContents(), ["1a", "2b (AFTER-Q)"]);
		assert.equal(await f.locator(".pf-pin, .pf-state").count(), 0, "no pins or state slot (brook 11-24)");
		// The notices sit beside the counts, not inside them: the counts truncate, the notices (the evening moon) stay.
		assert.equal(await f.locator(".pf-stat").textContent(), "METRICS-M");
		assert.equal(await f.locator(".pf-notices").textContent(), "NOTICE-N");
		assert.equal((await f.locator(".pf-model").textContent()).trim(), "RIGHT-R");
		assert.ok(!/OTHER-PIN|tokens|5k/.test(await f.innerText()), "no phone fallbacks");
	});
}
