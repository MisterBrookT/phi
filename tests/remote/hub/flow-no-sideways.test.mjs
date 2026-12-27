// @area ui-phone @speed pr
// @passes-on-base test repair (12-09): the code changed on purpose or the test's setup was stale (CHANGELOG 2026-12-09)
// brook, 2026-11-22 (iPhone screen recording): "The page is not stable: the whole chat view moves sideways when I drag, and the
// page wobbles horizontally. Make it behave like the ChatGPT app." The content never drags or rubber-bands horizontally,
// vertical scrolling stays, and the only horizontal gesture is the swipe that opens the sidebar.
// Rules: no element is wider than the viewport; html and body clip horizontal overflow and stop horizontal overscroll;
// (#chat is the conversation; a wide file in its own tab may scroll sideways)
// a horizontal touch drag on the chat leaves scrollX at 0 and the chat in place; a right swipe still opens the sidebar.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const token = "s".repeat(32);
const long = "https://example.com/" + "averyveryverylongunbrokenpathsegment".repeat(8);
const code = "```\n" + "const x = " + "'wide'+".repeat(80) + "1\n```";

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`no sideways drag (${layout} ${viewport.width})`, async t => {
		const hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		const messages = [{ id: "m", role: "user", text: "steady fixture" }, { id: "a", role: "assistant", text: long }, { id: "b", role: "assistant", text: code },
			...Array.from({ length: 30 }, (_, i) => ({ id: "r" + i, role: i % 2 ? "assistant" : "user", text: "row " + i })),
			// a chat card on the live page, 12-27: its link was cut off at 402
			{ id: "c", role: "system", text: "", html: `<div class="msgcard mc-chat"><div class="mc-head"><b>tools</b></div><div class="mc-body rich"><p><a href="${long}">${long}</a></p></div></div>` }];
		await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "w", named: true, cwd: "/tmp", busy: false, messages }) });
		const page = await (await browser.newContext({ viewport, hasTouch: true, isMobile: viewport.width < 800 })).newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
		await page.goto(`${base}/#token=${token}`); await page.getByText("row 29", { exact: true }).waitFor();
		const r = await page.evaluate(() => {
			const vw = document.documentElement.clientWidth, wide = [];
			for (const el of document.body.querySelectorAll("*")) { const b = el.getBoundingClientRect(); if (!b.width || !el.getClientRects().length) continue; if (el.closest(".list,.files-panel,[hidden]")) continue; if (b.right > vw + 0.5 || b.left < -0.5) { let clipped = false; for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const ox = getComputedStyle(p).overflowX; if (ox !== "visible") { const pb = p.getBoundingClientRect(); if (pb.left >= -0.5 && pb.right <= vw + 0.5) { clipped = true; break; } } } if (!clipped) wide.push(el.tagName + "." + el.className + " " + Math.round(b.left) + ".." + Math.round(b.right)); } }
			const h = getComputedStyle(document.documentElement), b = getComputedStyle(document.body);
			const c = document.querySelector("#chat"); return { links: c.querySelectorAll(".msgcard a").length, cut: [...c.querySelectorAll(".bubble a, .msgcard a")].filter(x => x.getBoundingClientRect().right > c.getBoundingClientRect().right).length, chatOX: getComputedStyle(c).overflowX, chatW: c.scrollWidth - c.clientWidth, wide: wide.slice(0, 5), scrollW: document.documentElement.scrollWidth, vw, hx: h.overflowX, bx: b.overflowX, ho: h.overscrollBehaviorX, bo: b.overscrollBehaviorX };
		});
		assert.equal(r.links, 1, "the card is drawn"); assert.equal(r.cut, 0, "a long link wraps, in an answer and in a card");
		assert.deepEqual(r.wide, [], "nothing pokes out past the viewport");
		assert.match(r.chatOX, /hidden|clip/, "the chat scrolls only vertically"); assert.ok(r.chatW <= 0, `chat has ${r.chatW}px sideways range`);
		assert.ok(r.scrollW <= r.vw, `page scrollWidth ${r.scrollW} > ${r.vw}`);
		for (const k of ["hx", "bx"]) assert.match(r[k], /hidden|clip/, `${k} clips: ${JSON.stringify(r)}`);
		for (const k of ["ho", "bo"]) assert.equal(r[k], "none", `${k} no rubber band`);
		const cdp = await page.context().newCDPSession(page);
		const drag = async (x0, x1, y) => {
			await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] });
			for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + (x1 - x0) * i / 10, y }] });
			await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		};
		const chatBox = () => page.evaluate(() => { const c = document.querySelector("#chat").getBoundingClientRect(); return { x: c.left, w: c.width, sx: scrollX, cx: document.querySelector("#chat").scrollLeft }; });
		const before = await chatBox(), y = viewport.height / 2;
		await drag(viewport.width * 0.8, viewport.width * 0.2, y); // leftward: on iPhone it drags the inspector in (#151, brook 12-08); the chat itself must not move
		await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
		await page.evaluate(() => ws.toggleInspector(false));
		const after = await chatBox();
		assert.equal(after.sx, 0, "window never scrolls sideways"); assert.equal(after.cx, 0, "chat never scrolls sideways");
		assert.equal(after.x, before.x, "chat did not move");
		if (viewport.width < 800) {
			await drag(20, viewport.width * 0.8, y);
			await page.waitForFunction(() => document.body.classList.contains("open"), null, { timeout: 2000 });
			assert.equal(await page.evaluate(() => scrollX), 0);
		}
	});
}
