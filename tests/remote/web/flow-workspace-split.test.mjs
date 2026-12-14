// @area ui-phone @speed pr
// @passes-on-base 12-10 CI timing flakes: waits on conditions instead of fixed times; same behaviour checked
// brook 11-26 ("#7 split could add"; CHANGELOG 11-25 workspace "Split"): "Cmd+D splits the main area into two panes side by side
// (like Mac Terminal); the new pane starts with the same session's chat; each pane has its own tabs; one pane is focused
// (thin plain border, no decorative dots); the inspector follows the focused pane's session; clicking a helper/job in the
// inspector opens the tab in the focused pane. Cmd+W closes the focused tab [brook 12-13: ⌘W like Otty; ⌃⇧W in a desktop browser, ⌃W on an iPad]; closing a pane's last tab closes the pane.
// Only when width >= 900 px; on iPhone Cmd+D does nothing; rotating below 900 merges pane B's tabs into A. Layout per device
// in localStorage. Choosing another session in the sidebar opens it in the focused pane." One case per layout.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iphone: { width: 402, height: 874, mobile: true }, ipad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };
const now = Date.parse(STATE.now);

async function rig(t, vp) {
	const hub = await startFakeHub(remoteAppHtml), w = hub.state.details.work;
	w.helpers = [{ id: "run-a", agent: "worker", task: "split css", running: true, startedAt: now - 95_000 }];
	w.jobList = [];
	hub.state.details.ask.helpers = [{ id: "run-z", agent: "scout", task: "ask things", running: false, state: "done" }];
	hub.extra = { "/api/sessions/work/helper/run-a": () => ({ id: "run-a", agent: "worker", task: "split css", running: false, messages: [{ id: "h2", role: "assistant", text: "Done splitting", html: "<p>Done splitting</p>", timestamp: 2 }] }) };
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const v = LAYOUTS[vp];
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	return { page, errors };
}
// 12-10 CI flake: fixed settle(page, ms) waits replaced by waiting on the state each step asserts.
const wsIs = (page, f) => page.waitForFunction(f, null, { timeout: 10_000 });
const st = page => page.evaluate(() => JSON.parse(localStorage.phiWs || "{}"));

test("split (iphone 402): ⌘D does nothing", async t => {
	const { page, errors } = await rig(t, "iphone");
	await page.keyboard.press("Meta+D"); await settle(page);
	assert.equal(await page.isVisible("#wsOtherPane"), false);
	assert.equal((await st(page)).split ?? null, null);
	assert.deepEqual(errors, []);
});

for (const vp of ["ipad", "monitor"]) test(`split (${vp} ${LAYOUTS[vp].width}): ⌘D, focus, inspector follows, helper opens in focused pane, last tab closes pane, merge below 900`, async t => {
	const { page, errors } = await rig(t, vp);
	await page.keyboard.press("Meta+D"); await wsIs(page, () => !!document.querySelector("#wsOtherPane")?.offsetParent); await settle(page);
	assert.equal(await page.isVisible("#wsOtherPane"), true, "two panes");
	const a = await page.locator("#wsOtherPane").boundingBox(), b = await page.locator("main.main").boundingBox();
	assert.ok(a.x < b.x && Math.abs(a.y - b.y) < 2, "side by side: the new pane (focused) on the right");
	assert.ok(a.width > 250 && b.width > 250);
	assert.match(await page.textContent("#wsOtherPane"), /phi split/, "the new pane starts with the same session's chat");
	assert.equal((await st(page)).split.focus, "b");
	assert.doesNotMatch(await page.textContent("#wsTabs"), /[•●◉]/);
	// Helper opens in the focused pane (B); pane A keeps only its chat.
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	await page.click('[data-insp-helper="run-a"]'); await wsIs(page, () => /Done splitting/.test(document.querySelector("#wsPane")?.textContent ?? "")); await settle(page);
	assert.match(await page.textContent("#wsPane"), /Done splitting/);
	assert.equal(await page.locator("#wsOtherPane [data-ws-other-tab]").count(), 1, "pane A has its own tabs");
	// Focus pane A by clicking it; the sidebar choice opens in A; the inspector follows.
	await page.click("#wsOtherPane [data-ws-other-body]"); await wsIs(page, () => JSON.parse(localStorage.phiWs || "{}").split?.focus === "a"); await settle(page);
	assert.equal((await st(page)).split.focus, "a");
	const left = await page.locator("main.main").boundingBox();
	assert.ok(left.x < (await page.locator("#wsOtherPane").boundingBox()).x, "A stays on the left");
	await page.evaluate(() => open("ask")); await wsIs(page, () => JSON.parse(localStorage.phiWs || "{}").split?.a === "ask" && /scout/.test(document.querySelector("#inspector")?.textContent ?? "")); await settle(page);
	assert.equal((await st(page)).split.a, "ask", "sidebar choice opens in the focused pane");
	assert.equal((await st(page)).split.b, "work");
	assert.match(await page.textContent("#inspector"), /scout/, "inspector follows the focused pane's session");
	assert.doesNotMatch(await page.textContent("#inspector"), /worker/);
	// Back to B: ⌘W closes the helper tab, then the last tab closes pane B.
	await page.keyboard.press("Meta+BracketRight"); await wsIs(page, () => JSON.parse(localStorage.phiWs || "{}").split?.focus === "b"); await settle(page);
	assert.equal((await st(page)).split.focus, "b", "⌘] focuses the next pane");
	const half = (await page.locator("main.main").boundingBox()).width;
	await page.keyboard.press("Meta+Shift+Enter"); await settle(page);
	assert.equal(await page.isVisible("#wsOtherPane"), false, "⌘⇧↩ zooms the focused pane");
	assert.ok((await page.locator("main.main").boundingBox()).width > half * 1.5, "to the full width");
	await page.keyboard.press("Meta+Shift+Enter"); await settle(page);
	assert.equal(await page.isVisible("#wsOtherPane"), true, "and back");
	assert.match(await page.textContent("#inspector"), /worker/);
	await page.keyboard.press("Meta+KeyW"); await settle(page);
	assert.equal(await page.isVisible("#wsPane"), false, "⌘W closed the focused tab");
	assert.equal(await page.isVisible("#wsOtherPane"), true);
	await page.keyboard.press("Control+Shift+KeyW"); await settle(page);
	assert.equal(await page.isVisible("#wsOtherPane"), false, "last tab closes the pane");
	assert.equal((await st(page)).split ?? null, null);
	assert.equal(await page.evaluate(() => current.id), "ask", "pane A remains, on its session");
	await page.evaluate(() => open("work")); await wsIs(page, () => current.id === "work"); await settle(page);
	// Per device: split survives reload; below 900 B's tabs merge into A.
	await page.keyboard.press("Meta+D"); await settle(page);
	await page.click('[data-insp-helper="run-a"]'); await settle(page);
	await page.reload(); await wsIs(page, () => !!document.querySelector("#wsOtherPane")?.offsetParent); await settle(page);
	assert.equal(await page.isVisible("#wsOtherPane"), true, "layout kept per device");
	await page.setViewportSize({ width: 800, height: 900 }); await wsIs(page, () => !document.querySelector("#wsOtherPane")?.offsetParent); await settle(page);
	assert.equal(await page.isVisible("#wsOtherPane"), false);
	const s = await st(page);
	assert.equal(s.split ?? null, null);
	assert.deepEqual(s.tabs.work.map(t => t.id), ["run-a"], "B's tabs merged into A");
	assert.deepEqual(errors, []);
});
