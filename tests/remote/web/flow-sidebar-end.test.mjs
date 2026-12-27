// @area ui-phone @speed pr
// brook 2026-12-27 (a screenshot of the Mac app): at the bottom of the sidebar the last visible heading ("Stopped") touches the
// line above the accounts row and looks cut off. "Give the end of the list a little room or a soft fade, so that a heading or
// row never looks chopped against that line."
// Rules, with the accounts row shown: nothing of the list is painted hard against the line, wherever it is scrolled; scrolled to
// the end, and in a short list, the last row is painted whole and takes a tap to its bottom edge. Without the accounts row the
// list has no fade and no extra room. One case per layout (402, 1180, 1920), each in light and dark.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml: html } = await import("../../../plugins/remote/web/build.ts");
const account = { id: "one", label: "Work", provider: "claude", status: "ok", text: "80% left", left: 80, act: false, windows: [] };
const accounts = { accounts: [account], providers: [{ provider: "claude", name: "Claude", status: "ok", text: "80% left", left: 80 }], add: [] };

// A mask without a fade, not no mask: on Linux any mask changes how the text is smoothed (CI, 12-27).
const OPAQUE = ".list-scroll{-webkit-mask-image:linear-gradient(#000,#000)!important;mask-image:linear-gradient(#000,#000)!important}";

/** The most any color channel differs (0-255) in the box when `css` is on. */
async function differs(page, clip, css) {
	const a = await page.screenshot({ clip }), style = await page.addStyleTag({ content: css }), b = await page.screenshot({ clip });
	await style.evaluate(s => s.remove());
	return page.evaluate(async pngs => {
		const [x, y] = await Promise.all(pngs.map(async s => { const i = new Image(); i.src = "data:image/png;base64," + s; await i.decode(); const g = new OffscreenCanvas(i.width, i.height).getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; }));
		return x.reduce((m, v, i) => Math.max(m, Math.abs(v - y[i])), 0);
	}, [a.toString("base64"), b.toString("base64")]);
}

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`the end of the sidebar list (${layout} ${viewport.width})`, { timeout: 60_000 }, async t => {
		const hub = await startFakeHub(html), browser = await launch(), now = new Date(STATE.now).getTime(), base = hub.state.sessions;
		t.after(async () => { await browser.close(); await hub.close(); });
		const many = [...base, ...Array.from({ length: 40 }, (_, i) => ({ ...base[0], id: `more-${i}`, name: `more ${i}`, busy: false }))];
		const stopped = ["one", "two", "three", "four"].map((id, i) => ({ id, name: id, cwd: "/Users/b/w/phi", stopped: now - (i + 1) * 3600_000 }));
		const board = () => ({ sessions: hub.state.sessions.map(s => ({ id: s.id, name: s.name, cwd: s.cwd, kind: "session", busy: false, waiting: 0 })), groups: [], runs: [], needs: [], stopped });
		hub.extra = { "/api/groups": board, "/api/accounts": () => signedIn ? accounts : { accounts: [], providers: [], add: [] } }; let signedIn = true;
		const page = await (await browser.newContext({ viewport, hasTouch: viewport.width < 1900, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" })).newPage(), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.clock.setFixedTime(new Date(STATE.now));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
		await settle(page);
		if (viewport.width < 761) await page.evaluate(() => setDrawer(true));
		await page.evaluate(() => loadAccounts(true));
		await page.locator("#acctLine").waitFor();
		const list = async sessions => { hub.state.sessions = sessions; hub.send("sessions", sessions); hub.send("groups", board()); await page.waitForFunction(n => document.querySelectorAll("#sessions .row[data-id]").length >= n && document.querySelectorAll("#stopped .stopped-main").length === 4, Math.min(sessions.length, 40)); await settle(page); };
		const box = () => page.evaluate(() => { const l = document.querySelector(".list-scroll"), r = l.getBoundingClientRect(), row = document.querySelector("#stopped .stopped-row:last-of-type").getBoundingClientRect(); return { x: r.x, width: r.width, bottom: r.bottom, scrolls: l.scrollHeight > l.clientHeight, room: l.scrollHeight - l.scrollTop - l.clientHeight, row: { x: row.x, y: row.y, width: row.width, height: row.height } }; });
		const lastRow = async what => {
			const { row, bottom } = await box();
			assert.ok(row.y + row.height <= bottom, `${what}: the last row is inside the list`);
			assert.equal(await differs(page, row, OPAQUE), 0, `${what}: the last row is not faded`);
			assert.equal(await page.evaluate(r => document.elementFromPoint(r.x + 30, r.y + r.height - 2)?.closest("[data-stopped-menu]")?.dataset.stoppedMenu, row), "four", `${what}: a tap at its bottom edge is its own`);
		};
		for (const colorScheme of ["light", "dark"]) {
			await page.emulateMedia({ colorScheme });
			await list(many);
			// The heading in brook's picture: the middle of its text is where the list ends.
			await page.evaluate(() => { const l = document.querySelector(".list-scroll"), range = document.createRange(); range.selectNodeContents(document.querySelector("#stopped h3")); const r = range.getBoundingClientRect(); l.scrollTop += Math.round(r.y + r.height / 2 - l.getBoundingClientRect().bottom); });
			const b = await box(); assert.ok(b.scrolls && b.room > 0, "a long list, not at its end");
			const ink = await differs(page, { x: b.x, y: Math.floor(b.bottom) - 2, width: b.width, height: 2 }, "#stopped h3{visibility:hidden}");
			assert.ok(ink <= 24, `${colorScheme}: a heading cut by the line is painted at full strength (${ink} of 255)`);
			await page.evaluate(() => { document.querySelector(".list-scroll").scrollTop = 1e6; });
			await lastRow(`${colorScheme}, at the end`);
			await list(base.slice(0, 2));
			await lastRow(`${colorScheme}, a short list`);
		}
		await page.click("#stopped [data-stopped-menu=four]"); await page.locator("#sheetBody [data-stopped-archive]").waitFor(); await page.evaluate(() => sheet(""));
		signedIn = false; await page.evaluate(() => loadAccounts(true)); await page.locator("#acctLine").waitFor({ state: "hidden" });
		assert.deepEqual(await page.$eval(".list-scroll", l => { const s = getComputedStyle(l); return [s.maskImage, s.paddingBottom, s.scrollPaddingBottom]; }), ["none", "0px", "auto"], "no accounts row: the list as it was");
		assert.deepEqual(errors, []);
	});
}
