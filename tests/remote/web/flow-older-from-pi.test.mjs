// @area relay/pins @speed nightly
// brook 2026-12-28 ("remove this, no need", then tools: "the same scroll goes on to the session's start"). The hub holds a session's newest 200
// messages; the ones before come from the session's own Pi while he scrolls, drawn as the rest, and the hub keeps none of them. A real
// session with the remote plugin; WebKit, as Safari has no scroll anchoring that would hide a jump.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { piSession, say } from "../../helpers/pi-session.mjs";
import { sessionHub } from "../../helpers/session-hub.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "older-pi-")));
process.env.PHI_HOME = join(dir, "p"); process.env.STATE_EVENTS = join(dir, "events");
const { default: registerRemote } = await import("../../../plugins/remote/index.ts");
const { readRemoteToken } = await import("../../../plugins/core/hub-paths.ts");
useBrowser("webkit");
const TURNS = 160, PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", words = "Some words to read here. ";

/** 160 turns of four messages each: asked, a call, its result, the answer. Turn 0 has a picture, turn 3 a long result. */
function longSession() {
	const sm = SessionManager.inMemory(dir), usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
	let at = 1e12; const answer = content => sm.appendMessage({ role: "assistant", api: "anthropic-messages", provider: "anthropic", model: "m", content, stopReason: "stop", usage, timestamp: at += 1000 });
	for (let i = 0; i < TURNS; i++) {
		sm.appendMessage({ role: "user", content: [{ type: "text", text: `question ${i}.` }, ...(i ? [] : [{ type: "image", mimeType: "image/png", data: PNG }])], timestamp: at += 1000 });
		answer([{ type: "toolCall", id: `call-${i}`, name: "bash", arguments: { command: `echo ${i}` } }]);
		sm.appendMessage({ role: "toolResult", toolCallId: `call-${i}`, toolName: "bash", content: [{ type: "text", text: i === 3 ? "row\n".repeat(400) + "the last row" : `out ${i}` }], isError: false, timestamp: at += 1000 });
		answer([{ type: "text", text: `answer ${i}. ${words.repeat(20)}` }]);
	}
	return sm;
}
async function rig(t, viewport) {
	const tokenPath = join(dir, "token"), hub = await sessionHub(t, tokenPath, { transports: [], home: dir, phiHome: join(dir, "p"), plugins: [], timing: { askMs: 1500 } });
	const h = await piSession(t, () => say("ok"), { tools: [], sessionManager: longSession(), extensions: [pi => registerRemote(pi, { port: hub.port, tokenPath, transports: [] })] });
	await h.session.prompt("/rc");
	const token = await readRemoteToken(tokenPath), base = `http://127.0.0.1:${hub.port}`, id = h.session.sessionManager.getSessionId(), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const page = await newPage(t, { viewport, serviceWorkers: "block", hasTouch: viewport.width < 1500 }), asked = [], errors = [];
	page.setDefaultTimeout(8000); page.on("pageerror", e => errors.push(String(e)));
	page.on("request", r => { if (r.url().includes("before=")) asked.push(r.url()); });
	await page.addInitScript(id => { localStorage.phiRemoteSession = id; }, id);
	await page.goto(`${base}/v1/#token=${token}`); await page.getByText(`answer ${TURNS - 1}.`).waitFor(); await page.waitForFunction(() => !syncing.size && !olderRead);
	const wheel = async dy => { const b = await page.locator("#chat").boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.wheel(0, dy); await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)))); };
	const up = async done => { for (let i = 0; i < 900 && !await page.evaluate(done); i++) await wheel(-700); assert.ok(await page.evaluate(done), "scrolled as far as asked"); };
	return { h, hub, page, asked, errors, wheel, up, base, id, headers };
}
const reading = page => page.evaluate(() => { const top = document.querySelector("#chat").getBoundingClientRect().top, el = [...document.querySelectorAll("#messages > [data-key]")].find(e => e.getBoundingClientRect().bottom > top + 1); return { key: el.dataset.key, at: el.getBoundingClientRect().top - top }; });
const stands = (page, key) => page.evaluate(k => { const el = document.querySelector(`#messages > [data-key="${k}"]`); return el ? el.getBoundingClientRect().top - document.querySelector("#chat").getBoundingClientRect().top : NaN; }, key);
const atStart = () => current.messages[0]?.text?.startsWith("question 0.") && !olderRead;

for (const [name, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["Mac", { width: 1920, height: 1080 }]]) test(`${name}: scrolling up goes on to the session's first message, each message once and in order`, async t => {
	const r = await rig(t, viewport), { page } = r;
	assert.equal(r.asked.length, 0, "opening loads nothing extra");
	await page.evaluate(() => { window.moved = []; const draw = renderChat; renderChat = stick => { const c = document.querySelector("#chat"), n = current.messages.length, was = window.lastN; window.lastN = n; const top = c.getBoundingClientRect().top, el = [...document.querySelectorAll("#messages > [data-key]")].find(e => e.getBoundingClientRect().bottom > top + 1), y = el?.getBoundingClientRect().top; draw(stick); if (n > was && el?.isConnected) window.moved.push(Math.abs(el.getBoundingClientRect().top - y)); }; });
	await r.up(atStart);
	assert.deepEqual(await page.evaluate(() => current.messages.filter(m => m.role === "user").map(m => parseInt(m.text.slice(9), 10))), Array.from({ length: TURNS }, (_, i) => i));
	assert.equal(await page.evaluate(() => current.messages.flatMap(m => m.tools || []).filter(x => x.output == null).length), 0, "each call has its result");
	assert.equal(await page.locator("#messages .older-row").count(), 0, "nothing above the first message");
	const n = r.asked.length; assert.ok(n > 8 && r.asked.some(u => u.includes("ahead=")), `in steps: ${n}`); assert.ok(Math.max(...await page.evaluate(() => window.moved)) <= 1, "what he reads stays put");
	for (let i = 0; i < 5; i++) await r.wheel(-300); assert.equal(r.asked.length, n, "at the start it asks no more");
	// What was left out of a step far up, and a picture, come from the Pi too; the hub still holds only its window.
	const read = async q => (await fetch(`${r.base}/api/sessions/${r.id}?${q}`, { headers: r.headers })).json();
	assert.match((await read("tool=call-3")).output, /the last row$/); assert.equal((await read("tool=call-none")).error, "tool not found");
	await page.locator("#messages .image-card.loaded").waitFor();
	assert.equal((await read("after=0&all=1")).changed.length, 200);
	// A new message leaves him there; back at the end the chat is small again.
	const at = await reading(page); await r.h.session.prompt("one more"); await page.waitForFunction(() => current.messages.at(-1).text === "ok");
	assert.ok(Math.abs(await stands(page, at.key) - at.at) <= 1, "still there after a new message"); assert.ok(await page.evaluate(() => current.messages[0].text.startsWith("question 0.")));
	await page.click("#toBottom"); await page.waitForFunction(() => follow && atBottom()); await r.h.session.prompt("and one"); await page.waitForFunction(() => current.messages.length <= 400);
	assert.deepEqual(r.errors, []);
});

test("a hub that starts over leaves what he reads far up in place", async t => {
	const r = await rig(t, { width: 1180, height: 820 }), { page } = r;
	await r.up(() => current.older < -60 && !olderRead); const at = await reading(page), first = await page.evaluate(() => current.messages[0].id);
	await page.evaluate(() => { current.cursor = 1; return sync(current.id); });
	assert.equal(await page.evaluate(() => current.messages[0].id), first); assert.ok(Math.abs(await stands(page, at.key) - at.at) <= 1);
	await r.up(atStart); assert.equal(await page.evaluate(() => new Set(current.messages.map(m => m.id)).size === current.messages.length), true, "none twice");
});

test("no Pi to ask: one line says when they come, and they do once it runs", async t => {
	const r = await rig(t, { width: 402, height: 874 }), { page } = r;
	await page.route("**/*ahead=*", async x => { const a = await (await x.fetch()).json(); await x.fulfill({ json: { ...a, changed: [], away: true } }); });
	for (let i = 0; i < 400 && !await page.locator(".older-row").count(); i++) await r.wheel(-700);
	assert.equal(await page.locator(".older-row").innerText(), "Older messages show once this session runs again.");
	const n = r.asked.length; for (let i = 0; i < 6; i++) await r.wheel(-200); assert.equal(r.asked.length, n, "it does not go on asking");
	await page.unroute("**/*ahead=*"); await r.h.session.prompt("back"); await page.waitForFunction(() => current.messages.at(-1).text === "ok");
	await r.up(() => current.older < -20); assert.equal(await page.locator(".older-row").count(), 0);
});
