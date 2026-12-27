// @area ui-phone @speed pr
// Typing "/" in the phone composer opens the same command list Pi shows on the Mac; arrows pick, Tab/⏎ fill in,
// and a sent "/command" reaches Pi as text that Pi expands (not a plain chat message).
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const tk = "s".repeat(32);
for (const [layout, width, height] of [["iPhone", 402, 874], ["iPad", 1180, 820], ["monitor", 1920, 1080]]) {
	test(`slash menu (${layout}): lists the session's commands, filters as you type, ⏎ fills one in, sending posts it`, async t => {
		const hub = await startRemoteHub({ token: tk, port: 0 });
		const browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${tk}`, "content-type": "application/json" };
		const commands = [{ name: "new", description: "Start a new session" }, { name: "compact", description: "Manually compact" }, { name: "name", description: "Set session display name" }, { name: "skill:write", description: "Draft in brook's voice" }, { name: "rc", description: "Remote control" }];
		await fetch(`${base}/agent/s1`, { method: "PUT", headers, body: JSON.stringify({ name: "phi", cwd: "/tmp", busy: false, commands, messages: [{ id: "a", role: "user", text: "hi" }] }) });
		const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 761 });
		await page.goto(`${base}/#token=${tk}`);
		await page.waitForSelector("#messages .msg");
		await page.focus("#input");
		await page.keyboard.type("/");
		await page.waitForSelector("#mentionList.slash:not([hidden]) [data-slash]");
		assert.equal(await page.locator("#mentionList [data-slash]").count(), 5, "all commands");
		await page.keyboard.type("n");
		assert.deepEqual(await page.$$eval("#mentionList [data-slash]", bs => bs.map(b => b.dataset.slash)), ["new", "name"], "prefix matches");
		await page.keyboard.press("ArrowDown");
		await page.keyboard.press("Enter");
		assert.equal(await page.inputValue("#input"), "/name ", "⏎ fills in the picked one");
		assert.ok(await page.locator("#mentionList").isHidden());
		await page.keyboard.type("news-infra");
		await page.screenshot({ path: `/tmp/slash-${layout}.png` });
		await page.keyboard.press("Enter");
		const { prompts } = await (await fetch(`${base}/agent/s1/next`, { headers })).json();
		assert.deepEqual(prompts[0], { command: "/name news-infra" }, "sent to Pi on the command path, never as a chat message (brook 11-09)");
	});
}

// brook 12-11: "slash-command completion is weird: /discuss shows no popup, though it works in the pi terminal."
// The / list is Pi's own (prompt templates, extension commands, skills, as `pi.getCommands()` gives them) in Pi's order
// (built-ins, prompt templates, extension commands, skills), filtered by prefix then substring, uncapped;
// it also opens in a new chat, from the commands the page last saw. Tab fills in, Esc closes.
for (const [layout, width, height] of [["Mac", 1747, 891], ["iPhone", 402, 874], ["iPad", 1180, 820]]) {
	test(`slash menu (${layout}): /discuss, a skill and an extension command show up, also in a new chat`, async t => {
		const hub = await startRemoteHub({ token: tk, port: 0 });
		const browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${tk}`, "content-type": "application/json" };
		const extra = Array.from({ length: 45 }, (_, i) => ({ name: `ext${i}`, description: "filler", source: "extension" }));
		const commands = [{ name: "new" }, { name: "compact" }, { name: "reload" }, { name: "name" }, { name: "todo", description: "Plan", source: "extension" }, ...extra, { name: "discuss", description: "Plan before building", source: "prompt" }, { name: "skill:code", description: "Code", source: "skill" }];
		await fetch(`${base}/agent/s1`, { method: "PUT", headers, body: JSON.stringify({ name: "phi", cwd: "/tmp", busy: false, commands, messages: [{ id: "a", role: "user", text: "hi" }] }) });
		const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 761 });
		await page.goto(`${base}/#token=${tk}`);
		await page.waitForSelector("#messages .msg");
		const names = () => page.$$eval("#mentionList:not([hidden]) [data-slash]", bs => bs.map(b => b.dataset.slash));
		await page.focus("#input");
		await page.keyboard.type("/");
		const all = await names();
		assert.equal(all.length, commands.length, "every command, no cap");
		assert.ok(all.indexOf("discuss") < all.indexOf("todo"), "prompt templates before extension commands, as in Pi");
		for (const [q, want] of [["/disc", "discuss"], ["/skill:c", "skill:code"], ["/tod", "todo"], ["/code", "skill:code"]]) {
			await page.fill("#input", ""); await page.keyboard.type(q);
			assert.equal((await names())[0], want, `${q} offers /${want}`);
		}
		const box = await page.locator("#mentionList").boundingBox(), input = await page.locator("#input").boundingBox();
		assert.ok(box.y + box.height <= input.y && box.x >= 0 && box.x + box.width <= width && box.height <= 240, "sits above the input, inside the window");
		await page.keyboard.press("Escape");
		assert.ok(await page.locator("#mentionList").isHidden(), "Esc closes");
		await page.fill("#input", ""); await page.keyboard.type("/disc"); await page.keyboard.press("Tab");
		assert.equal(await page.inputValue("#input"), "/discuss ", "Tab fills in");
		await page.evaluate(() => newSession());
		await page.focus("#input");
		await page.keyboard.type("/disc");
		assert.deepEqual(await names(), ["discuss"], "a new chat offers the same commands");
	});
}

// brook 2026-12-20 (iPad, via tools): "on the iPad, typing / in the composer pops up nothing."
// Cause: a new chat took its / list only from commands the page had copied while / was typed in a session, so a new chat
// opened before any / showed nothing. It now uses the commands of any session the page has seen (or cached).
// iPad WebKit with touch, both orientations.
for (const [layout, width, height] of [["iPad landscape", 1180, 820], ["iPad portrait", 820, 1180]]) {
	test(`slash menu (${layout}, WebKit touch): a new chat opened before any / still lists the commands`, async t => {
		const { webkit } = await import("playwright");
		const hub = await startRemoteHub({ token: tk, port: 0 });
		const browser = await webkit.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`, headers = { authorization: `Bearer ${tk}`, "content-type": "application/json" };
		const commands = [{ name: "new" }, { name: "compact" }, { name: "discuss", source: "prompt" }];
		await fetch(`${base}/agent/s1`, { method: "PUT", headers, body: JSON.stringify({ name: "phi", cwd: "/tmp", pid: process.pid, busy: false, commands, messages: [{ id: "a", role: "user", text: "hi" }] }) });
		const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: "block" });
		const page = await ctx.newPage();
		await page.goto(`${base}/#token=${tk}`);
		await page.waitForSelector("#messages .msg");
		await page.evaluate(() => newSession());
		await page.tap("#input");
		await page.keyboard.insertText("/");
		await page.waitForSelector("#mentionList.slash:not([hidden]) [data-slash]", { timeout: 3000 });
		assert.equal(await page.locator("#mentionList [data-slash]").count(), 3, "every command of the session the page saw");
		// A reload straight into a new chat (nothing typed yet; the box is emptied, a new chat keeps its draft since 2026-12-28): the cached sessions still give the list.
		await page.locator("#input").fill("");
		await page.reload();
		await page.waitForSelector("#messages .msg");
		await page.evaluate(() => newSession());
		await page.tap("#input");
		await page.keyboard.insertText("/d");
		await page.waitForSelector("#mentionList.slash:not([hidden]) [data-slash]", { timeout: 3000 });
		assert.deepEqual(await page.$$eval("#mentionList [data-slash]", bs => bs.map(b => b.dataset.slash)), ["discuss"]);
	});
}
