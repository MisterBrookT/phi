// @area ui-phone @speed pr
// @passes-on-base test repair (12-09): the code changed on purpose or the test's setup was stale (CHANGELOG 2026-12-09)
// brook 2026-12-08: "A compact sidebar and inspector like Otty: narrower defaults (sidebar about 240 and inspector about 280,
// keeping the drag-to-resize), smaller secondary text (session path lines, meta, inspector rows: one step below the chat
// size), tighter row padding, while keeping 44pt touch targets on touch devices. The chat keeps its size."
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { ipad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };

for (const vp of Object.keys(LAYOUTS)) test(`compact side panels (${vp} ${LAYOUTS[vp].width}): 240 / 280 wide, secondary text one step smaller, chat unchanged`, async t => {
	const hub = await startFakeHub(remoteAppHtml);
	hub.state.details.work.helpers = [{ id: "h1", agent: "worker", task: "css", running: true, startedAt: Date.parse(STATE.now) - 60_000 }];
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const v = LAYOUTS[vp];
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
	const page = await ctx.newPage();
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	const m = await page.evaluate(() => { const px = el => parseFloat(getComputedStyle(el).fontSize);
		return { side: document.querySelector("aside.list").getBoundingClientRect().width, insp: document.getElementById("inspector").getBoundingClientRect().width,
			chat: px(document.querySelector("#messages p, #messages .bubble, #chat")), path: px(document.querySelector("#sessions .row small")), row: px(document.querySelector(".insp-row")),
			rowH: document.querySelector("#sessions .row").getBoundingClientRect().height, inspH: document.querySelector(".insp-row").getBoundingClientRect().height,
			size: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--font-size")) }; });
	assert.ok(Math.abs(m.side - 240) <= 2, `sidebar ${m.side}`);
	assert.ok(Math.abs(m.insp - 280) <= 2, `inspector ${m.insp}`);
	assert.equal(m.chat, m.size, "the chat keeps its size");
	assert.equal(m.path, m.size - 1, "session path one step smaller");
	assert.equal(m.row, m.size - 1, "inspector rows one step smaller");
	assert.ok(m.rowH >= 44, "session rows keep a 44pt target");
	if (v.mobile) assert.ok(m.inspH >= 44, "touch: inspector rows keep 44pt");
	// Drag-to-resize still works.
	const g = await page.locator('[data-grip="side"]').boundingBox();
	await page.mouse.move(g.x + g.width / 2, 300); await page.mouse.down(); await page.mouse.move(320, 300, { steps: 4 }); await page.mouse.up();
	assert.ok(Math.abs((await page.locator("aside.list").boundingBox()).width - 320) <= 3, "the sidebar edge still drags");
});
