// @area ui-phone @speed pr
// Temporary status (background jobs, other sessions) shows in one row just above the input on every layout,
// muted with a pulse like Working, in plain words without '·'. The footer keeps long-term info only. The row
// always reserves its line, so the chat never shifts. Thinking and the todo pill stay in the chat.
// brook 11-26: "these moved to the inspector; I don't need them here": idle job status ('3 background jobs running, next
// check ...') is shown in the inspector's Cron jobs (#inspJobNote), not above the input; a wait still rides the Thinking line.
// brook 2026-12-09 (Goal 2, flaky Linux page tests): the two debug screenshots asserted nothing and failed CI under load
// ("Page.captureScreenshot: Unable to capture screenshot", 12-09 09:38); the DOM checks are the test.
// @passes-on-base a flake fix (two screenshot calls removed); same checks
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { screenRows, statusPart, todoPart } from "../../../plugins/core/screen-state.ts";

// Inputs are the Mac-built screen model (one screen state, brook 11-09): the page draws it, never its own wait text.
const clock = t => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
const scr = (status, todos, working = false) => screenRows({ todo: todoPart(todos), status: statusPart(status, working) });

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`waits in the status row above the input, not the footer (${layout}); Thinking and todo stay in the chat`, async t => {
		const token = "w".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
		const todos = [{ id: "1", text: "Build", status: "done" }, { id: "2", text: "Deploy relay", status: "active" }];
		const put = b => fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "work", named: true, cwd: "/tmp", messages: [{ id: "m", role: "user", text: "go" }], screen: scr(b.status, todos, b.busy), footer: { status: b.status }, busy: b.busy }) });
		await put({ busy: false, status: `3 background jobs running, next check ${clock(Date.now() + 600000)}` });
		const page = await browser.newPage({ viewport, hasTouch: true });
		await page.addInitScript(() => { localStorage.phiWs = JSON.stringify({ insp: true }); /* brook 11-26: these rows live in the inspector now */ localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`);
		/* brook 12-20: below 1000 px a saved insp:true no longer opens the overlay on load; open it as the user would. */
		await page.waitForFunction(() => typeof ws === "object"); await page.evaluate(() => ws.toggleInspector(true));
		await page.getByText("go", { exact: true }).waitFor();
		// Screen model (brook 11-09): idle background jobs are the status part, drawn in the row above the input (PLACE jobs: aboveInput),
		// static text; only a wait ("Waiting on …") rides the Thinking line with its spinner.
		const row = "#inspJobNote";
		await page.waitForFunction(s => /background/.test(document.querySelector(s)?.textContent || ""), row);
		assert.match(await page.locator(row).textContent(), /^3 background jobs running, next check \d\d:\d\d$/);
		assert.equal(await page.locator("#thinking:not([hidden]) .bubble.typing").count(), 0, "no Thinking line while idle");
		assert.ok(!/background|jobs running/i.test(await page.locator("#piFooter").innerText()), "not in the footer");
		// brook 2026-12-09 (nightly red under load): the inspector shows a section one animation frame after it fills
		// (36b-inspector inspSections via requestAnimationFrame); a loaded Mac runs that frame late, so wait for it.
		await page.locator("#todoBar").waitFor({ state: "visible" });
		assert.equal(await page.locator("#phoneWaits .sr-t").textContent(), "", "nothing above the input");
		await put({ busy: false, status: `rerun 40/100, next check ${clock(Date.now() + 600000)}` });
		await page.waitForFunction(s => /40\/100/.test(document.querySelector(s)?.textContent || ""), row);
		assert.match(await page.locator(row).textContent(), /^rerun 40\/100, next check \d\d:\d\d$/);
		await put({ busy: true, status: "Waiting on news-infra" });
		// brook 12-03: the spinner keeps Pi's own text ("Thinking..."); the wait rides the one strip under the messages.
		await page.waitForFunction(() => /news-infra/.test(document.getElementById("wsStrip")?.textContent || ""));
		assert.equal((await page.locator("#thinking .tl-t").textContent()).trim(), "Thinking...");
		assert.equal(await page.locator("#phoneWaits").evaluate(e => e.classList.contains("idle")), true, "no second spinner row");
		assert.equal(await page.locator(".spin:visible").count(), 1, "one spinner");
		assert.equal(await page.locator("#messages .peer-wait-line").count(), 0);
		await put({ busy: false, status: "" });
		// Turn end while following keeps the Thinking slot blank (visibility hidden) so the chat does not slide (remote-soak, 11-09).
		await page.waitForFunction(() => { const el = document.querySelector("#thinking:not([hidden]) .bubble.typing"); return !el || getComputedStyle(document.getElementById("thinking")).visibility === "hidden"; });
		// brook 11-02: no empty gap above the input when nothing waits; the row takes no space.
		assert.equal(await page.evaluate(() => document.getElementById("phoneWaits").getBoundingClientRect().height), 0, "idle takes no space");
	});
}

// The phone footer shows the Mac FooterStatus text verbatim (metrics like cache hit rate, model and context), never its own numbers.
for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`phone footer metrics are the Mac FooterStatus text (${layout})`, async t => {
		const token = "f".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
		const metrics = "↑1.2k ↓3.4k R89k W2.0k CH 97.3%  41.2 tok/s  44.5%/200k", right = "minarabench  claude-opus-5-5 high";
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "work", named: true, cwd: "/tmp", busy: false,
			messages: [{ id: "m", role: "user", text: "go" }], context: { tokens: 89012, window: 200000, percent: 44.506 },
			model: { provider: "phi-anthropic", id: "claude-opus-5-5", name: "Opus 5.5" }, thinking: "high", footer: { metrics, right } }) });
		const page = await browser.newPage({ viewport, hasTouch: true });
		await page.addInitScript(() => { localStorage.phiWs = JSON.stringify({ insp: true }); /* brook 11-26: these rows live in the inspector now */ localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`);
		/* brook 12-20: below 1000 px a saved insp:true no longer opens the overlay on load; open it as the user would. */
		await page.waitForFunction(() => typeof ws === "object"); await page.evaluate(() => ws.toggleInspector(true));
		await page.getByText("go", { exact: true }).waitFor();
		const text = await page.locator("#piFooter").textContent();
		// brook 12-20 (one-line footer, #135): narrow widths drop stats in the TUI's order (context stays longest); the whole
		// metrics text shows where there is room.
		if (layout === "monitor") assert.ok(text.includes("CH 97.3%") && text.includes("44.5%/200k"), `Mac metrics shown: ${text}`);
		else assert.ok(!text.includes("CH 97.3%") || text.includes("44.5%/200k"), `stats drop before the context: ${text}`);
		assert.ok(text.includes(right), "Mac model text shown");
		assert.ok(!/89k tokens|\b45%/.test(text), "no phone-computed substitutes");
	});
}
