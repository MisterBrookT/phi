// @area ui-phone @speed pr
// @passes-on-base 12-26: opens the page with the shared settle(), which waits for its data; same behaviour checked
// brook 2026-12-18 (otty top 5, item 3 inbox): "one page/panel listing what every session is doing: working / needs you /
// waiting on X / background jobs, from the existing board ('groups' event) and needs data only. Opens from the sidebar or a
// key; a row opens that session." Like Otty's Inbox ("what every tab is doing").
// Rule: at iPhone 402, iPad 1180 and monitor 1920, the Inbox key (keymap id inbox) opens one panel inside the viewport. It
// lists every session of the board (subagents are not rows), the ones that need brook first with the same needs-you mark
// the sidebar draws (a question, a 4u card, a run that asks or failed), then working, waiting for another session or a run
// to finish, background jobs, idle. "Nothing needs you right now." when nothing does. A row opens its session and closes
// the panel; Esc closes it; the sidebar's long-press Shortcuts menu and the palette list it.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");

const s = (id, name, o = {}) => ({ id, name, cwd: "/tmp/" + id, kind: "session", busy: false, waiting: 0, ...o });
const BOARD = {
	sessions: [
		s("work", "phi split"),
		s("ask", "release notes", { busy: true, asks: "Ship it today?" }),
		s("phi-foryou", "4u", { waiting: 2 }),
		s("empty", "fresh", { busy: true }),
		s("kid", "worker", { kind: "subagent", parent: "work", busy: true, run: "r1" }),
	],
	groups: [], runs: [{ id: "r1", name: "review", label: "review: check", status: "running", session: "work", agents: ["kid"], asks: false }],
	needs: [{ session: "ask", text: "Ship it today?" }],
};
const QUIET = { ...BOARD, sessions: BOARD.sessions.map(x => ({ ...x, asks: undefined })), needs: [] };

for (const [layout, viewport, touch] of [["iPhone", { width: 402, height: 874 }, true], ["iPad", { width: 1180, height: 820 }, true], ["monitor", { width: 1920, height: 1080 }, false]]) {
	test(`inbox: what every session is doing, needs you first; a row opens it (${layout} ${viewport.width})`, async t => {
		const hub = await startFakeHub(remoteAppHtml), browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		hub.extra = { "/api/groups": () => BOARD };
		const ctx = await browser.newContext({ viewport, hasTouch: touch, reducedMotion: "reduce", colorScheme: "dark", locale: "en-US" });
		const page = await ctx.newPage(), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.clock.setFixedTime(new Date(STATE.now));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
		await settle(page);
		hub.send("groups", BOARD);
		await page.waitForFunction(() => sideBoard?.needs?.length === 1);
		// The key the page shows for it, pressed for real.
		const key = await page.evaluate(() => { const x = keyEntries().find(y => y.id === "inbox"); return x ? keyShown(x) : ""; });
		assert.ok(key, "an Inbox entry in the one keymap");
		const pw = key.split("+").map(k => ({ Meta: "Meta", Ctrl: "Control", Alt: "Alt", Shift: "Shift" })[k] || k).join("+");
		await page.locator("#input").blur();
		await page.keyboard.press(pw);
		await page.waitForSelector("#inbox:not([hidden])");
		await settle(page);
		const m = await page.evaluate(() => {
			const box = document.getElementById("inbox"), r = box.getBoundingClientRect();
			const rows = [...box.querySelectorAll("[data-inbox]")].map(b => ({ id: b.dataset.inbox, text: b.innerText.replace(/\s+/g, " ").trim(), needs: !!b.querySelector(".state.needs") }));
			return { r: { x: r.x, y: r.y, right: r.right, bottom: r.bottom }, rows, heads: [...box.querySelectorAll(".inbox-h")].map(h => h.textContent), focus: document.activeElement?.dataset?.inbox || "" };
		});
		assert.ok(m.r.x >= 0 && m.r.y >= 0 && m.r.right <= viewport.width && m.r.bottom <= viewport.height, `inside the viewport: ${JSON.stringify(m.r)}`);
		assert.deepEqual(m.rows.map(r => r.id), ["ask", "empty", "work", "phi-foryou"], "needs you, working, waiting, background; no subagent row");
		assert.deepEqual(m.heads, ["Needs you", "Working", "Waiting", "Background"]);
		const row = id => m.rows.find(r => r.id === id);
		assert.match(row("ask").text, /release notes.*Ship it today\?/);
		assert.equal(row("ask").needs, true, "the sidebar's needs-you mark");
		assert.match(row("empty").text, /fresh.*Working/);
		assert.match(row("work").text, /phi split.*Waiting for worker to finish.*Waiting for review: check/);
		assert.match(row("phi-foryou").text, /4u.*2 background jobs running/);
		assert.equal(m.focus, "ask", "the first row has the focus");
		// The palette and the sidebar's long-press Shortcuts menu list it.
		assert.ok(await page.evaluate(() => keyPaletteItems().some(x => x.id === "inbox")), "in the palette");
		assert.ok(await page.evaluate(() => keyEntries().find(x => x.id === "inbox").menu), "in the sidebar Shortcuts menu");
		// A row opens its session and closes the panel.
		await page.click('#inbox [data-inbox="empty"]');
		await page.waitForFunction(() => active === "empty" && document.getElementById("inbox").hidden);
		// Esc closes it; with nothing waiting on brook it says so.
		hub.send("groups", QUIET);
		await page.waitForFunction(() => sideBoard?.needs?.length === 0);
		await page.keyboard.press(pw);
		await page.waitForSelector("#inbox:not([hidden])");
		assert.match(await page.locator("#inbox").innerText(), /Nothing needs you right now\./);
		await page.keyboard.press("Escape");
		await page.waitForFunction(() => document.getElementById("inbox").hidden);
		assert.deepEqual(errors, []);
	});
}
