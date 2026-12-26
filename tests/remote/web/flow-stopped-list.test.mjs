// @area ui-phone @speed pr
// tools 2026-12-24: sessions that are not running stay reachable from the sidebar. Rule: newest first, five rows, the rest
// behind one button; Resume asks the hub once and opens the session when it is live; Archive keeps the chat; Delete asks
// first and a No sends nothing. On by default (tools 2026-12-26); the switch in Settings hides it on that device. One case per width (402, 1180, 1920).
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml: html } = await import("../../../plugins/remote/web/build.ts");

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`stopped sessions: resume, archive, delete (${layout} ${viewport.width})`, async t => {
		const hub = await startFakeHub(html), now = new Date(STATE.now).getTime();
		let rows = [["old", 3 * 86400], ["tmp", 5], ["one", 60], ["two", 7200], ["three", 9000], ["four", 10800], ["five", 14400]].map(([id, s]) => ({ id, name: id, cwd: id === "tmp" ? "/private/tmp/x" : "/Users/b/w/phi", stopped: now - s * 1000 }));
		const live = () => hub.state.sessions.map(s => ({ id: s.id, name: s.name, cwd: s.cwd, kind: "session", busy: false, waiting: 0 }));
		const board = () => ({ sessions: live(), groups: [], runs: [], needs: [], spaces: [], ...(rows.length ? { stopped: rows } : {}) });
		hub.extra = { "/api/groups": board, "/api/resume": () => ({ started: true }), "/api/stopped/remove": () => ({ ok: true }) };
		const browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const page = await (await browser.newContext({ viewport, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" })).newPage();
		await page.clock.setFixedTime(new Date(STATE.now));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
		await settle(page);
		const drawer = async () => { if (viewport.width < 761) await page.evaluate(() => setDrawer(true)); };
		await drawer(); hub.send("groups", board());
		const ids = () => page.$$eval("#stopped .stopped-main", b => b.map(x => x.dataset.stoppedMenu));
		await page.waitForFunction(() => sideBoard?.stopped?.length === 7);
		await page.evaluate(() => document.getElementById("app").append(stoppedRow()));
		await page.locator("#stopped [data-stopped-go=one]").waitFor();
		const toggle = () => page.evaluate(() => { document.querySelector("#stoppedRowBox button").click(); return document.getElementById("stopped").hidden; });
		assert.deepEqual([await toggle(), await toggle()], [true, false], "the switch hides it and brings it back");
		await page.evaluate(() => document.getElementById("stoppedRowBox").remove());
		assert.deepEqual(await ids(), ["one", "two", "three", "four", "five"]);
		assert.equal(await page.textContent("#stopped [data-stopped-menu=two] small"), "2 h ago in phi");
		if (process.env.PHI_SHOTS) await page.screenshot({ path: `${process.env.PHI_SHOTS}/stopped-${viewport.width}.png` });
		await page.click("[data-stopped-all]");
		assert.deepEqual((await ids()).slice(5), ["old", "tmp"]);
		for (const h of await page.$$eval("#stopped button", b => b.map(x => x.getBoundingClientRect().height))) assert.ok(h >= 44, `a ${h} px button`);

		const sent = p => hub.calls.filter(c => c.path === p).map(c => JSON.parse(c.body));
		await page.click("[data-stopped-menu=two]"); await page.click("#sheetBody [data-stopped-archive]");
		await page.waitForFunction(() => document.getElementById("sheet").hidden);
		page.once("dialog", d => d.dismiss());
		await page.click("[data-stopped-menu=three]"); await page.click("#sheetBody [data-stopped-delete]");
		let asked = ""; page.once("dialog", d => { asked = d.message(); return d.accept(); });
		await Promise.all([page.waitForRequest(r => r.url().endsWith("/api/stopped/remove") && r.postData().includes("four")), (async () => { await page.click("[data-stopped-menu=four]"); await page.click("#sheetBody [data-stopped-delete]"); })()]);
		assert.match(asked, /Delete "four" for good/);
		await settle(page);
		assert.deepEqual(sent("/api/stopped/remove"), [{ id: "two" }, { id: "four", file: true }]);

		await Promise.all([page.waitForResponse(r => r.url().endsWith("/api/resume")), page.click("[data-stopped-go=one]")]);
		rows = rows.map(r => r.id === "one" ? { ...r, starting: true } : r.id === "two" ? { ...r, error: "boom" } : r); hub.send("groups", board());
		await page.waitForFunction(() => document.querySelector("#stopped [data-stopped-menu=one] small").textContent === "Starting…");
		assert.equal(await page.locator("[data-stopped-go=one]").count(), 0);
		assert.equal(await page.textContent("[data-stopped-menu=two] small"), "Not started: boom");
		rows = rows.filter(r => r.id !== "one"); hub.state.sessions.push({ ...hub.state.sessions[0], id: "one", name: "one" });
		hub.send("sessions", hub.state.sessions); hub.send("groups", board());
		await page.waitForFunction(() => active === "one");
		assert.deepEqual(sent("/api/resume"), [{ id: "one" }]);
		rows = []; await drawer(); hub.send("groups", board());
		await page.waitForFunction(() => document.getElementById("stopped").hidden);
	});
}
