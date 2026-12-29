// @area chat @speed pr
// brook 2026-12-29 ("see orca's /side, i want that"): "/side <question>" opens "at once: on wide layouts in the existing split beside
// the main chat, focused so he can keep asking; on iPhone it is shown, and one tap brings the main chat back. While its Pi starts, the
// question is already visible. /side alone opens it empty with the cursor in it. Never lose another pane's draft. Closing it brings the
// main chat back to full width. A new, empty chat, or a session whose Pi is not connected: a plain sentence says why, the draft stays."
import '../../../../helpers/hermetic.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { groupsHub } from "../../../../../plugins/remote/hub/groups.ts";
import { startRemoteHub } from "../../../../../plugins/remote/hub/remote-hub.ts";

const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, shots = "/tmp/phi-scratch";
const layouts = [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]];
const COMMANDS = [{ name: "side", description: "Ask beside this chat" }, { name: "btw", description: "Ask beside this chat" }];
const HISTORY = [{ id: "1-0", role: "user", text: "fix the login page" }, { id: "2-1", role: "assistant", text: "The bug is in auth.ts.", html: "<p>The bug is in auth.ts.</p>" }];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let browser; test.before(async () => { browser = await chromium.launch(); mkdirSync(shots, { recursive: true }); }); test.after(() => browser.close());

async function rig(t, [layout, viewport], { init } = {}) {
	const hub = await startRemoteHub({ token, port: 0, plugins: [groupsHub({ tickMs: 40 })] }), base = `http://127.0.0.1:${hub.port}`, context = await browser.newContext({ viewport, hasTouch: layout !== "monitor" });
	t.after(async () => { await context.close(); await hub.close(); });
	const put = (id, more = {}) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: id, named: true, cwd: "/tmp/work", busy: false, commands: COMMANDS, delivered: {}, got: [], messages: HISTORY, ...more }) });
	const end = id => fetch(`${base}/agent/${id}?quit=1`, { method: "DELETE", headers });
	await put("main", { name: "Login page" }); await put("other", { name: "Other", messages: [{ id: "9-0", role: "user", text: "other chat" }] });
	context.setDefaultTimeout(8000); const page = await context.newPage(), errors = [], commands = [], prompts = [];
	page.on("pageerror", e => errors.push(e.message));
	// The Pi's half: a command is taken here, and what it starts is put() by the test.
	await page.route("**/api/sessions/*/command", async route => { commands.push({ url: route.request().url(), text: route.request().postDataJSON().text }); await route.fulfill({ status: 200, contentType: "application/json", body: "{}" }); });
	page.on("request", q => { if (/\/prompt$/.test(new URL(q.url()).pathname)) prompts.push({ url: q.url(), ...q.postDataJSON() }); });
	await page.addInitScript(() => { localStorage.phiRemoteSession ??= "main"; }); if (init) await page.addInitScript(init);
	await page.goto(`${base}/#token=${token}`); await page.locator("#messages").getByText("fix the login page").waitFor(); await page.waitForFunction(() => sessions.length === 2 && current?.commands && liveOk);
	const send = async text => { await page.locator("#input").fill(text); if (layout === "iPhone") await page.locator("#send").click(); else await page.locator("#input").press(layout === "iPad" ? "Meta+Enter" : "Enter"); };
	const see = () => page.evaluate(() => ({ active, box: $("input").value, focus: document.activeElement.id, split: wsState.split && [wsState.split.a, wsState.split.b, wsState.split.focus], pending: [...document.querySelectorAll("#messages .msg.pending .bubble")].map(b => b.textContent), note: $("composerStatus").hidden ? "" : $("composerStatus").textContent, back: !$("sideBack").hidden, width: $("chat").getBoundingClientRect().width }));
	const settled = () => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== "running" || a.effect.getTiming().iterations === Infinity));
	const shot = async name => { await settled(); await page.screenshot({ path: `${shots}/side-${layout}-${name}.png` }); };
	return { page, put, end, send, see, shot, errors, commands, prompts, wide: layout !== "iPhone" };
}

for (const l of layouts) {
	test(`${l[0]}: the question beside the chat at once; more can be asked; closing brings the main chat back`, async t => {
		const r = await rig(t, l), { page } = r, full = (await r.see()).width;
		await r.put("main", { name: "Login page", busy: true, messages: [...HISTORY, { id: "3-2", role: "assistant", text: "half an ans" }] }); await page.waitForFunction(() => current.busy);
		await r.send("/side what does auth.ts do?");
		const now = await r.see(), id = now.active; assert.match(id, /^[0-9a-f-]{36}$/);
		assert.deepEqual([now.pending, now.box, now.back], [["what does auth.ts do?"], "", !r.wide]);
		assert.deepEqual(now.split, r.wide ? ["main", id, "b"] : null); if (r.wide) { assert.equal(now.focus, "input"); assert.match(await page.locator("#wsTabs").textContent(), /what does auth.ts do/, "its name, before it is in the list"); }
		assert.equal(await page.locator("#messages").getByText("The bug is in auth.ts.").count(), 1, "the chat so far is there"); assert.equal(await page.locator("#messages").getByText("half an ans").count(), 0);
		await page.waitForFunction(() => sessionsLoaded); await r.shot("starting");
		assert.deepEqual(r.commands.map(c => [new URL(c.url).pathname, c.text]), [["/api/sessions/main/command", `/side ${id} what does auth.ts do?`]]);
		// Asked again before its Pi is up: it waits for it, and goes to the side chat only.
		await r.send("and session.ts?"); await page.waitForFunction(() => outboxRead().length === 1);
		await r.put(id, { name: "what does auth.ts do?", parent: "main", busy: true, got: [id], delivered: { [id]: 5 }, messages: [...HISTORY, { id: "5-2", role: "user", text: "what does auth.ts do?" }, { id: "6-3", role: "assistant", text: "It checks the token.", html: "<p>It checks the token.</p>" }] });
		await page.locator("#messages").getByText("It checks the token.").waitFor(); await page.waitForFunction(() => !outboxRead().length);
		assert.equal(await page.locator("#messages").getByText("what does auth.ts do?").count(), 1, "the question once");
		assert.ok(r.prompts.every(p => new URL(p.url).pathname === `/api/sessions/${id}/prompt` && p.text === "and session.ts?")); assert.equal(new Set(r.prompts.map(p => p.cid)).size, 1);
		// In the list under its parent, by its name.
		await page.waitForFunction(id => { const r = [...document.querySelectorAll("#sessions .row-wrap")], i = r.findIndex(x => x.dataset.key === "tab:" + id); return r[i]?.classList.contains("child") && r[i - 1]?.dataset.key === "tab:main" && /what does auth.ts do/.test(r[i].textContent); }, id); await r.shot("answered");
		// The main chat goes on beside it, and is seen to.
		await r.put("main", { name: "Login page", messages: [...HISTORY, { id: "3-2", role: "assistant", text: "Fixed and tested." }] }); if (r.wide) await page.locator("#wsOtherPane").getByText("Fixed and tested.").waitFor();
		if (!r.wide) { await page.locator("#sideBack").click(); await page.waitForFunction(() => active === "main"); assert.equal((await r.see()).back, false); await r.shot("back"); await page.evaluate(id => open(id), id); assert.equal((await r.see()).back, true); }
		await r.end(id); await page.waitForFunction(() => active === "main" && !wsState.split);
		assert.equal((await r.see()).width, full, "full width again"); assert.deepEqual(r.errors, []);
	});

	test(`${l[0]}: /side alone is empty with the cursor in it; a failed start gives every word back`, async t => {
		const r = await rig(t, l, { init: () => { window.__phiStartMs = 1500; } }), { page } = r;
		await r.send("/btw"); const now = await r.see();
		assert.deepEqual([now.pending, now.box, now.focus], [[], "", "input"]); assert.match(r.commands[0].text, /^\/side [0-9a-f-]{36}$/);
		await r.put(now.active, { name: "Side chat", parent: "main" }); await page.waitForFunction(() => !current.starting);
		if (r.wide) await page.evaluate(() => wsClosePane()); else await page.locator("#sideBack").click(); await page.waitForFunction(() => active === "main");
		await r.send("/side lost?"); await page.locator("#input").focus(); await page.keyboard.type("typed after it");
		await page.locator("#composerStatus").getByText("did not start").waitFor(); const after = await r.see();
		assert.deepEqual([after.active, after.split, after.pending], ["main", null, []]); assert.equal(after.box, "/side lost?\n\ntyped after it");
		await r.shot("failed"); assert.deepEqual(r.errors, []);
	});

	test(`${l[0]}: why it cannot, in a sentence; the text stays and nothing is sent`, async t => {
		const r = await rig(t, l), { page } = r;
		const refused = async (why, text = "/side why?") => { await r.send(text); const s = await r.see(); assert.match(s.note, why); assert.equal(s.box, text); assert.equal(s.split, null); };
		await r.put("main", { messages: [] }); await page.waitForFunction(() => !current.messages.length); await refused(/still empty/); await r.shot("refused");
		await r.put("main", { commands: [] }); await page.waitForFunction(() => !current.commands.length); await refused(/does not know \/side yet/);
		await r.put("main"); await page.waitForFunction(() => current.commands.length); await page.evaluate(() => { sessions.find(s => s.id === "main").stale = true; }); await refused(/not connected/);
		await page.evaluate(() => { delete sessions.find(s => s.id === "main").stale; }); await page.locator("#file").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG }); await page.locator(".att-th").waitFor();
		const label = (await r.see()).box.trim(); await refused(/text only/, `/side why? ${label}`); assert.equal(await page.locator(".att-th").count(), 1);
		await page.locator("#input").fill(""); await page.evaluate(() => newSession()); await refused(/still empty/);
		assert.deepEqual([r.commands, r.prompts, r.errors], [[], [], []]);
	});
}

for (const l of layouts.slice(1)) test(`${l[0]}: in a split it takes the other pane, whose draft is kept`, async t => {
	const r = await rig(t, l), { page } = r;
	await page.evaluate(() => wsSplit()); await page.evaluate(() => open("other")); await page.locator("#messages").getByText("other chat").waitFor();
	await page.locator("#input").fill("a draft for other"); await page.evaluate(() => wsFocusPane("a")); await page.waitForFunction(() => active === "main" && $("input").value === "");
	await r.send("/side what now?"); const s = await r.see(); assert.deepEqual([s.split[0], s.split[2], s.pending, s.box], ["main", "b", ["what now?"], ""]);
	await page.evaluate(() => open("other")); assert.equal((await r.see()).box, "a draft for other");
	// The same chat in both panes, each with its own draft: the main chat keeps the one it had in the other pane.
	await page.evaluate(() => { wsFocusPane("a"); wsClosePane(); }); await page.evaluate(() => open("main")); await page.evaluate(() => { if (wsState.split) wsClosePane(); }); await page.evaluate(() => open("main")); await page.evaluate(() => wsSplit());
	await page.locator("#input").fill("second draft for main"); await page.evaluate(() => wsFocusPane("a"));
	await r.send("/side again?"); assert.deepEqual((await r.see()).pending, ["again?"]);
	await page.evaluate(() => wsFocusPane("a")); await page.waitForFunction(() => active === "main"); assert.equal((await r.see()).box, "second draft for main"); assert.deepEqual(r.errors, []);
});
// An open that ends late, after he went back, once emptied the box he was in (CI 2026-12-30).
test("a pane that opens slowly does not write into the pane he went back to", async t => {
	const r = await rig(t, layouts[2]), { page } = r;
	await page.evaluate(() => { wsSplit(); return open("other"); }); await page.evaluate(() => wsFocusPane("a")); await page.waitForFunction(() => active === "main");
	await page.locator("#input").fill("my draft");
	await page.evaluate(async () => { const now = open; let end; open = id => now(id).then(() => new Promise(go => { end = go; })); wsFocusPane("b"); while (!end) await new Promise(go => setTimeout(go, 20)); open = now; wsFocusPane("a"); window.endSlow = end; });
	await page.waitForFunction(() => active === "main" && $("input").value === "my draft"); await page.evaluate(() => { endSlow(); return new Promise(go => setTimeout(go, 100)); });
	assert.equal((await r.see()).box, "my draft"); assert.deepEqual(r.errors, []);
});
