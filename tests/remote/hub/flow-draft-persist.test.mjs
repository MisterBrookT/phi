// @area ui-phone @speed pr
// brook 11-02: the phone's input box emptied after a reload, reconnect or re-render. The draft is kept per session and
// comes back (with the caret) after a reload, a reconnect, 20 snapshots and switching sessions; only a confirmed send clears it.
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

for (const [label, width] of [["iPhone", 402], ["iPad", 1180]]) test(`draft survives reload, reconnect, snapshots and switches; send clears it (${label} ${width}px)`, async t => {
	const tk = "d".repeat(32), hub = await startRemoteHub({ token: tk, port: 0 }), browser = await chromium.launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const base = `http://127.0.0.1:${hub.port}`, prompts = [];
	const put = (id, n) => fetch(`${base}/agent/${id}`, { method: "PUT", headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" }, body: JSON.stringify({ name: id, cwd: "/tmp", messages: [{ id: "a", role: "assistant", text: `reply ${n}` }] }) });
	await put("s1", 0); await put("s2", 0);
	const page = await browser.newPage({ viewport: { width, height: 860 } });
	await page.addInitScript(() => { if (!sessionStorage.started) { sessionStorage.started = 1; localStorage.phiRemoteSession = "s1"; } });
	await page.goto(`${base}/#token=${tk}`);
	await page.waitForSelector("#messages .msg");
	const draft = "half a thought about the docs";
	await page.click("#input"); await page.keyboard.type(draft);
	await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft");
	const state = () => page.evaluate(() => ({ v: document.querySelector("#input").value, c: document.querySelector("#input").selectionStart }));
	const want = { v: draft, c: draft.length - 2 };
	// Wait for the box to hold what it should (brook 2026-11-22: no fixed waits), then assert.
	const shows = (v, c) => page.waitForFunction(([v, c]) => { const i = document.querySelector("#input"); return i.value === v && (c == null || i.selectionStart === c); }, [v, c ?? null]).catch(() => {});
	await page.reload(); await page.waitForSelector("#messages .msg"); await shows(want.v, want.c);
	assert.deepEqual(await state(), want, "after reload");
	await page.evaluate(() => connect()); await page.waitForSelector("#messages .msg"); await shows(want.v, want.c);
	assert.deepEqual(await state(), want, "after reconnect");
	await page.focus("#input");
	for (let i = 1; i <= 20; i++) await put("s1", i);
	await page.waitForFunction(() => document.querySelector("#messages").textContent.includes("reply 20"));
	assert.equal((await state()).v, draft, "after 20 snapshots");
	// Switch to s2 and back: s2 has its own (empty) box, s1's draft returns.
	await page.evaluate(() => open("s2")); await shows("");
	assert.equal((await state()).v, "", "s2 starts empty");
	await page.fill("#input", "other");
	await page.evaluate(() => open("s1")); await shows(want.v, want.c);
	assert.deepEqual(await state(), want, "s1 draft and caret back");
	await page.evaluate(() => open("s2")); await shows("other");
	assert.equal((await state()).v, "other", "s2 kept its own");
	await page.evaluate(() => open("s1")); await shows(want.v);
	// Send clears it, also across a reload.
	await page.route("**/api/sessions/s1/prompt", r => { prompts.push(r.request().postDataJSON().text); r.fulfill({ status: 200, contentType: "application/json", body: "{}" }); });
	await page.evaluate(() => document.querySelector("#form").requestSubmit());
	await page.waitForFunction(() => !JSON.parse(localStorage.phiDrafts || "{}").s1);
	assert.deepEqual(prompts, [draft]);
	await page.reload(); await page.waitForSelector("#messages .msg"); await page.waitForTimeout(100);
	assert.equal((await state()).v, "", "sent draft does not come back");
});
