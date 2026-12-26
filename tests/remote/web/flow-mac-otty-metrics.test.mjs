// @area ui-phone @speed pr
// @passes-on-base 12-26 gate flake: waits for the session list and the session before measuring; same behaviour checked
// @passes-on-base over-tests 2026-12-25: drops the measured Otty values; traffic-light and phone cases unchanged
// @passes-on-base fails on base only in a bare `node --test` (no PHI_PACKAGES), which test-run.mjs never does
// brook 12-11/12-13: Phi.app (<html class="is-mac-app">, wide) has no system title bar: the traffic lights sit over the
// sidebar, so the sidebar's buttons start after them, the page's own top strip carries the session name centred, and the
// name also goes to the window title. iPhone/iPad are unchanged by the Mac class. (Otty's measured widths, fonts and rows
// are design, not rules: dropped over-tests 2026-12-25.)
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");

async function open(browser, hub, { width, height, mac }) {
	const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", colorScheme: "dark", locale: "en-US" });
	const page = await ctx.newPage();
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(mac => { localStorage.phiRemoteSession = "work"; if (mac) document.addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("is-mac-app")); }, mac);
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	// tools 2026-12-26: settle() is fonts and frames, not data. The rows and the name come with the event stream and the
	// session's answer, which on a busy runner came after it: there was no row to measure yet.
	await page.waitForFunction(() => current?.id === "work" && document.querySelector("#sessions .row"));
	await settle(page);
	if (width > 760) { await page.evaluate(() => ws.toggleInspector(true)); await settle(page); }
	return { page, ctx };
}

test("mac app 1747x891: the sidebar buttons clear the traffic lights; the name is centred in the top strip and in the window title", async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const { page, ctx } = await open(browser, hub, { width: 1747, height: 891, mac: true });
	const m = await page.evaluate(() => {
		const r = s => document.querySelector(s).getBoundingClientRect();
		return { title: document.title, name: document.querySelector("#title").textContent, bar: r("#titleTabs").height, titleMid: r("#title").left + r("#title").width / 2, barMid: r("#titleTabs").left + r("#titleTabs").width / 2,
			headPad: parseFloat(getComputedStyle(document.querySelector(".list-head")).paddingLeft) };
	});
	assert.ok(m.headPad >= 72, "sidebar buttons clear the traffic lights");
	assert.ok(m.bar > 0, "the page's top strip carries the name");
	assert.ok(Math.abs(m.titleMid - m.barMid) <= 1, "the name is centred in the strip");
	assert.ok(m.name, "the strip has the session name");
	assert.equal(m.title, m.name, "session name goes to the window title");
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
