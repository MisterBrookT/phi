// @area ui-phone @speed pr
// @passes-on-base reading mode (where the key hint showed) is a Mac-terminal state the page test cannot enter; the change only drops the hint text (brook 12-05)
// brook 2026-12-04 (ChatGPT iOS screenshot): "the message box clean like ChatGPT: idle = one slim pill (~44px, fully
// rounded) with '+' at left and 'Message Pi', nothing else. Typing: the pill grows, text on top, a bottom row with '+'
// left and a round filled send (arrow up) right; send only with text; while Pi runs the same spot is stop. Remove the
// context ring and the model (✦) button from the composer; model/thinking stay reachable (the + menu, the strip's model
// text); context % stays in the strip text. No mic. Much smaller: buttons ~32-36px, the conversation's font size. One-tap
// focus. iPhone/iPad/monitor all."
import assert from "node:assert/strict";
import test from "node:test";
import { launch, openPage, settle, startFakeHub, VIEWPORTS } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iphone: 402, ipad: 1180, mac: 1920 };
const shown = (page, sel) => page.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden").length, sel);

for (const [vp, width] of Object.entries(LAYOUTS)) {
	test(`composer pill at ${width}px: idle one row (+, input), one line keeps one row with send, wrapping grows it, running shows stop, model via + and strip, tap focuses`, { timeout: 60000 }, async t => {
		const hub = await startFakeHub(remoteAppHtml), browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const was = VIEWPORTS[vp].width; VIEWPORTS[vp].width = width; t.after(() => { VIEWPORTS[vp].width = was; });
		const { page, errors } = await openPage(browser, hub, vp);
		page.setDefaultTimeout(10000);

		// No ring, no model button anywhere in the composer.
		assert.equal(await page.locator("#form .box #ctxRing, #form .box .ctx-ring, #form .box #modelChip, #form .box .model-chip").count(), 0, "no context ring or model button in the composer");
		assert.equal(await page.locator("#form .box #mic, #form .box .mic").count(), 0, "no mic");

		// Idle: one slim, fully rounded row with only + and the input.
		const idle = await page.evaluate(() => {
			const box = document.querySelector("#form .box"), r = box.getBoundingClientRect(), cs = getComputedStyle(box);
			const kids = [...box.querySelectorAll("button,textarea")].filter(e => e.getClientRects().length).map(e => e.id);
			const mid = e => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; };
			return { h: r.height, radius: parseFloat(cs.borderTopLeftRadius), kids, sameRow: Math.abs(mid(document.getElementById("attach")) - mid(document.getElementById("input"))) < 4, plus: document.getElementById("attach").getBoundingClientRect().height, placeholder: document.getElementById("input").placeholder };
		});
		assert.deepEqual(idle.kids.sort(), ["attach", "input"], "idle: only + and the input");
		assert.ok(idle.h >= 38 && idle.h <= 50, `idle pill ~44px tall (got ${idle.h})`);
		assert.ok(idle.radius >= idle.h / 2 - 1, "fully rounded");
		assert.ok(idle.sameRow, "+ and the input share one row");
		assert.ok(idle.plus >= 30 && idle.plus <= 36, `+ is compact (got ${idle.plus})`);
		assert.equal(idle.placeholder, "Message Pi", "placeholder is just Message Pi, no key hints (brook 12-05)");
		const blurred = await page.evaluate(() => { const i = document.getElementById("input"); i.blur(); document.body.focus(); i.dispatchEvent(new Event("blur")); if (typeof updateSend === "function") updateSend(); return i.placeholder; });
		assert.equal(blurred, "Message Pi", "reading mode (box not focused) shows no key hints either (brook 12-05)");

		// One tap focuses the input; nothing covers it.
		const top = await page.evaluate(() => { const r = document.getElementById("input").getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.id; });
		assert.equal(top, "input", "nothing covers the textarea");
		await (VIEWPORTS[vp].mobile ? page.tap("#input") : page.click("#input"));
		assert.equal(await page.evaluate(() => document.activeElement?.id), "input", "one tap focuses it");

		// brook 12-12: one line of text stays one pill: +, text, send on one row.
		await page.keyboard.type("hello");
		await settle(page);
		const geo = () => page.evaluate(() => {
			const r = id => document.getElementById(id).getBoundingClientRect(), box = document.querySelector("#form .box");
			const send = document.getElementById("send"), cs = getComputedStyle(send);
			return { grow: box.classList.contains("grow"), input: r("input"), plus: r("attach"), send: r("send"), box: box.getBoundingClientRect(), visible: send.getClientRects().length > 0, disabled: send.disabled, bg: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius) };
		});
		const mid = b => b.top + b.height / 2;
		const one = await geo();
		assert.ok(one.visible && !one.disabled, "send shows with text");
		assert.equal(one.grow, false, "one line: still the single-row pill");
		assert.ok(Math.abs(mid(one.plus) - mid(one.input)) < 4 && Math.abs(mid(one.send) - mid(one.input)) < 4, "+, text and send share one row");
		assert.ok(one.plus.right <= one.input.left + 1 && one.send.left >= one.input.right - 1, "+ left of the text, send right of it");
		assert.ok(one.box.height <= 50, `one line keeps the slim pill (got ${one.box.height})`);
		assert.ok(one.send.height >= 30 && one.send.height <= 36, `send is compact (got ${one.send.height})`);
		assert.ok(one.radius >= one.send.height / 2 - 1, "send is a circle");
		assert.notEqual(one.bg, "rgba(0, 0, 0, 0)", "send is filled");

		// The text wraps: text on top, a bottom row with + left and send right. Typing one character at a time across the wrap
		// point switches once and never flips back (the wider two-row text area would fit the line again).
		const states = [];
		for (let i = 0; i < 200; i++) { await page.keyboard.type("w"); states.push(await page.evaluate(() => { const b = document.querySelector("#form .box"), a = b.classList.contains("grow"); updateSend(); updateSend(); return a === b.classList.contains("grow") ? a : "flip"; })); if (states.length > 10 && states.slice(-10).every(Boolean)) break; }
		assert.ok(!states.includes("flip"), "the layout is stable on its own (no flip-flop on re-measure)");
		const first = states.indexOf(true);
		assert.ok(first > 0, "the box grows once the text wraps");
		assert.ok(states.slice(first).every(Boolean), `once wrapped it stays grown while typing on (${states.join("")})`);
		const typed = await geo();
		assert.ok(typed.plus.top >= typed.input.bottom - 2 && typed.send.top >= typed.input.bottom - 2, "+ and send sit under the text");
		assert.ok(Math.abs(typed.plus.top - typed.send.top) < 2, "on one bottom row");
		assert.ok(typed.plus.left < typed.box.left + 20 && typed.send.right > typed.box.right - 20, "+ left, send right");
		// Back to one line: back to the pill. A new line grows it even when short.
		for (let i = 0; i < first + 1; i++) await page.keyboard.press("Backspace");
		assert.equal((await geo()).grow, false, "deleting back to one line returns to the pill");
		await page.fill("#input", "a\nb");
		assert.equal((await geo()).grow, true, "a new line grows the box");

		// Cleared: back to idle, no send.
		await page.fill("#input", "");
		assert.equal(await shown(page, "#send"), 0, "no send without text");

		// Running: the same spot is stop.
		await page.evaluate(() => { current.busy = true; updateSend(); });
		assert.equal(await shown(page, "#stop"), 1, "stop while Pi runs");
		assert.equal(await shown(page, "#send"), 0);
		await page.evaluate(() => { current.busy = false; updateSend(); });

		// Model and thinking: from the + menu, and from the strip's model text.
		await page.evaluate(() => document.activeElement?.blur());
		await (VIEWPORTS[vp].mobile ? page.tap("#attach") : page.click("#attach")); await settle(page);
		const item = page.locator('#actions [data-action="model"]');
		assert.equal(await item.isVisible(), true, "Model in the + menu");
		await item.click(); await settle(page);
		assert.equal(await page.locator("#ncMenu").isVisible(), true, "the model menu opens (brook 2026-12-28: one menu everywhere)");
		assert.ok(await page.locator("#ncMenu [data-act=level]").count() > 0, "thinking levels there too");
		await page.evaluate(() => ncMenuClose());
		await page.locator("#piFooter .pf-model").click(); await settle(page);
		assert.equal(await page.locator("#ncMenu").isVisible(), true, "the strip's model text opens it too");
		assert.deepEqual(errors, []);
	});
}
