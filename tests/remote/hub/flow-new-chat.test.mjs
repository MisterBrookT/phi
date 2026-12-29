// @area chat @speed pr
// brook 2026-12-27 (new session page): "+ opens a page in the main area at once: What do you want to do?, the folder, the message box,
// model and thinking level under it. Typing works at once ... The message is never lost if the start fails ... Going away keeps the
// draft; no empty session is left in the list. + , its key and Open quickly lead there."
// Rules, at iPhone, iPad and monitor width: the page is there and takes keys before the Mac says anything; the folder menu has recent
// folders first, a search and the Mac's folders; the first send starts one Pi with that folder, model and level; only the session
// with the page's own id opens; a failed or silent start puts the message back with its reason and Try again.
import '../../helpers/hermetic.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const token = "n".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const MODELS = [{ id: "phi-auto/auto", name: "Auto" }, { id: "anthropic/opus", name: "Opus" }];
const layouts = [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]];
let browser; test.before(async () => { browser = await chromium.launch(); }); test.after(() => browser.close());

async function rig(t, [layout, viewport], { init, launch } = {}) {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "nc-"))), saved = join(home, "saved"); for (const d of ["alpha", "beta", "beta/deep", "saved/s"]) mkdirSync(join(home, d), { recursive: true });
	writeFileSync(join(saved, "s", "1_x.jsonl"), JSON.stringify({ type: "session", id: "x", cwd: join(home, "beta") }) + "\n");
	const launched = [], hub = await startRemoteHub({ token, port: 0, home, sessionsDir: saved, stopped: { panes: async () => [] }, launch: async (dir, session, first) => { launched.push({ dir, ...first }); await launch?.(launched.length); } });
	const base = `http://127.0.0.1:${hub.port}`, context = await browser.newContext({ viewport, hasTouch: layout !== "monitor" });
	t.after(async () => { await context.close(); await hub.close(); });
	const put = (id, more = {}) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: id, named: true, cwd: join(home, "alpha"), busy: false, model: MODELS[1], selectedModel: MODELS[0].id, models: MODELS, thinking: "low", thinkingLevels: ["off", "low", "high"], messages: [{ id: "m", role: "user", text: `old ${id}` }], ...more }) });
	await put("s1");
	context.setDefaultTimeout(6000); const page = await context.newPage(), errors = []; page.on("pageerror", e => { errors.push(e.message); t.diagnostic(e.stack); });
	await page.addInitScript(() => { localStorage.phiRemoteSession ??= "s1"; });
	if (init) await page.addInitScript(init);
	// The start at the first letter (flow-warm-start) is refused here: these rules are for the start that comes with the send.
	await page.route("**/api/launch", route => route.request().postDataJSON().warm ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"no"}' }) : route.fallback());
	await page.goto(`${base}/#token=${token}`); await page.getByText("old s1").waitFor();
	const plus = () => page.evaluate(() => document.getElementById("newSession").click());
	const send = async text => { await page.locator("#input").fill(text); if (layout === "iPhone") await page.locator("#send").click(); else await page.locator("#input").press(layout === "iPad" ? "Meta+Enter" : "Enter"); };
	const box = () => page.locator("#input").inputValue();
	return { home, hub, page, put, plus, send, box, launched, errors, folder: page.locator('[data-nc="folder"]') };
}

for (const l of layouts) {
	test(`${l[0]}: the page at once, folder menu, model and level, one Pi, its own session opens`, async t => {
		const r = await rig(t, l), { page } = r;
		// Nothing of the page waits for the Mac: every answer is held back while it opens.
		let free; const held = new Promise(ok => { free = ok; }); await page.route("**/api/folders*", async route => { await held; await route.continue(); });
		assert.equal(await page.evaluate(() => { document.getElementById("newSession").click(); return document.activeElement.id; }), "input", "the cursor is there in the same tick");
		await page.locator(".nc h1").waitFor();
		assert.match(await r.folder.textContent(), /alpha/);
		assert.equal(await page.locator("#sheet").isHidden(), true);
		const at = await page.evaluate(() => { const y = q => document.querySelector(q).getBoundingClientRect(); return { h1: y(".nc h1").top, folder: y("[data-nc=folder]").top, box: y("#form .box"), wide: y("#form .box").width, foot: y("[data-nc=model]").top, level: y("[data-nc=level]").top, high: innerHeight }; });
		assert.ok(at.h1 < at.folder && at.folder < at.box.top && at.box.bottom <= at.foot && at.foot === at.level, JSON.stringify(at));
		if (l[0] === "iPhone") assert.ok(at.high - at.box.bottom < 120, "the box stays at the bottom"); else assert.ok(at.wide <= 720 && at.box.top < at.high * 0.62 && at.box.top - at.folder < 90, `all of it in the middle ${JSON.stringify(at)}`);
		// Folder: the known ones at once, then the Mac's recent ones, then its folders.
		await r.folder.click();
		const rows = page.locator("#ncMenu .nc-row"), row = name => rows.filter({ has: page.locator("span", { hasText: new RegExp(`^${name}$`) }) });
		await row("alpha").waitFor(); free();
		await row("beta").waitFor();
		await page.locator("#ncMenu input").fill("bet"); assert.deepEqual([...new Set(await rows.locator("span").allTextContents())], ["beta"]);
		await page.locator("#ncMenu input").fill("zzz"); await page.getByText("Nothing matches").waitFor();
		await page.locator("#ncMenu input").fill("");
		await row("Browse folders").click(); await row("beta").and(page.locator("[data-act=go]")).click(); await row("deep").waitFor();
		await row("Use beta").click();
		assert.match(await r.folder.textContent(), /beta/); assert.equal(await page.locator("#ncMenu").isHidden(), true);
		assert.equal(await page.evaluate(() => document.activeElement.id), "input");
		// Model and thinking level.
		assert.equal((await page.locator("[data-nc=model]").textContent()).trim(), "Auto");
		await page.locator("[data-nc=model]").click(); await row("Opus").click();
		await page.locator("[data-nc=level]").click(); await row("high").click();
		assert.equal(r.launched.length, 0, "nothing starts before he sends");
		await r.send("summarise the repo");
		await page.locator(".msg.user.pending").getByText("summarise the repo").waitFor(); await page.getByText("Starting Pi in beta").waitFor();
		await page.waitForFunction(() => starts.size === 1);
		const id = await page.evaluate(() => [...starts.keys()][0]);
		for (let i = 0; i < 100 && !r.launched.length; i++) await new Promise(ok => setTimeout(ok, 20));
		assert.deepEqual(r.launched, [{ dir: join(r.home, "beta"), prompt: "summarise the repo", model: "anthropic/opus:high", sessionId: id }]);
		// A helper's session comes up first: the page stays.
		await r.put("helper"); await page.waitForFunction(() => sessions.some(s => s.id === "helper"));
		assert.equal(await page.evaluate(() => newChat?.sent), "summarise the repo");
		await r.put(id, { busy: true, messages: [] });
		await page.waitForFunction(id => active === id && current?.id === id, id);
		assert.equal(await page.locator("#messages").getByText("summarise the repo").count(), 1, "the message stays on the page while Pi takes it");
		await r.put(id, { busy: true, messages: [{ id: "u-1", role: "user", text: "summarise the repo" }] });
		await page.waitForFunction(() => current?.messages?.length === 1 && !document.querySelector(".msg.pending"));
		assert.equal(await page.locator("#messages").getByText("summarise the repo").count(), 1);
		assert.equal(await page.evaluate(() => localStorage.phiStarts), "[]");
		await r.plus(); assert.match(await r.folder.textContent(), /beta/, "the last folder, model and level are kept");
		assert.match(await page.locator("#piFooter").textContent(), /Opus.*high/); assert.equal(await r.box(), "");
		assert.deepEqual(r.errors, []);
	});

	test(`${l[0]}: a failed start gives the message back; Try again asks for the same session`, async t => {
		const r = await rig(t, l, { launch: n => { if (n === 1) throw Error("tmux is missing"); } }), { page } = r;
		await r.plus(); await r.send("do not lose me");
		await page.locator(".nc-why").getByText("tmux is missing").waitFor();
		assert.equal(await r.box(), "do not lose me");
		await page.getByRole("button", { name: "Try again" }).click();
		await page.getByText("Starting Pi in").waitFor();
		for (let i = 0; i < 100 && r.launched.length < 2; i++) await new Promise(ok => setTimeout(ok, 20));
		assert.equal(r.launched[1].sessionId, r.launched[0].sessionId); assert.equal(await r.box(), "");
		assert.deepEqual(r.errors, []);
	});
}

for (const l of layouts) test(`${l[0]}: nothing of the session before stays on the page, and a long model name is cut, not drawn over the level`, async t => {
	// Seen on the live page 12-28: "check 01:25 2 jobs" of the last session stood over the new chat's box, and on the iPhone the model ran into the level.
	const r = await rig(t, l), { page } = r, long = [{ id: "phi-auto/auto", name: "Auto: Claude Opus 5.6 with a long name (phi)" }, MODELS[1]];
	await r.put("s1", { models: long, model: long[0], jobList: [{ id: "1", state: "running", command: "sleep 1" }] });
	await page.waitForFunction(() => current?.models?.[0].name.includes("long name")); await page.locator("#wsStrip").getByText("1 job").waitFor();
	await r.plus(); await page.locator(".nc h1").waitFor();
	assert.equal(await page.locator("#wsStrip").isHidden(), true, "the last session's jobs are gone");
	for (const level of ["", "high"]) {
		await page.evaluate(v => setNew("level", v), level);
		const at = await page.evaluate(() => { const [m, l] = ["model", "level"].map(k => document.querySelector(`[data-nc=${k}]`)), row = m.parentElement.getBoundingClientRect(), a = m.getBoundingClientRect(), b = l.getBoundingClientRect(); return { apart: a.right <= b.left, inside: b.right <= row.right + 1, fits: [m, l].every(e => e.scrollWidth <= e.clientWidth + 1), text: l.innerText.trim(), label: l.getAttribute("aria-label") }; });
		assert.ok(at.apart && at.inside && at.fits, JSON.stringify(at));
		assert.equal(at.label, `Thinking: ${level || "default"}`); assert.equal(at.text, l[0] === "iPhone" ? level || "Thinking" : at.label);
	}
	await page.evaluate(() => open("s1")); await page.locator("#wsStrip").getByText("1 job").waitFor(); assert.deepEqual(r.errors, []);
});

/* Pictures: brook gave them, so they go with the first message or stay in the box; "never drop it silently" (tools, 12-28). */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const picture = async (page, name = "a.png") => { const n = await page.locator(".att-th").count(); await page.locator("#file").setInputFiles({ name, mimeType: "image/png", buffer: PNG }); await page.waitForFunction(n => document.querySelectorAll(".att-th").length === n, n + 1); };
const promptsOf = page => { const out = []; page.on("request", q => { const m = /\/api\/sessions\/([^/]+)\/prompt$/.exec(new URL(q.url()).pathname); if (m) out.push({ id: decodeURIComponent(m[1]), ...q.postDataJSON() }); }); return out; };
const once = list => [...new Map(list.map(x => [x.cid, x])).values()];
const until = async (what, ok) => { for (let i = 0; i < 250; i++) { if (await ok()) return; await new Promise(r => setTimeout(r, 20)); } assert.fail(what); };

for (const l of layouts) test(`${l[0]}: a picture in a new chat goes with its first message, once`, async t => {
	const r = await rig(t, l), { page } = r, sent = promptsOf(page);
	await r.plus(); await picture(page); await picture(page, "b.png");
	const text = `${(await r.box()).trim()} what is this`; await r.send(text);
	await page.getByText("Starting Pi in").waitFor(); assert.equal(await page.locator(".att-th").count(), 0);
	await until("the start", () => r.launched.length); const id = r.launched[0].sessionId;
	assert.equal(r.launched[0].prompt, undefined, "Pi's own first message cannot carry a picture: it starts without one"); assert.equal(sent.length, 0);
	await r.put(id, { messages: [] }); await page.waitForFunction(id => current?.id === id, id);
	await until("the message", () => sent.length); await r.put(id, { messages: [] }); await page.waitForTimeout(300);
	assert.equal(once(sent).length, 1); assert.deepEqual([sent[0].id, sent[0].text, sent[0].images.length], [id, text, 2]);
	assert.equal(await page.locator("#messages").getByText("what is this").count(), 1); assert.equal(await r.box(), ""); assert.equal(await page.locator(".att-th").count(), 0);
	assert.deepEqual(r.errors, []);
});

test("a failed start gives the picture back too; Try again sends it", async t => {
	const r = await rig(t, layouts[0], { launch: n => { if (n === 1) throw Error("tmux is missing"); } }), { page } = r, sent = promptsOf(page);
	await r.plus(); await picture(page); await r.send(`${(await r.box()).trim()} look`);
	await page.locator(".nc-why").getByText("tmux is missing").waitFor(); assert.equal(await page.locator(".att-th").count(), 1); assert.equal(await r.box(), "[Image #1] look");
	await page.getByRole("button", { name: "Try again" }).click(); await until("the second start", () => r.launched.length === 2);
	const id = r.launched[1].sessionId; assert.equal(id, r.launched[0].sessionId);
	await r.put(id, { messages: [] }); await until("the message", () => sent.length); assert.equal(sent[0].images.length, 1); assert.deepEqual(r.errors, []);
});

test("he goes elsewhere while Pi starts: the message still arrives with its picture, and nothing opens over him", async t => {
	const r = await rig(t, layouts[2]), { page } = r, sent = promptsOf(page);
	await r.plus(); await picture(page); await r.send(`${(await r.box()).trim()} look`); await until("the start", () => r.launched.length);
	await page.evaluate(() => open("s1")); await page.getByText("old s1").waitFor();
	const id = r.launched[0].sessionId; await r.put(id, { messages: [] }); await until("the message", () => sent.length);
	assert.deepEqual([sent[0].id, sent[0].images.length], [id, 1]); assert.equal(await page.evaluate(() => current.id), "s1"); assert.equal(await r.box(), "");
});

test("the start fails while he is elsewhere with pictures of his own: each chat keeps its pictures", async t => {
	const r = await rig(t, layouts[2], { init: () => { window.__phiStartMs = 500; } }), { page } = r;
	await r.plus(); await picture(page); await r.send(`${(await r.box()).trim()} first`); await page.getByText("Starting Pi in").waitFor();
	await page.evaluate(() => open("s1")); await page.getByText("old s1").waitFor(); await picture(page); await picture(page);
	await page.getByText("Its message is kept in New session").waitFor(); assert.equal(await page.locator(".att-th").count(), 2);
	await r.plus(); assert.equal(await r.box(), "[Image #1] first"); assert.equal(await page.locator(".att-th").count(), 1);
	await page.evaluate(() => open("s1")); await page.waitForFunction(() => document.querySelectorAll(".att-th").length === 2); assert.match(await r.box(), /#1.*#2/);
	assert.deepEqual(r.errors, []);
});

test("a reload forgets the pictures and says so; the words stay, unsent", async t => {
	const r = await rig(t, layouts[2]), { page } = r;
	await r.plus(); await picture(page); await r.send(`${(await r.box()).trim()} after a reload`); await until("the start", () => r.launched.length);
	await page.reload(); await page.waitForFunction(() => typeof starts !== "undefined" && starts.size === 1); const sent = promptsOf(page), id = r.launched[0].sessionId;
	await r.put(id, { messages: [] }); await page.waitForFunction(() => starts.size === 0); await page.evaluate(id => open(id), id);
	await page.getByText("Attach the picture again").waitFor(); assert.equal(await r.box(), "after a reload"); assert.equal(sent.length, 0); assert.deepEqual(r.errors, []);
});

test("a reload while the Mac still answers the start: the message is on its way, not back in the box to be sent twice", async t => {
	const r = await rig(t, layouts[2]), { page } = r;
	await page.route("**/api/launch", async route => { if (route.request().postDataJSON().warm) return route.fallback(); await route.fetch(); }); // Pi starts; the page is never told
	await r.plus(); await r.send("once only"); await until("the start", () => r.launched.length);
	await page.reload(); await page.waitForFunction(() => typeof starts !== "undefined" && starts.size === 1);
	assert.equal(await page.evaluate(() => drafts().new), undefined); assert.equal(await r.box(), "");
	await r.put(r.launched[0].sessionId, { messages: [{ id: "u-1", role: "user", text: "once only" }] }); await page.waitForFunction(() => starts.size === 0);
	assert.equal(r.launched.length, 1); assert.deepEqual(r.errors, []);
});

test("the answer to the start is lost: Try again starts no second Pi, and a late session still opens", async t => {
	const r = await rig(t, layouts[2]), { page } = r; let n = 0;
	await page.route("**/api/launch", async route => { if (route.request().postDataJSON().warm) return route.fallback(); if (n++) return route.continue(); await route.fetch(); await route.abort(); });
	await r.plus(); await r.send("once only");
	await page.locator(".nc-why").waitFor(); assert.equal(await r.box(), "once only");
	const id = r.launched[0].sessionId;
	await r.put(id, { messages: [{ id: "u-1", role: "user", text: "once only" }] }); // its Pi came up although the page was told nothing
	await page.waitForFunction(id => current?.id === id, id);
	assert.equal(await r.box(), ""); assert.equal(r.launched.length, 1);
	assert.equal(await page.evaluate(() => drafts().new), undefined);
});

test("Pi never comes up: the message is back with a reason, also when he went elsewhere meanwhile", async t => {
	const r = await rig(t, layouts[2], { init: () => { window.__phiStartMs = 400; } }), { page } = r;
	await r.plus(); await r.send("silent start"); await page.locator(".nc-why").getByText("30 seconds").waitFor(); assert.equal(await r.box(), "silent start");
	await page.locator("#input").press("Enter"); await page.getByText("Starting Pi in").waitFor();
	await page.evaluate(() => open("s1")); await page.getByText("old s1").waitFor(); assert.equal(await r.box(), "");
	await page.waitForFunction(() => drafts().new?.t === "silent start"); await page.getByText("Its message is kept in New session").waitFor();
	assert.equal(await page.evaluate(() => active), "s1");
	await r.plus(); assert.equal(await r.box(), "silent start");
});

test("a reload while Pi starts keeps the message until its session is up", async t => {
	const r = await rig(t, layouts[2], { init: () => { window.__phiStartMs = 1500; } }), { page } = r;
	await r.plus(); await r.send("reloaded"); await page.getByText("Starting Pi in").waitFor();
	await page.reload(); await page.waitForFunction(() => drafts().new?.t === "reloaded");
	await r.plus(); assert.equal(await r.box(), "reloaded");
});

test("going away keeps the draft of each chat and leaves no session; the key and Open quickly lead to the page too", async t => {
	const r = await rig(t, layouts[2]), { page } = r;
	await page.locator("#input").fill("for s1"); await r.plus(); assert.equal(await r.box(), "");
	await page.locator("#input").fill("half a thought");
	await page.evaluate(() => open("s1")); await page.getByText("old s1").waitFor(); assert.equal(await r.box(), "for s1");
	assert.equal(await page.locator("#sessions [data-id]").count(), 1); assert.equal(r.launched.length, 0);
	await page.evaluate(() => keyRun.newTab()); await page.locator(".nc h1").waitFor(); assert.equal(await r.box(), "half a thought");
	await page.evaluate(() => open("s1")); await page.getByText("old s1").waitFor();
	await page.evaluate(() => showSwitcher(true)); await page.locator("#switcherInput").fill("New session"); await page.locator(".switch-row.new").click();
	await page.locator(".nc h1").waitFor(); assert.equal(await r.box(), "half a thought");
	assert.equal(await page.evaluate(() => document.activeElement.id), "input");
	// Keys alone: the menu takes arrows, Enter and Escape and gives the cursor back.
	await r.folder.click(); await page.keyboard.press("Escape"); assert.equal(await page.locator("#ncMenu").isHidden(), true); assert.equal(await page.evaluate(() => document.activeElement.id), "input");
	await page.locator("[data-nc=level]").click(); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); assert.match(await page.locator("[data-nc=level]").textContent(), /off/);
	assert.deepEqual(r.errors, []);
});

test("a browser that knows no models asks for none, so Pi takes its own default", async t => {
	const r = await rig(t, layouts[2]), { page } = r;
	await r.put("s1", { models: undefined, model: undefined, selectedModel: undefined }); await page.waitForFunction(() => !current?.models);
	await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("phiS:")) delete localStorage[k]; seenSessions.clear(); });
	await r.plus(); assert.equal((await page.locator("[data-nc=model]").textContent()).trim(), "Default model"); assert.equal(await page.locator("[data-nc=level]").count(), 0);
	await r.send("plain"); for (let i = 0; i < 100 && !r.launched.length; i++) await new Promise(ok => setTimeout(ok, 20));
	assert.equal(r.launched[0].model, undefined);
});

test("Auto is offered and asked for only where Pi has it; a last choice of it falls back to Pi's default", async t => {
	const r = await rig(t, layouts[2], { init: () => { localStorage.phiLastModel = "phi-auto/auto"; } }), { page } = r;
	await r.plus(); assert.equal((await page.locator("[data-nc=model]").textContent()).trim(), "Auto");
	await page.evaluate(() => open("s1")); await r.put("s1", { models: [{ ...MODELS[0], missing: true }, MODELS[1]] }); await page.waitForFunction(() => current?.models?.[0].missing);
	await r.plus(); assert.equal((await page.locator("[data-nc=model]").textContent()).trim(), "Default model");
	await page.locator("[data-nc=model]").click(); assert.deepEqual(await page.locator("#ncMenu .nc-row span").allTextContents(), ["Default model", "Opus"]); await page.keyboard.press("Escape");
	await r.send("plain"); for (let i = 0; i < 100 && !r.launched.length; i++) await new Promise(ok => setTimeout(ok, 20));
	assert.equal(r.launched[0].model, undefined);
});

test("a hub from before the ids (during a release): its new session in that folder opens, a helper's or another folder's does not", async t => {
	const r = await rig(t, layouts[2]), { page } = r;
	await page.route("**/api/launch", route => route.fulfill({ status: 202, json: { started: true, path: join(r.home, "alpha") } }));
	await r.plus(); await r.send("to an old hub"); await page.getByText("Starting Pi in").waitFor();
	await r.put("helper", { parent: "s1" }); await r.put("elsewhere", { cwd: join(r.home, "beta") }); await page.waitForFunction(() => sessions.length === 3);
	assert.equal(await page.evaluate(() => newChat?.sent), "to an old hub");
	await r.put("named-by-pi", { messages: [{ id: "u-1", role: "user", text: "to an old hub" }] });
	await page.waitForFunction(() => current?.id === "named-by-pi"); assert.equal(await r.box(), "");
});

test("a hub from before the ids whose Pi never comes up: the page says so", async t => {
	const r = await rig(t, layouts[2], { init: () => { window.__phiStartMs = 400; } }), { page } = r;
	await page.route("**/api/launch", route => route.fulfill({ status: 202, json: { started: true, path: join(r.home, "alpha") } }));
	await r.plus(); await r.send("to an old hub"); await page.locator(".nc-why").getByText("30 seconds").waitFor(); assert.equal(await r.box(), "to an old hub");
});

for (const l of layouts.slice(1)) test(`${l[0]}: Info beside a new chat shows its folder and no session's rows`, async t => {
	const r = await rig(t, l), { page } = r;
	await page.evaluate(() => { wsState.insp = true; wsChanged(); });
	await page.getByText("Copy Session ID").waitFor(); await r.plus();
	const info = page.locator("#inspInfoBox"); await info.getByText("Copy Path").waitFor();
	assert.equal(await page.getByText("Copy Session ID").count(), 0);
	await page.evaluate(p => setNew("path", p), join(r.home, "beta")); assert.equal(await info.locator(".insp-path").getAttribute("title"), join(r.home, "beta"));
	await r.send("go"); await page.waitForFunction(() => starts.size === 1); assert.equal(await page.getByText("Copy Session ID").count(), 0);
	await r.put(await page.evaluate(() => [...starts.keys()][0]), { cwd: join(r.home, "beta") }); await page.getByText("Copy Session ID").waitFor();
	assert.deepEqual(r.errors, []);
});

test("a folder's path starts at ~ and is cut before its last folder, with the whole path as its title", async t => {
	const r = await rig(t, layouts[0]), { page } = r, long = "/Users/x/workspace/a-very-long-folder-name/another-very-long-folder-name/new-session";
	await r.plus(); await page.evaluate(p => { newChat.path = p; renderChat(); }, long); await r.folder.click();
	const row = page.locator(`#ncMenu [data-v="${long}"]`); await row.waitFor();
	assert.equal(await row.getAttribute("title"), long); assert.equal(await row.locator("small").textContent(), "~" + long.slice("/Users/x".length));
	// Waited for, not read once: a menu drawn again between finding the row and measuring it answers 0 for both.
	await page.waitForFunction(v => { const [a, b] = document.querySelectorAll(`#ncMenu [data-v="${v}"] small > *`); return a?.scrollWidth > a?.clientWidth && b.clientWidth > 0 && b.scrollWidth <= b.clientWidth; }, long);
	await page.getByText("Browse folders").click(); const inner = page.locator("#ncMenu .nc-row", { hasText: "beta" }); await inner.waitFor(); assert.equal(await inner.getAttribute("title"), join(r.home, "beta"));
	await inner.click(); const use = page.locator("#ncMenu .nc-row", { hasText: "Use beta" }); await use.waitFor(); assert.equal(await use.getAttribute("title"), join(r.home, "beta"));
	assert.equal(await use.locator("em").textContent(), "/beta"); assert.equal(dirname(await use.getAttribute("title")), r.home);
});
