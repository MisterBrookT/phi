// @area ui-phone @speed pr @deploy
// @passes-on-base repo split 1b: the test-only feed view (fyChat=false) is gone, rewritten to the real 4u chat; the failing-first check is tests/remote/web/flow-base-no-4u.test.mjs
// brook 11-09: "for the message, in ipad and iphone side, it should also occupy whole line, just like mac side pi in otty did.
// Ensure such consistency, and scan other not same (like bushi in reply could removed)." The Mac Pi TUI in Otty is the reference:
// every user and assistant message spans the whole chat column (no narrow bubble, no indent), and replies carry no dog avatar.
// The full list of web-vs-Mac differences is in the commit that added this test (/tmp/phi-wide-diffs.md).
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

for (const [layout, viewport] of [["iPad", { width: 1180, height: 820 }], ["iPhone", { width: 390, height: 844 }]]) {
	test(`Mac parity (${layout} ${viewport.width}): replies fill the chat column, his message too (a bubble on the right on the phone), no avatar`, async t => {
		const token = "m".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`;
		await fetch(`${base}/agent/parity`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "parity", cwd: "/tmp", busy: false, messages: [{ id: "u1", role: "user", text: "hi" }, { id: "a1", role: "assistant", text: "short" }, { id: "a2", role: "assistant", text: "second reply in the run" }, { id: "u2", role: "user", text: "again" }, { id: "a3", role: "assistant", text: "parity fixture", tools: [{ id: "t1", name: "bash", output: "ok" }] }] }) });
		const page = await (await browser.newContext({ viewport, hasTouch: true })).newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "parity"; });
		await page.goto(`${base}/#token=${token}`); await page.getByText("parity fixture").waitFor();
		await page.waitForTimeout(300);
		const r = await page.evaluate(() => {
			const col = document.querySelector("#messages"), cs = getComputedStyle(col), c = col.getBoundingClientRect();
			const left = c.left + parseFloat(cs.paddingLeft), right = c.right - parseFloat(cs.paddingRight);
			const tl = document.querySelector("#messages .tools>.tool");
			return { toolRadius: tl && getComputedStyle(tl).borderTopLeftRadius, left, right, avatars: document.querySelectorAll("#messages .av").length, msgs: [...document.querySelectorAll("#messages .msg.user, #messages .msg.assistant")].map(m => { const b = (m.querySelector(".bubble") || m).getBoundingClientRect(); return { key: m.dataset.key, user: m.classList.contains("user"), left: b.left, right: b.right }; }) };
		});
		assert.equal(r.msgs.length, 5);
		// brook 12-26: on the Mac and iPad his message is a full-width row, as in Pi; on the phone a small bubble at the right edge.
		for (const m of r.msgs) {
			if (m.user && viewport.width <= 760) assert.ok(m.left > r.left + (r.right - r.left) / 2, `${m.key}: a short message of his is a bubble on the right (${m.left})`);
			else assert.ok(Math.abs(m.left - r.left) <= 1, `${m.key} starts at ${m.left}, column at ${r.left}`);
			assert.ok(Math.abs(m.right - r.right) <= 1, `${m.key} ends at ${m.right}, column at ${r.right}`);
		}
		assert.equal(r.avatars, 0, "no avatar on replies");
		// The Mac paints each tool as a square full-width background block.
		assert.equal(r.toolRadius, "0px", "tool card is a square block");
		// 4u 11-09 (diff list item, OK'd): one blank line between messages, as on the Mac: the gap equals the reply's line height.
		const g = await page.evaluate(() => { const m = document.querySelector("#messages .msg.assistant"), cs = getComputedStyle(m.querySelector("p") || m); return { gap: parseFloat(getComputedStyle(m).marginBottom), line: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5 }; });
		assert.ok(Math.abs(g.gap - g.line) <= 1, `gap ${g.gap}px = one line ${g.line}px`);
	});
}

// brook 11-09 20:05 (live iPad shot): "I still see bushi (the dog icon). Synchronize with the Mac side." The Mac has no avatar
// anywhere: no face above any 4u reply, none in the 4u strip, feed, session list or an empty 4u, and no dog class in the page.
for (const [layout, viewport] of [["iPad", { width: 1180, height: 820 }], ["iPhone", { width: 390, height: 844 }]]) {
	test(`no dog avatar anywhere (${layout} ${viewport.width}): 4u replies, strip, feed, list, empty 4u, page html`, async t => {
		const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
		const dog = remoteAppHtml.match(/.{0,40}(fy-dog|class="av[ "]|\.av[{ .,]|shiba).{0,40}/i);
		assert.equal(dog, null, `no dog class names in the page: ${dog?.[0]}`);
		const token = "d".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
		const rows = [{ id: "c1", kind: "card", text: "Weekly review" }, { id: "c2", kind: "card", text: "WISE talk" }];
		const put = (id, b) => fetch(`${base}/agent/${id}`, { method: "PUT", headers: h, body: JSON.stringify({ cwd: "/tmp", named: true, busy: false, ...b }) });
		await put("phi-foryou", { name: "4u", messages: [{ id: "u", role: "user", text: "status?" }, { id: "a1", role: "assistant", text: "dog fixture one" }, { id: "a2", role: "assistant", text: "dog fixture two", tools: [{ id: "t", name: "bash", output: "ok" }] }], screen: [{ kind: "foryou", foryou: { count: rows.length, folded: false, rows } }] });
		await put("s1", { name: "work", messages: [{ id: "m", role: "user", text: "x" }] });
		const page = await (await browser.newContext({ viewport, hasTouch: true })).newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "phi-foryou"; localStorage.phiFyChat = "1"; localStorage.phiFyView = "chat"; });
		await page.goto(`${base}/#token=${token}`); await page.getByText("dog fixture two").waitFor(); await page.waitForTimeout(400);
		const faces = () => page.evaluate(() => [...document.querySelectorAll(".av, .fy-dog, [class*=shiba], #messages img, #messages svg, #liveStrip img, #liveStrip svg:not(.lv-ic svg):not(.lv-fold svg), #sessions img")]
			.filter(e => e.getBoundingClientRect().width > 0 && !e.closest(".tools,.activity,button.lv-ic,.lv-fold") && !e.matches("svg.coffee"))
			.map(e => e.tagName + "." + e.getAttribute("class") + " in " + (e.closest("[id]")?.id)));
		assert.deepEqual(await faces(), [], "4u chat + strip + list");
		const bubbles = await page.evaluate(() => [...document.querySelectorAll("#messages .msg.assistant")].map(m => m.firstElementChild?.tagName + "." + m.firstElementChild?.className));
		assert.ok(bubbles.every(b => !/av|img|svg/i.test(b)), `nothing above a reply: ${bubbles}`);
		await put("phi-foryou", { name: "4u", messages: [], screen: [] });
		await page.waitForTimeout(600);
		assert.deepEqual(await faces(), [], "empty 4u");
	});
}
