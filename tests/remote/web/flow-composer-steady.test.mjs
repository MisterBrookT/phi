// @area ui-phone @speed pr
// @passes-on-base 12-13: only the failure message changed (it prints the frames around a jump); same checks
// brook 11-26 (iPad 1180, 4u): "typing in the composer makes the main chat content jump/move while drafting."
// Sampled after every painted frame while typing (with the jobs status row and the todo/helper counts present):
// pinned at the end, the end sits at one fixed gap above the composer on every frame; reading higher up, a keystroke
// that adds no line moves nothing, and nothing ever moves down (no jump back). One case per layout.
// 11-01: typing a multi-line draft hid the end of the latest answer under the composer (iPad, ↓ showing). A scroll caused by
// the chat shrinking (the box growing) was read as the reader scrolling up, so following stopped. 11-01 iPad diag: a touch
// with no touchend left touching on; the first wrap from one line to two lost the bottom. So at the end no ↓ shows.
// A new line in the composer makes it taller. Reading higher up, the lines that were at the bottom of the chat must stay
// in view instead of sliding under the composer (brook: "the message hides as the input space grows").
// (brook 11-27, test audit step 5: flow-composer-grow and flow-input-grow merged here.)
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iphone: { width: 402, height: 874 }, ipad: { width: 1180, height: 820 }, monitor: { width: 1920, height: 1080 } };

for (const vp of Object.keys(LAYOUTS)) test(`composer (${vp} ${LAYOUTS[vp].width}): a growing draft does not jump the chat`, async t => {
	const hub = await startFakeHub(remoteAppHtml), w = hub.state.details.work;
	w.messages = Array.from({ length: 40 }, (_, i) => ({ id: "m" + i, role: i % 2 ? "assistant" : "user", text: `msg ${i} ` + "word ".repeat(50), timestamp: i }));
	w.screen.push({ kind: "status", status: { text: "1 background job running until 7h57m", kind: "jobs", spin: false } });
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const ctx = await browser.newContext({ viewport: LAYOUTS[vp], hasTouch: vp !== "monitor", reducedMotion: "reduce" });
	const page = await ctx.newPage();
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`); await settle(page);
	await page.click("#input");
	for (const mode of ["end", "reading"]) {
		await page.evaluate(() => { const i = document.getElementById("input"); i.value = ""; i.dispatchEvent(new Event("input")); });
		await page.waitForFunction(() => document.getElementById("input").value === "");
		// A finger touched the chat and never lifted (touchstart + touchmove, no touchend).
		if (vp !== "monitor") await page.evaluate(() => { const c = document.getElementById("chat"); c.dispatchEvent(new Event("touchstart")); c.dispatchEvent(new Event("touchmove")); });
		await page.evaluate(m => { const c = document.getElementById("chat"); if (m === "reading") { setFollow(false); c.scrollTop = 2000; } else { setFollow(true); c.scrollTop = c.scrollHeight; } }, mode);
		await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
		// After paint: a task queued from rAF runs once the frame (layout, ResizeObserver, paint) is done.
		await page.evaluate(() => { window.__f = []; window.__on = true; const tick = () => { if (!__on) return; setTimeout(() => { const ms = [...document.querySelectorAll("#messages [data-key]")], last = ms[ms.length - 1], top = ms.find(e => e.getBoundingClientRect().bottom > 5);
			__f.push({ gap: Math.round(document.getElementById("form").getBoundingClientRect().top - last.getBoundingClientRect().bottom), key: top.dataset.key, y: Math.round(top.getBoundingClientRect().top), ft: Math.round(document.getElementById("form").getBoundingClientRect().top) }); }, 0); requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
		for (let k = 0; k < 6; k++) { await page.keyboard.type("line " + k, { delay: 15 }); await page.keyboard.press("Shift+Enter"); await page.waitForTimeout(50); }
		await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
		await page.waitForFunction(() => __f.length > 3, null, { timeout: 30_000 }); // brook 12-01: frames, not time (rAF slows under load)
		const f = await page.evaluate(() => { __on = false; return __f; });
		assert.ok(f.length > 3, `frames sampled ${f.length}`);
		if (mode === "end") { const gaps = new Set(f.map(x => x.gap)); assert.equal(gaps.size, 1, `end: one fixed gap above the composer on every frame (${[...gaps]})`); assert.ok([...gaps][0] >= 0, "the end sits above the composer"); assert.equal(await page.locator("#toBottom").isHidden(), true, "still following: no ↓"); }
		else for (let k = 1; k < f.length; k++) {
			const a = f[k - 1], b = f[k], dy = a.key === b.key ? b.y - a.y : null;
			if (dy === null) continue;
			assert.ok(dy <= 0, `reading: nothing moves down (${a.y} -> ${b.y})`);
			/* brook 2026-12-11 (nightly red under load, -34 px): a keystroke that adds a line changes the textarea value at once but
			 * the composer grows a frame or more later, so equal line counts did not mean "nothing should move". The condition is the
			 * composer itself: while its top stays put (this and the two samples before), the chat must not move. */
			if (a.ft === b.ft && (f[k - 2]?.ft ?? a.ft) === a.ft) assert.equal(dy, 0, `reading: a keystroke that adds no line moves nothing (frames ${JSON.stringify(f.slice(Math.max(0, k - 4), k + 3))})`);
		}
	}
	await ctx.close();
});

// Moved from flow-composer-grow (brook 11-27, test audit step 5).
const lastBottom = () => { const w = document.createTreeWalker(document.getElementById("messages"), 4); let n; while ((n = w.nextNode())) if (n.data.includes("LASTLINE")) { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect().bottom; } };
const endVisible = page => page.waitForFunction(() => { const w = document.createTreeWalker(document.getElementById("messages"), 4); let n; while ((n = w.nextNode())) if (n.data.includes("LASTLINE")) { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect().bottom <= document.getElementById("form").getBoundingClientRect().y + 1; } return false; }, null, { timeout: 3000 }).catch(() => {});

test("Settings > This device shows the page build, so brook can check the iPad has the newest page without reloading", async t => {
	const hub = await startFakeHub(remoteAppHtml), browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const page = await browser.newPage({ viewport: LAYOUTS.ipad });
	await page.addInitScript(() => { window.PHI_BUILD = "testbuild1"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await page.evaluate(() => showAppearance());
	const nav = page.locator('[data-set-nav="device"]'); assert.equal(await nav.isHidden(), false);
	await nav.click();
	assert.match(await page.locator("#buildRow").textContent(), /Page build testbuild1/);
});

test("iPad: if follow is lost mid-draft, ↓ brings the end back, keeps the draft, and follows again; diagnostics stay quiet while all is well", async t => {
	const hub = await startFakeHub(remoteAppHtml), w = hub.state.details.work;
	w.messages = Array.from({ length: 30 }, (_, i) => ({ id: "m" + i, role: i % 2 ? "assistant" : "user", text: `msg ${i} ` + "word ".repeat(60), timestamp: i }));
	w.messages.push({ id: "last", role: "assistant", text: "end:\n\n- LASTLINE", timestamp: 31 });
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const page = await browser.newPage({ viewport: LAYOUTS.ipad, hasTouch: true });
	page.setDefaultTimeout(8000);
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await page.getByText("LASTLINE").waitFor(); await settle(page);
	await page.click("#input");
	await page.keyboard.type("first line"); await page.keyboard.press("Shift+Enter"); await page.keyboard.type("second line");
	assert.equal(await page.evaluate(() => window.phiDiagNow()), "", "quiet while following");
	// Scroll first and let the scroll event land, as a finger would: the page reads "was the reader at the end" from scroll
	// events, so with both in one step a late layout pass still saw the old position and followed again (failed 4 of 8 runs).
	await page.evaluate(() => new Promise(done => { const c = document.getElementById("chat"); c.addEventListener("scroll", () => requestAnimationFrame(done), { once: true }); c.scrollTop = 0; }));
	await page.evaluate(() => setFollow(false));
	assert.match(await page.evaluate(() => window.phiDiagNow()), /f0 tb1/, "reports when follow is lost while typing");
	await page.locator("#toBottom").click();
	await endVisible(page);
	const s = await page.evaluate(lastBottom), f = await page.locator("#form").boundingBox();
	assert.ok(s <= f.y + 1, `end visible again (${Math.round(s)} vs ${Math.round(f.y)})`);
	assert.equal(await page.locator("#toBottom").isHidden(), true);
	assert.equal(await page.inputValue("#input"), "first line\nsecond line", "draft kept");
	await page.keyboard.press("Shift+Enter"); await page.keyboard.type("third");
	await endVisible(page);
	assert.ok(await page.evaluate(lastBottom) <= (await page.locator("#form").boundingBox()).y + 1, "follows again as the draft grows");
});
