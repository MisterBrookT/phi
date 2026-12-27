// @area relay/pins @speed pr
// brook 2026-12-27: "The spinner jitters; Roam's is steady" (the steps line of the chat, "Running ...") and "When I put my mouse on it,
// it rendered a block; that's important."
// Rules. While text streams above it the line stands still: its mark is one element, its box never moves, its motion never starts over,
// and the words beside it stay. Under the mouse, on keyboard focus and while pressed a block stands behind the whole line, about 14 px
// past the text on both sides and inside the chat; the text does not move. A finger sees it only while pressed.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "steps-steady-")));
process.env.PHI_HOME = join(dir, "p"); process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { inspectorHub } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const { settingsHub } = await import("../../../plugins/remote/hub/settings-routes.ts");
const { newPage, useBrowser } = await import("../../helpers/browser.mjs");
useBrowser(process.env.PHI_TEST_BROWSER);
const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const now = Date.now(), words = n => "word and more words ".repeat(n);
const before = [{ id: "u1", role: "user", text: "first ask", timestamp: now - 9000 }, { id: "a1", role: "assistant", text: words(400), timestamp: now - 8000 }, { id: "u2", role: "user", text: "second ask", timestamp: now - 5000 }];
const step = more => ({ id: "t1", name: "bash", label: "sleep 30", call: "$ sleep 30", input: "sleep 30", startedAt: now, ...more });
const answer = (tools, text = "") => ({ id: "b1", role: "assistant", text, timestamp: now - 4000, tools });
let hub, base;
const put = (messages, more = {}) => fetch(`${base}/agent/A`, { method: "PUT", headers, body: JSON.stringify({ name: "alpha", named: true, pid: process.pid, cwd: dir, busy: true, messages: [...before, ...messages], ...more }) });
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), plugins: [inspectorHub(), settingsHub()] }); base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/api/density`, { method: "POST", headers, body: JSON.stringify({ density: "concise" }) });
});
test.after(() => hub?.close());
async function open(t, width, height, options = {}) {
	const page = await newPage(t, { viewport: { width, height }, serviceWorkers: "block", ...options });
	page.setDefaultTimeout(8000);
	await page.addInitScript(() => { localStorage.phiRemoteSession = "A"; localStorage.phiDensity = "concise"; });
	await page.goto(`${base}/v1/#token=${token}`); await page.locator("#messages .step-run").first().waitFor();
	return page;
}

for (const scale of [1, 2]) test(`at ${scale}x the running line stands still while text streams above it`, async t => {
	const text = n => put([answer([step({ streaming: true, startedAt: undefined })])], { streaming: words(n), streamingHtml: `<p>${words(n)}</p>` });
	await text(4);
	const page = await open(t, 1440, 900, { deviceScaleFactor: scale }), live = page.locator("#messages .live-text");
	await page.evaluate(() => {
		window.seen = []; window.mark = document.querySelector("#messages .step-mark");
		const look = () => { const m = document.querySelector("#messages .step-mark"), r = m?.getBoundingClientRect(); seen.push({ same: m === mark, box: r && [r.x, r.y, r.width, r.height].join(), words: m?.nextElementSibling.getBoundingClientRect().x, time: Number(m?.getAnimations()[0]?.currentTime ?? 0) }); };
		new MutationObserver(look).observe(document.getElementById("messages"), { childList: true, subtree: true, characterData: true }); look();
	});
	for (let n = 8; n < 80; n += 6) { await text(n); await page.waitForFunction(n => document.querySelector("#messages .live-text")?.textContent.length >= n, words(n).trim().length); }
	await put([answer([step({ live: "out" })], words(80))]);
	await live.waitFor({ state: "detached" }); await page.locator("#messages .step-mark").waitFor();
	const seen = await page.evaluate(() => seen);
	assert.ok(seen.length > 10);
	assert.deepEqual([...new Set(seen.map(s => s.box))].length, 1, `one place for the mark: ${[...new Set(seen.map(s => s.box))].join(" | ")}`);
	assert.equal(new Set(seen.map(s => s.words)).size, 1, "the words beside it stay");
	assert.ok(seen.every(s => s.same), "the mark is one element, also when the text ends and its call starts");
	assert.ok(seen.every((s, i) => !i || s.time >= seen[i - 1].time), "its motion never starts over");
});

const place = page => page.evaluate(() => { const c = document.getElementById("chat"); return { top: c.scrollTop, left: c.scrollHeight - c.clientHeight - c.scrollTop }; });
for (const scale of [1, 2, 3]) test(`at ${scale}x following ends at the true end, and a reader who scrolled up is left alone`, async t => {
	const text = n => put([answer([step({ streaming: true, startedAt: undefined })])], { streaming: words(n), streamingHtml: `<p>${words(n)}</p>` });
	const shown = (page, n) => page.waitForFunction(n => document.querySelector("#messages .live-text")?.textContent.trim().length >= n, words(n).trim().length);
	await text(4);
	const page = await open(t, 402, 874, { deviceScaleFactor: scale });
	for (const n of [20, 33, 47, 60]) { await text(n); await shown(page, n); const at = await place(page); assert.ok(Math.abs(at.left) < 1, `the end: ${JSON.stringify(at)}`); }
	await page.locator("#chat").hover(); await page.mouse.wheel(0, -300); await page.locator("#toBottom").waitFor();
	const was = (await place(page)).top, first = await page.locator('[data-key="a1"]').boundingBox();
	for (const n of [75, 90]) { await text(n); await shown(page, n); }
	await put([answer([step({ live: "out" })], words(90))]); await page.locator("#messages .live-text").waitFor({ state: "detached" });
	assert.equal((await place(page)).top, was); assert.deepEqual(await page.locator('[data-key="a1"]').boundingBox(), first);
});

test("the time has room to grow: from 9 s to 59 min the words keep their width", async t => {
	await put([answer([step({ label: "long command ".repeat(40) })])]);
	const page = await open(t, 402, 874), wide = async s => page.locator(".step-run.live").evaluate((el, s) => { const e = el.querySelector(".tool-el"); delete e.dataset.t0; e.textContent = s; return el.querySelector("span").getBoundingClientRect().width; }, s);
	assert.ok(Math.abs(await wide("9s") - await wide("59m 59s")) < .1);
});

const look = page => page.locator("#messages .step-run:not(.step-bad)").evaluate(el => {
	const r = document.createRange(); r.selectNodeContents(el.querySelector("span")); const w = r.getBoundingClientRect(), b = getComputedStyle(el, "::before"), box = el.getBoundingClientRect(), chat = document.getElementById("chat").getBoundingClientRect();
	const end = el.querySelector("svg").getBoundingClientRect();
	return { text: [w.x, w.y, w.width, end.x, end.y, box.height].join(), fill: b.backgroundColor, past: [box.left - (box.left + parseFloat(b.left)), -parseFloat(b.right)], words: w.left - box.left, inside: box.left + parseFloat(b.left) >= chat.left && box.right - parseFloat(b.right) <= chat.right };
});
const NONE = "rgba(0, 0, 0, 0)", done = () => put([answer([step({ output: "ok", preview: "ok", ms: 1000 })]), { id: "z", role: "assistant", text: "done", timestamp: now }], { busy: false });
const fill = (page, is) => page.waitForFunction(is => (getComputedStyle(document.querySelector("#messages .step-run"), "::before").backgroundColor === "rgba(0, 0, 0, 0)") === !is, is);
for (const [width, height] of [[1920, 1080], [1180, 820], [402, 874]]) test(`at ${width} the mouse and the keyboard bring a block behind the whole line, and nothing moves`, async t => {
	await done();
	const page = await open(t, width, height), line = page.locator("#messages .step-run"), rest = await look(page);
	assert.equal(rest.fill, NONE, "no box at rest");
	await line.hover(); await fill(page, true);
	const over = await look(page);
	assert.equal(over.text, rest.text, "the text stays"); assert.equal(over.words, 0);
	for (const past of over.past) assert.ok(past >= 12 && past <= 16, `about 14 px past the text: ${over.past}`);
	assert.ok(over.inside, "inside the chat");
	assert.equal(await page.evaluate(() => { const c = document.getElementById("chat"); return c.scrollWidth - c.clientWidth; }), 0);
	await page.mouse.move(2, 2); await fill(page, false);
	await page.locator("#chat").focus(); await page.keyboard.press(process.env.PHI_TEST_BROWSER === "webkit" ? "Alt+Tab" : "Tab");
	await page.waitForFunction(() => document.activeElement?.matches(".step-run")); await fill(page, true);
	assert.equal((await look(page)).text, rest.text);
});

test("a finger sees the block only while it presses", { skip: process.env.PHI_TEST_BROWSER === "webkit" && "the press is made with Chromium's own protocol" }, async t => {
	await done();
	const page = await open(t, 402, 874, { hasTouch: true, isMobile: true }), rest = await look(page), cdp = await page.context().newCDPSession(page);
	await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
	await page.locator("#messages .step-run").hover(); await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
	assert.equal((await look(page)).fill, NONE, "no block where nothing presses");
	const { root } = await cdp.send("DOM.getDocument"), { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#messages .step-run" });
	await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["active"] }); await fill(page, true);
	const held = await look(page); assert.equal(held.text, rest.text); assert.ok(held.inside);
});
