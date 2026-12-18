// @area ui-phone @speed pr
// brook 2026-12-18 (otty top 5, item 5b): "Spaces: named groups of sessions in the sidebar (the board/groups data in
// plugins/remote/hub/groups.ts already groups sessions: name and switch between them; a session can move between spaces)."
// Rule: the board carries `spaces` (kv session-spaces, POST /api/groups/space moves or renames); the sidebar shows a strip
// of spaces, picking one lists only its sessions, a session's ⋯ menu moves it. One case per width (402, 1180, 1920).
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";
import { buildBoard, setSpace } from "../../../plugins/remote/hub/groups.ts";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");

test("board: spaces from the stored map; move, clear and rename", () => {
	const live = ["a", "b", "c"].map(id => ({ id, name: id, cwd: "/w", busy: false }));
	const b = buildBoard(live, [], {}, undefined, { a: "Research", c: "Research", gone: "Old" });
	assert.deepEqual(b.spaces, [{ name: "Research", members: ["a", "c"] }, { name: "Old", members: [] }]);
	assert.equal(b.sessions.find(s => s.id === "a").space, "Research");
	assert.deepEqual(setSpace({ a: "R" }, { session: "b", space: "Ship" }), { a: "R", b: "Ship" });
	assert.deepEqual(setSpace({ a: "R" }, { session: "a", space: "" }), {});
	assert.deepEqual(setSpace({ a: "R", b: "R" }, { from: "R", to: "Lab" }), { a: "Lab", b: "Lab" });
	assert.equal(typeof setSpace({}, { session: "../x", space: "R" }), "string");
});

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`sidebar spaces: switch and move (${layout} ${viewport.width})`, async t => {
		const hub = await startFakeHub(remoteAppHtml);
		const board = sp => ({ sessions: hub.state.sessions.map(s => ({ id: s.id, name: s.name, cwd: s.cwd, kind: "session", busy: false, waiting: 0, ...(sp[s.id] ? { space: sp[s.id] } : {}) })), groups: [], runs: [], needs: [],
			spaces: [...new Set(Object.values(sp))].map(name => ({ name, members: Object.keys(sp).filter(k => sp[k] === name) })) });
		let sp = { work: "Build", ask: "Build", empty: "Notes" };
		hub.extra = { "/api/groups": () => board(sp) };
		const browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
		const page = await ctx.newPage();
		await page.clock.setFixedTime(new Date(STATE.now));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
		await settle(page);
		if (viewport.width < 761) await page.evaluate(() => setDrawer(true));
		hub.send("groups", board(sp));
		await page.locator("#sessions .spaces [data-space='Build']").waitFor();
		assert.deepEqual(await page.$$eval("#sessions .spaces [data-space]", b => b.map(x => x.textContent)), ["All", "Build", "Notes"]);
		await page.click("#sessions [data-space='Build']");
		assert.deepEqual(await page.$$eval("#sessions .row[data-id]", b => b.map(x => x.dataset.id).sort()), ["ask", "work"], "Build lists only its sessions");
		if (process.env.PHI_SHOTS && viewport.width === 1920) await page.screenshot({ path: `${process.env.PHI_SHOTS}/spaces.png` });
		await page.click("#sessions .row-more[data-more='ask']");
		await Promise.all([page.waitForResponse(r => r.url().endsWith("/api/groups/space")), page.click("#sheetBody [data-move-space='Notes']")]);
		const call = hub.calls.find(c => c.path === "/api/groups/space");
		assert.deepEqual(JSON.parse(call.body), { session: "ask", space: "Notes" });
	});
}
