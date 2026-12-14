// @area ui-phone @speed pr
// @passes-on-base flaky-test repair (12-11): the race only shows on a slow CI box, so base passes when quiet
// brook 12-08 (CHANGELOG 11-25 workspace "Split"): "on iPad, in a split, ⌘[ and ⌘] make the two panes swap places on screen, while
// the focus seems to stay where it was. Expected (like Ghostty): the panes never move. Pane A stays on the left and B on the
// right, each showing what it showed before. Only the focus moves: the thin focus border goes to the other pane, typing goes
// there, and the inspector and sidebar follow it." The composer's draft stays with its pane. One case per layout (1180, 1920),
// on the same session (the default after ⌘D) and on different sessions.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { ipad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };

async function rig(t, vp) {
	const hub = await startFakeHub(remoteAppHtml), browser = await launch();
	// Long chats, so a pane scrolled to its top and one at the latest show different messages.
	for (const id of ["work", "ask"]) { const d = hub.state.details[id]; d.messages = Array.from({ length: 30 }, (_, i) => ({ id: `${id}-${i}`, role: i % 2 ? "assistant" : "user", text: `${id} message ${i}`, timestamp: 1794302401000 + i })); }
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
/* What is on screen, left to right: each pane's session, tab, chat scroll ("latest" or the first message showing; the
   picture has no composer, so a pane at the latest scrolls by a different amount), top edge of its content, border and focus. */
// The split is saved and its picture drawn a moment after the key, so wait for both before reading (CI flake: phiWs.split still null).
const sides = async page => { await page.waitForFunction(() => { try { return JSON.parse(localStorage.phiWs).split && document.querySelector("#wsOtherPane") && document.querySelector("main.main"); } catch { return false; } }); return sidesNow(page); };
const sidesNow = page => page.evaluate(() => {
	const live = document.querySelector("main.main"), pic = document.querySelector("#wsOtherPane"), sp = JSON.parse(localStorage.phiWs).split;
	const one = el => {
		const isLive = el === live, r = el.getBoundingClientRect(), chat = isLive ? document.querySelector("#chat") : el.querySelector("[data-ws-other-body]");
		return {
			x: Math.round(r.x), live: isLive,
			session: isLive ? current.id : sp[sp.focus === "a" ? "b" : "a"],
			tab: isLive ? wsFocused().key : el.querySelector(".ws-tab.on")?.dataset.wsOtherTab,
			top: Math.round(chat.getBoundingClientRect().top), shows: chat.scrollTop + chat.clientHeight >= chat.scrollHeight - 2 ? "latest" : (() => { const t = chat.getBoundingClientRect().top; return [...chat.querySelector(".inner").children].find(m => m.dataset.key && m.getBoundingClientRect().bottom > t + 1)?.dataset.key; })(),
			border: getComputedStyle(el, "::after").borderTopWidth !== "0px" && getComputedStyle(el, "::after").content !== "none",
			overlay: getComputedStyle(el, "::after").content !== "none" && getComputedStyle(el, "::after").opacity === "1" && !/, 0\)$|transparent/.test(getComputedStyle(el, "::after").backgroundColor),
			active: el.contains(document.activeElement),
		};
	};
	return [one(live), one(pic)].sort((a, b) => a.x - b.x);
});
const keep = (s, label) => s.map(({ session, tab, shows, top }) => ({ session, tab, shows, top, label }));

for (const vp of ["ipad", "monitor"]) for (const mode of ["same", "different"]) test(`split focus (${vp} ${LAYOUTS[vp].width}, ${mode} session): ⌘[ ⌘] move only the focus; panes, content, scroll and drafts stay`, async t => {
	const { page, errors } = await rig(t, vp);
	await page.keyboard.press("Meta+D"); await settle(page);
	if (mode === "different") { await page.keyboard.press("Meta+BracketLeft"); await settle(page); await page.evaluate(() => open("ask")); await settle(page); await page.keyboard.press("Meta+BracketRight"); await settle(page); }
	// Pane A (left) scrolled to the top, pane B (right) at the bottom: a swap would show.
	await page.click("#input"); await page.keyboard.type("draft for B");
	await page.keyboard.press("Meta+BracketLeft"); await settle(page);
	await page.keyboard.type("draft for A");
	const box = await page.locator("#chat").boundingBox();
	await page.mouse.move(box.x + box.width / 2, box.y + 100); await page.mouse.wheel(0, -3000); await page.waitForFunction(() => document.querySelector("#chat").scrollTop === 0); await settle(page);
	await page.focus("#input");
	await page.keyboard.press("Meta+BracketRight"); await settle(page);
	await page.evaluate(() => { const c = document.querySelector("#chat"); c.scrollTop = c.scrollHeight; }); await settle(page);
	const start = await sides(page);
	assert.equal(start[0].session, mode === "same" ? "work" : "ask");
	if (mode === "same") assert.notEqual(start[0].shows, start[1].shows, "A shows the first message, B a later one: a swap would show");
	for (const [key, focused] of [["Meta+BracketLeft", 0], ["Meta+BracketRight", 1], ["Meta+BracketLeft", 0]]) {
		// The key works while the input has focus (keydown in the textarea).
		assert.equal(await page.evaluate(() => document.activeElement?.id), "input");
		await page.keyboard.press(key); await settle(page);
		const now = await sides(page);
		assert.deepEqual(keep(now, key), keep(start, key), `${key}: each pane keeps its side, session, tab, first message shown and top edge`);
		// brook 12-10 (Otty look): with a mouse (monitor) no pane has a border; the unfocused pane is dimmed. iPad keeps the border.
		if (vp === "monitor") { assert.deepEqual(now.map(s => s.border), [false, false], `${key}: no focus border`); assert.deepEqual(now.map(s => s.overlay), [focused !== 0, focused !== 1], `${key}: the overlay is on the unfocused pane`); }
		else assert.deepEqual(now.map(s => s.border), [focused === 0, focused === 1], `${key}: the focus border is on the focused pane`);
		assert.deepEqual(now.map(s => s.active), [focused === 0, focused === 1], `${key}: activeElement is in the focused pane`);
		assert.equal(await page.inputValue("#input"), focused === 0 ? "draft for A" : "draft for B", `${key}: the draft stays with its pane`);
	}
	assert.deepEqual(errors, []);
});
