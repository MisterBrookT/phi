// @area ui-phone @speed pr
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 2026-11-23 (phone sidebar v2): "Clean the sidebar. Model it on otty's sidebar: clean, quiet texture, little text."
// "Remove heading text like 'Sessions' and visible 'Settings' labels." "4u and learn should not be special ad-hoc rows.
// They show as ordinary sessions in the one list." "Per-session icon. The default for a pi session is the pi icon. Make the
// icon configurable per session ... settable from the session's existing menu." "Remove pin completely." "Remove the 'By
// line' grouping and the 'No line' bucket." "Keep ⌘1–9 working in the visible order."
// Rule: the sidebar has no heading or label words, only two icon buttons (Settings, New session) on top; one flat list of
// rows (no groups, no pins), where 4u and learn are ordinary rows: Pi sessions running another agent, listed when running,
// no special entries (same class as any session, 4u's count is its unread badge); each row starts with its icon (pi by default); the ⋯ menu offers icons and no Pin; the pick is stored on the
// Mac (phi.db kv session-icons) and comes back in /api/sessions; ⌘1…⌘9 follow the visible order. One case per layout.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { kvGet } from "../../../plugins/core/phidb.ts";

const shots = process.env.PHI_SHOTS;
for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`sidebar v2: quiet flat list, 4u/learn ordinary, per-session icon (${layout} ${viewport.width})`, async t => {
		const phiHome = mkdtempSync(join(tmpdir(), "phi-sbv2-"));
		const token = "v".repeat(32), hub = await startRemoteHub({ token, port: 0, home: "/Users/x", phiHome });
		const browser = await chromium.launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}` };
		for (const [id, name, cwd] of [["phi-foryou", "4u", "/Users/x"], ["s1", "phi", "/Users/x/workspace/tools/phi"], ["s2", "phd", "/Users/x/workspace/phd"], ["phi-learn", "learn", "/Users/x"]])
			await fetch(`${base}/agent/${id}`, { method: "PUT", headers: auth, body: JSON.stringify({ name, named: true, cwd, busy: false, messages: [{ id: "1", role: "user", text: `hi ${name}` }] }) });
		const page = await (await browser.newContext({ viewport, hasTouch: layout !== "monitor" })).newPage();
		const errors = []; page.on("pageerror", e => errors.push(e.message));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; localStorage.phiRemotePins = '["s2"]'; localStorage.phiGroupByLine = "1"; });
		await page.goto(`${base}/#token=${token}`); await page.getByText("hi phi").first().waitFor();
		if (layout === "iPhone") await page.evaluate(() => setDrawer(true));
		await page.locator('#sessions [data-id="phi-learn"]').waitFor();
		const side = await page.evaluate(() => {
			const a = document.querySelector("aside.list"), head = a.querySelector(".list-head");
			const rows = [...a.querySelectorAll("#sessions .row[data-id]")];
			return { headText: head.innerText.trim(), headButtons: [...head.querySelectorAll("button")].map(b => b.getAttribute("aria-label")),
				words: a.innerText, h: a.querySelectorAll("h1,h2").length, groups: a.querySelectorAll("#sessions .group").length,
				ids: rows.map(r => r.dataset.id), cls: [...new Set(rows.map(r => r.className.replace(/\bon\b/, "").trim()))], icons: rows.map(r => !!r.querySelector(".row-ic")),
				special: ["learnRow", "groupByLine"].filter(id => document.getElementById(id)).concat(a.querySelector(".fy-row,.new-session,.appearance-button") ? ["old-row"] : []),
				pins: localStorage.phiRemotePins ?? null, group: localStorage.phiGroupByLine ?? null, w: a.getBoundingClientRect().width, overflow: a.scrollWidth > a.clientWidth + 1 };
		});
		assert.equal(side.headText, "", "no heading words");
		assert.deepEqual(side.headButtons, ["Settings", "New session"], "two small icon controls");
		assert.doesNotMatch(side.words, /\bSessions\b|\bSettings\b|Pinned|No line|New session/, "no label text in the sidebar");
		assert.equal(side.h, 0); assert.equal(side.groups, 0, "no grouping");
		assert.deepEqual([...side.ids].sort(), ["phi-foryou", "phi-learn", "s1", "s2"], "4u and learn in the one list");
		assert.deepEqual(side.cls, ["row"], "every row the same kind");
		assert.ok(side.icons.every(Boolean), "every row has an icon");
		assert.deepEqual(side.special, [], "no special rows or toggles");
		assert.equal(side.pins, null, "old pin key dropped"); assert.equal(side.group, null, "old group key dropped");
		assert.equal(side.overflow, false);
		if (shots) await page.screenshot({ path: `${shots}/sidebar-v2-${layout}-${viewport.width}.png` });
		// Icon from the ⋯ menu; no Pin; stored on the Mac and sent back.
		// The drawer slides in on iPhone: wait until it rests at the left edge.
		await page.waitForFunction(() => { const r = document.querySelector("aside.list").getBoundingClientRect(); return r.left >= 0 && r.left < 1; });
		await page.locator('#sessions [data-more="s2"]').click({ force: true });
		const menu = await page.locator("#sheetBody").innerText();
		assert.doesNotMatch(menu, /\bPin\b|Unpin/);
		await page.locator('#sheetBody [data-icon="flask"]').click();
		await page.waitForFunction(() => document.querySelector('#sessions [data-id="s2"] .row-ic')?.innerHTML.includes("M8 3.5h4"));
		for (let i = 0; i < 50 && !kvGet("session-icons", {}, phiHome).s2; i++) await page.evaluate(() => new Promise(requestAnimationFrame));
		assert.deepEqual(kvGet("session-icons", {}, phiHome), { s2: "flask" });
		const list = await (await fetch(`${base}/api/sessions`, { headers: auth })).json();
		assert.equal(list.find(s => s.id === "s2").icon, "flask"); assert.equal(list.find(s => s.id === "s1").icon, undefined, "default pi: no stored value");
		// ⌘1–9: the visible order.
		if (layout === "monitor") {
			const ids = await page.$$eval("#sessions .row[data-id]", r => r.map(x => x.dataset.id));
			await page.keyboard.down("Meta");
			assert.equal(await page.locator(`#sessions [data-id="${ids[1]}"]`).getAttribute("data-num"), "2");
			await page.keyboard.press("2"); await page.keyboard.up("Meta");
			await page.waitForFunction(id => localStorage.phiRemoteSession === id, ids[1]);
		}
		assert.deepEqual(errors, []);
	});
}

test("icon endpoint: glyph names or one emoji only; empty resets", async t => {
	const phiHome = mkdtempSync(join(tmpdir(), "phi-sbv2-")), token = "w".repeat(32), hub = await startRemoteHub({ token, port: 0, phiHome });
	t.after(() => hub.close());
	const post = icon => fetch(`http://127.0.0.1:${hub.port}/api/sessions/a/icon`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ icon }) }).then(r => r.status);
	assert.equal(await post("🦊"), 200); assert.deepEqual(kvGet("session-icons", {}, phiHome), { a: "🦊" });
	assert.equal(await post("<b>"), 400); assert.equal(await post("a long text"), 400);
	assert.equal(await post(""), 200); assert.deepEqual(kvGet("session-icons", {}, phiHome), {});
});
