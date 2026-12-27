// @area relay/pins @speed nightly
// brook 2026-12-28, the "Show N earlier" button: "remove this, no need". Earlier messages come by themselves while he scrolls up, some turns at a
// time, before he reaches the first one, and the row he reads stays where it is. WebKit, as Safari has no scroll anchoring that would hide a jump.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "older-")));
process.env.PHI_HOME = join(dir, "p"); process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { newPage, useBrowser } = await import("../../helpers/browser.mjs");
useBrowser("webkit");
const token = "o".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
let hub, base;
const message = (i, long) => ({ id: `m${i}`, role: i % 2 ? "assistant" : "user", timestamp: 1e12 + i * 1000, text: `number ${i}. ${i % 2 && long ? "Some words to read here. ".repeat(70 + i % 7) : ""}` });
const put = (id, from, to, long = true) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: id, named: true, pid: process.pid, cwd: dir, busy: false, messages: Array.from({ length: to - from }, (_, i) => message(from + i, long)) }) });
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), plugins: [] }); base = `http://127.0.0.1:${hub.port}`; });
test.after(() => hub?.close());

async function open(t, id, viewport) {
	const page = await newPage(t, { viewport, serviceWorkers: "block", hasTouch: viewport.width < 1500 }), asked = [];
	page.setDefaultTimeout(8000);
	page.on("request", r => { if (r.url().includes("before=")) asked.push(r.url()); });
	await page.addInitScript(id => { localStorage.phiRemoteSession = id; }, id);
	await page.goto(`${base}/v1/#token=${token}`); await page.locator("#messages [data-key]").first().waitFor(); await page.waitForFunction(() => !syncing.size && !olderRead);
	return { page, asked, held: () => page.evaluate(() => [current.older, current.messages.length]), wheel: async dy => { const b = await page.locator("#chat").boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.wheel(0, dy); } };
}
/** The row at the top of the view and where it stands. */
const reading = page => page.evaluate(() => { const top = document.querySelector("#chat").getBoundingClientRect().top, el = [...document.querySelectorAll("#messages > [data-key]")].find(e => e.getBoundingClientRect().bottom > top + 1); return { key: el.dataset.key, at: el.getBoundingClientRect().top - top }; });
const stands = (page, key) => page.evaluate(k => { const el = document.querySelector(`#messages > [data-key="${k}"]`); return el ? el.getBoundingClientRect().top - document.querySelector("#chat").getBoundingClientRect().top : null; }, key);

for (const [name, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["Mac", { width: 1920, height: 1080 }]]) test(`${name}: scrolling up brings earlier messages in steps, and what he reads stays put`, async t => {
	await put(name, 0, 200);
	const { page, asked, held, wheel } = await open(t, name, viewport);
	assert.deepEqual([asked.length, (await held())[0] > 100], [0, true], "opening loads nothing extra");
	assert.equal(await page.locator("#messages .older-row").count(), 0, "nothing at the top while there is more");
	// Each time rows come in: the row at the top of the view before and after, in the same task as the change.
	await page.evaluate(() => { window.moved = []; const draw = renderChat; renderChat = stick => { const n = current.messages.length, was = window.lastN; window.lastN = n; const top = document.querySelector("#chat").getBoundingClientRect().top, el = [...document.querySelectorAll("#messages > [data-key]")].find(e => e.getBoundingClientRect().bottom > top + 1), a = el?.getBoundingClientRect().top; draw(stick); if (was !== undefined && n > was) window.moved.push(Math.round(Math.abs((el.isConnected ? el.getBoundingClientRect().top : 1e6) - a))); }; window.lastN = current.messages.length; });
	let sawTop = 0;
	for (let i = 0; i < 400 && (await held())[0] > 0; i++) { await wheel(-500); await page.waitForTimeout(40); if (await page.evaluate(() => document.querySelector("#chat").scrollTop <= 0 && current.older > 0)) sawTop++; }
	assert.equal((await held())[0], 0, "all of them came");
	const moved = await page.evaluate(() => window.moved);
	assert.ok(asked.length >= 3 && moved.length === asked.length, `in steps: ${asked.length} reads, ${moved.length} times rows came in`);
	assert.ok(Math.max(...moved) <= 1, `the row he reads moved by ${moved} px`);
	assert.equal(sawTop, 0, "he never reached the top while there was more");
	// A new message pushes the oldest out of Pi's window: he goes on reading.
	const at = await reading(page); await put(name, 1, 201); await page.waitForFunction(() => current.messages.at(-1).id === "m200");
	assert.ok(Math.abs(await stands(page, at.key) - at.at) <= 1, "still there after a new message");
});

test("a finger on the chat: rows wait until it is gone and the chat rests", async t => {
	await put("finger", 0, 200);
	const { page, asked, held } = await open(t, "finger", { width: 402, height: 874 }), before = await held();
	const finger = (type, n) => page.evaluate(([type, n]) => { const e = new Event(type, { bubbles: true }); Object.defineProperty(e, "touches", { value: Array(n).fill({}) }); document.querySelector("#messages").dispatchEvent(e); }, [type, n]);
	await finger("touchstart", 1); await finger("touchmove", 1); await page.evaluate(() => { document.querySelector("#chat").scrollTop = 900; });
	for (let i = 0; i < 15; i++) { await page.waitForTimeout(40); assert.deepEqual(await held(), before, "not under the finger"); }
	assert.equal(asked.length, 1, "asked for at once");
	const at = await reading(page); await finger("touchend", 0);
	await page.waitForFunction(n => current.older < n, before[0]);
	assert.ok(Math.abs(await stands(page, at.key) - at.at) <= 1, "and the row stays");
});

test("a chat too short to scroll fills up by itself", async t => {
	await put("short", 0, 200, false);
	const { page, held } = await open(t, "short", { width: 1920, height: 1080 });
	await page.waitForFunction(() => { const c = document.querySelector("#chat"); return c.scrollHeight > c.clientHeight + 4; });
	assert.ok((await held())[0] > 0, "only as many as it needs");
	assert.ok(await page.evaluate(() => { const c = document.querySelector("#chat"); return c.scrollHeight - c.scrollTop - c.clientHeight < 4; }), "at its end");
});

test("earlier messages that do not load say so in one line; Try again brings them", async t => {
	await put("fail", 0, 200);
	const { page, wheel, held, asked } = await open(t, "fail", { width: 402, height: 874 }), before = (await held())[0];
	await page.route("**/*before=*", r => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"no"}' }));
	for (let i = 0; i < 60 && !await page.locator(".older-row").count(); i++) { await wheel(-600); await page.waitForTimeout(40); }
	await page.getByText("Earlier messages did not load.").waitFor(); const tries = asked.length; for (let i = 0; i < 12; i++) { await page.waitForTimeout(40); assert.equal(asked.length, tries, "it does not go on asking"); }
	await page.unroute("**/*before=*"); await page.getByRole("button", { name: "Try again" }).click();
	await page.waitForFunction(n => current.older < n, before); assert.equal(await page.locator(".older-row").count(), 0);
});

test("older messages than the hub holds, and no Pi that answers: one line says so", async t => {
	await fetch(`${base}/agent/cut`, { method: "PUT", headers, body: JSON.stringify({ name: "cut", named: true, pid: process.pid, cwd: dir, busy: false, cut: true, messages: [message(50, true), message(51, true)] }) });
	const { page, asked } = await open(t, "cut", { width: 402, height: 874 }); assert.equal(asked.length, 0, "known from the start: a line that comes later would push the chat down");
	assert.equal(await page.locator("#messages .older-row").innerText(), "Older messages show once this session runs again.");
});

test("Find looks in the chat, goes on from the last match, and says when it is not among the loaded messages", async t => {
	await put("find", 0, 200);
	const { page, held } = await open(t, "find", { width: 1180, height: 820 }), box = page.locator("#findBox input"), at = [];
	await page.evaluate(() => { keyRun.find(); });
	const go = async (words, ...keys) => { if (words) await box.fill(words); for (const k of keys) { await page.keyboard.press(k); at.push(await page.evaluate(() => { const c = document.querySelector("#chat").getBoundingClientRect(), r = keyFindAt?.getBoundingClientRect(); return !r ? "none" : r.bottom > c.top && r.top < c.bottom ? keyFindAt.startContainer.textContent.match(/number \d+/)[0] : "out of view"; })); } };
	await go("number 19", "Enter", "Enter", "Enter", "Shift+Enter");
	assert.deepEqual(at.splice(0), ["number 190", "number 191", "number 192", "number 191"]);
	assert.equal(await box.inputValue(), "number 19"); assert.ok(await box.evaluate(e => e === document.activeElement), "he can go on typing");
	await go("number 21.", "Enter"); assert.deepEqual(at.splice(0), ["none"]);
	await page.getByText("Not in the loaded messages. Scroll up to load earlier ones.").waitFor(); assert.ok((await held())[0] > 21, "it does not load the session to look");
	await go("number 199.", "Enter"); assert.deepEqual(at.splice(0), ["number 199"]); assert.equal(await page.locator(".find-none").innerText(), "");
	if (process.env.SHOT) { await page.screenshot({ path: process.env.SHOT }); await go("number 21.", "Enter"); await page.screenshot({ path: process.env.SHOT.replace(".png", "-none.png") }); }
});

// 12-28: earlier messages came in just as ⌥↑ began to scroll, and put him back at the end: the first press did nothing.
test("a page key and the ↓ button go all the way, also when earlier messages come in meanwhile", async t => {
	await put("keys", 0, 200);
	const { page, asked } = await open(t, "keys", { width: 1180, height: 820 });
	const fromEnd = () => page.evaluate(() => { const c = document.querySelector("#chat"); return c.scrollHeight - c.scrollTop - c.clientHeight; }), high = await page.evaluate(() => document.querySelector("#chat").clientHeight);
	const rests = async () => { for (let last = -1, same = 0; same < 6;) { await page.waitForTimeout(40); const now = await fromEnd(); same = Math.abs(now - last) < 1 ? same + 1 : 0; last = now; } await page.waitForFunction(() => !olderRead); };
	await page.evaluate(() => { const c = document.querySelector("#chat"); setFollow(false); c.scrollTop = 3 * c.clientHeight + 200; }); await rests(); await page.locator("#input").focus();
	const pageUp = async what => { const at = await fromEnd(); await page.keyboard.press("Alt+ArrowUp"); await rests(); const went = await fromEnd() - at; assert.ok(Math.abs(went - high * 0.85) < 3, `${what}: ${went} of ${high * 0.85}`); };
	const reads = asked.length; await pageUp("one page up"); assert.ok(asked.length > reads, "earlier ones were asked for during the scroll");
	await page.click("#toBottom"); await rests(); assert.ok(await fromEnd() < 4, "down to the end");
	// Right after a letter, with a new message on its way: he still scrolls, and is not taken back to the end.
	await page.locator("#input").pressSequentially("a"); await pageUp("from the end, right after typing");
	const at = await fromEnd(); await put("keys", 1, 201); await page.waitForFunction(() => current.messages.at(-1).id === "m200"); assert.ok(await fromEnd() >= at, "a new message leaves him there");
});
