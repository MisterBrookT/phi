// @area ui-phone @speed pr
// brook 2026-12-26 (Phi next, phones.png 4th phone, via phi): "on the iPhone the inspector opens as the bottom sheet of the
// approved design instead of the side panel. iPad and monitor stay as they are."
// Rule: up to 760 px it is a sheet over the lower 68% of what the keyboard leaves free; its tabs stay on top while it scrolls; a tap
// above it, a drag down on its tabs or a swipe right closes it; the chat keeps its place. From 761 px it is the side panel.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "s-")));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { inspectorHub } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
useBrowser(process.env.PHI_TEST_BROWSER);
let hub, base, beat;
const step = (r, i) => ({ id: `r${r}s${i}`, name: i % 3 ? "read" : "bash", label: i % 3 ? `~/w/file-${i}.ts` : "npm test", input: "", preview: "ok", output: "ok", ms: 400 });
const messages = Array.from({ length: 12 }, (_, r) => [
	{ id: `u${r}`, role: "user", text: `ask ${r}` },
	{ id: `a${r}`, role: "assistant", text: "", tools: Array.from({ length: 20 }, (_, i) => step(r, i)) },
	{ id: `b${r}`, role: "assistant", text: `answer ${r}` },
]).flat();
const post = (path, method, body) => fetch(base + path, { method, headers, body: JSON.stringify(body) });
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), plugins: [inspectorHub()] }); base = `http://127.0.0.1:${hub.port}`;
	const send = () => post("/agent/A", "PUT", { name: "phi", pid: process.pid, named: true, cwd: dir, busy: false, messages });
	await send(); beat = setInterval(() => void send().catch(() => {}), 3000);
	await post("/api/inspector", "POST", { tabs: [["Info", "info"], ["Files", "files"], ["Steps", "steps"]].map(([name, key]) => ({ name, icon: key, sections: [key] })) });
});
test.after(async () => { clearInterval(beat); await hub?.close(); });

async function open(t, width, height) {
	const page = await newPage(t, { viewport: { width, height }, hasTouch: width < 1400 }), errors = [];
	page.setDefaultTimeout(10000); page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => {
		localStorage.phiRemoteSession = "A";
		window.fakeKeyboard = 0; Object.defineProperty(window.visualViewport, "height", { get: () => innerHeight - window.fakeKeyboard });
	});
	await page.goto(`${base}/v1/#token=${token}`);
	await page.locator("[data-step-run=a11]").waitFor();
	return { page, errors, box: () => page.locator("#inspector").boundingBox(), at: () => page.evaluate(() => $("chat").scrollTop), shown: () => page.locator("#inspector").isVisible() };
}
/** A real finger through the browser (CDP), so touch-action and preventDefault count. */
async function drag(page, [x0, y0], [x1, y1]) {
	const cdp = await page.context().newCDPSession(page), touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
	await touch("touchStart", [{ x: x0, y: y0 }]);
	for (let i = 1; i <= 8; i++) await touch("touchMove", [{ x: x0 + (x1 - x0) * i / 8, y: y0 + (y1 - y0) * i / 8 }]);
	await touch("touchEnd", []); await cdp.detach();
}
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `sheet-${name}.png`) });
const H = 874;

test("iPhone: a run line opens the sheet, tabs switch, it closes three ways and the chat stays", async t => {
	const { page, errors, box, at, shown } = await open(t, 402, H);
	await page.evaluate(() => { setFollow(false); document.querySelector("[data-step-run=a10]").scrollIntoView({ block: "center" }); });
	const was = await at(), line = page.locator("[data-step-run=a10]"); assert.ok(was > 0);
	const tap = async () => { await line.tap(); await page.locator('#inspSteps [data-step="r10s0"]').waitFor(); };
	await tap();
	const b = await box();
	assert.deepEqual([b.x, b.width, Math.round(b.y + b.height)], [0, 402, H], "full width, on the bottom edge");
	assert.ok(Math.abs(b.height - H * .68) <= 1, `68% high, got ${b.height}`);
	assert.equal(await at(), was, "the chat did not move");
	await shot(page, "402");

	await page.evaluate(() => { $("inspector").scrollTop = 200; });
	const steps = page.locator("#inspector [data-insp-tab=steps]"), y = async () => (await steps.boundingBox()).y;
	assert.ok(await y() >= b.y && await y() < b.y + 30, "the tabs stay on top while the steps scroll");
	await page.locator("#inspector [data-insp-tab=info]").tap(); await page.locator("#inspInfo").waitFor();
	assert.ok(await page.locator("#inspSteps").isHidden());
	await page.locator("#inspector [data-insp-tab=files]").tap(); await page.locator("#filesPanel").waitFor();
	await steps.tap(); await page.locator('#inspSteps [data-step="r10s0"]').waitFor();

	await page.touchscreen.tap(200, 120);
	assert.equal(await shown(), false, "a tap above closes it"); assert.equal(await at(), was);
	await tap(); await drag(page, [200, b.y + 25], [205, b.y + 60]);
	assert.equal(await shown(), true, "a short drag snaps back"); assert.deepEqual(await box(), b);
	await drag(page, [200, b.y + 25], [205, b.y + 325]);
	assert.equal(await shown(), false, "a drag down on the tabs closes it"); assert.equal(await at(), was);
	await tap(); await drag(page, [100, b.y + 300], [330, b.y + 305]);
	assert.equal(await shown(), false, "a swipe right closes it"); assert.equal(await at(), was);
	await drag(page, [340, 500], [60, 505]);
	assert.equal(await shown(), true, "a swipe left on the chat opens it"); assert.deepEqual(await box(), b);
	assert.deepEqual(errors, []);
});

test("iPhone, keyboard open: the sheet sits above the keyboard, also while a field in the sheet has it", async t => {
	const { page, errors, box, at, shown } = await open(t, 402, H), K = 336;
	const keyboard = k => page.evaluate(k => { window.fakeKeyboard = k; visualViewport.dispatchEvent(new Event("resize")); }, k);
	const above = async (k, why) => { const b = await box(); assert.equal(Math.round(b.y + b.height), H - k, why); assert.ok(Math.abs(b.height - (H - k) * .68) <= 1, `${why}: ${b.height} px high`); };
	// iOS leaves the focus in the message box when a button is tapped; Chromium moves it, which would end the keyboard.
	await page.evaluate(() => document.addEventListener("mousedown", e => { if (e.target.closest("button")) e.preventDefault(); }, true));
	await page.locator("#input").tap(); await keyboard(K);
	// The chat settles for the smaller screen first (22-send keeps its end in view); then the reader scrolls.
	await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
	await page.evaluate(() => { setFollow(false); document.querySelector("[data-step-run=a10]").scrollIntoView({ block: "center" }); });
	const was = await at();
	await page.locator("[data-step-run=a10]").tap(); await page.locator('#inspSteps [data-step="r10s0"]').waitFor();
	await above(K, "above the keyboard"); assert.equal(await at(), was);
	if (process.env.SHOTS) {
		await page.evaluate(k => { const d = document.createElement("div"); d.id = "fakeKb"; d.textContent = "keyboard (drawn by the test)"; d.style.cssText = `position:fixed;inset:auto 0 0;height:${k}px;z-index:99;background:#d3dae0;color:#555;display:grid;place-items:center`; document.body.append(d); }, K);
		await shot(page, "402-keyboard"); await page.evaluate(() => document.getElementById("fakeKb").remove());
	}
	await page.locator("#inspector [data-insp-tab=info]").tap(); await page.locator("#inspInfo").waitFor();
	await page.touchscreen.tap(200, 60);
	assert.equal(await shown(), false); assert.equal(await at(), was);
	await page.evaluate(() => { inspGo({ type: "open" }); $("input").blur(); }); await keyboard(0); await above(0, "back down with the keyboard");
	await page.evaluate(() => { const f = document.createElement("textarea"); $("inspInfo").append(f); f.focus({ preventScroll: true }); }); await keyboard(K);
	await above(K, "a field in the sheet lifts it too");
	assert.deepEqual(errors, []);
});

for (const [name, width, height] of [["iPad portrait", 820, 1180], ["iPad", 1180, 820], ["monitor", 1920, 1080]]) test(`${name} ${width}: still the side panel, full height`, async t => {
	const { page, errors, box } = await open(t, width, height);
	await page.locator("[data-step-run=a11]").click(); await page.locator('#inspSteps [data-step="r11s0"]').waitFor();
	const b = await box();
	assert.deepEqual([b.y, b.height, b.x + b.width, b.width], [0, height, width, 280]);
	assert.deepEqual(await page.evaluate(() => { const s = getComputedStyle($("inspector")), q = getComputedStyle($("inspector").querySelector(".insp-tabs")); return [s.borderTopLeftRadius, q.position === "sticky", getComputedStyle($("shade")).backgroundColor === "rgba(0, 0, 0, 0)"]; }), ["0px", false, false]);
	await shot(page, width);
	assert.deepEqual(errors, []);
});
