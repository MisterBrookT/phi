// @area ui-phone @speed pr
// @passes-on-base fails on base only in a bare `node --test` (no PHI_PACKAGES), which test-run.mjs never does
// brook 2026-12-16: "rows grouped" failed on a bare run since #56: the page loaded this Mac's personal sidebar config
// (phi-personal 'agents', default), which replaces the project headers. The page here is the base alone (helpers/ui-net.mjs).
// brook 12-11: Phi.app's sidebar and inspector match Otty's measured values (docs/mac-app.md "Mac look"): widths 187/188 px,
// 13 px text (measured: 9 px cap height; brook guessed 11), one line per session row under small group headers, the cwd on one line with ~, and no session-name bar above
// the chat (the name goes in the window title). Mac app only (<html class="is-mac-app">, wide); iPhone/iPad unchanged.
// brook 12-13: Phi.app has no system title bar any more (Otty's window: overlay bar, traffic lights over the sidebar), so the
// page's own 33 px top strip carries the name, centred, as on the new page; the sidebar's buttons start after the traffic lights.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const OTTY = { sideW: 187, inspW: 188, font: 13, rowH: 36 };

async function open(browser, hub, { width, height, mac }) {
	const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", colorScheme: "dark", locale: "en-US" });
	const page = await ctx.newPage();
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(mac => { localStorage.phiRemoteSession = "work"; if (mac) document.addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("is-mac-app")); }, mac);
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	if (width > 760) { await page.evaluate(() => ws.toggleInspector(true)); await settle(page); }
	return { page, ctx };
}

test("mac app at Otty's 1747x891: sidebar and inspector use Otty's measured widths, fonts and rows", async t => {
	const hub = await startFakeHub(remoteAppHtml);
	hub.state.sessions = hub.state.sessions.map(s => s.cwd ? { ...s, cwd: "/Users/brook/workspace/tools/phi" } : s);
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const { page, ctx } = await open(browser, hub, { width: 1747, height: 891, mac: true });
	const m = await page.evaluate(() => {
		const r = s => document.querySelector(s).getBoundingClientRect(), fs = s => parseFloat(getComputedStyle(document.querySelector(s)).fontSize);
		const row = document.querySelector("#sessions .row"), name = row.querySelector("b"), path = document.querySelector(".insp-path");
		const lh = parseFloat(getComputedStyle(path).lineHeight) || parseFloat(getComputedStyle(path).fontSize) * 1.4;
		const bar = document.querySelector("#titleTabs");
		return { side: r("aside.list").width, insp: r("#inspector").width, rowFs: fs("#sessions .row b"), inspFs: fs("#inspector .insp-act b"),
			rowH: row.getBoundingClientRect().height, nameH: name.getBoundingClientRect().height, rowLines: [...row.querySelectorAll("small")].filter(e => e.offsetParent).length,
			pathText: path.textContent, pathLines: Math.round(path.getBoundingClientRect().height / lh),
			bar: bar ? bar.getBoundingClientRect().height : 0, chatTop: r("#card").top, title: document.title,
			titleMid: r("#title").left + r("#title").width / 2, barMid: r("#titleTabs").left + r("#titleTabs").width / 2, headPad: parseFloat(getComputedStyle(document.querySelector(".list-head")).paddingLeft),
			groups: document.querySelectorAll("#sessions .row-group").length };
	});
	assert.equal(m.side, OTTY.sideW, "sidebar width = Otty sidebar-width");
	assert.equal(m.insp, OTTY.inspW, "inspector width = Otty details-panel-width");
	assert.equal(m.rowFs, OTTY.font, "sidebar row text = Otty 13px");
	assert.equal(m.inspFs, OTTY.font, "inspector text = Otty 13px");
	assert.equal(m.rowLines, 0, "no second line (path) in a row");
	assert.ok(m.rowH <= OTTY.rowH, `a row is one line high (${m.rowH}px)`);
	assert.ok(m.groups > 0, "rows grouped under small headers");
	assert.equal(m.pathText, "~/workspace/tools/phi", "cwd uses ~");
	assert.equal(m.pathLines, 1, "cwd on one line");
	assert.equal(m.bar, 33, "the window's top strip (33 px, Otty) carries the name");
	assert.ok(m.chatTop <= 33 + 8, `chat starts right under it (${m.chatTop})`);
	assert.ok(Math.abs(m.titleMid - m.barMid) <= 1, "the name is centred in the strip");
	assert.ok(m.headPad >= 72, "sidebar buttons clear the traffic lights");
	assert.ok(m.title.length > 0, "session name goes to the window title");
	await ctx.close();
});

test("iPhone and iPad widths: the Mac metrics change nothing", async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	for (const vp of [{ width: 402, height: 874 }, { width: 1180, height: 820 }]) {
		const get = async mac => { const { page, ctx } = await open(browser, hub, { ...vp, mac }); const v = await page.evaluate(() => ({ side: document.querySelector("aside.list").getBoundingClientRect().width, bar: document.querySelector("#titleTabs").getBoundingClientRect().height, row: document.querySelector("#sessions .row").getBoundingClientRect().height })); await ctx.close(); return v; };
		if (vp.width < 761) assert.deepEqual(await get(true), await get(false), `${vp.width}: Mac class changes nothing`);
		const plain = await get(false);
		assert.ok(plain.bar > 0 && plain.row > 30, `${vp.width}: browser page keeps the title bar and two-line rows`);
	}
});
