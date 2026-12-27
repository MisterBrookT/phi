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
		const board = () => ({ sessions: live(), groups: [], runs: [], needs: [], ...(rows.length ? { stopped: rows } : {}) });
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

// brook 2026-12-27 (a picture of the Mac sidebar): "1 h ago in <folder>" is cut to "1 h ago in…" beside Resume. "When the folder
// does not fit, show only '1 h ago'; when it fits, the line stays as it is today. Never a dangling 'in' or 'in…'."
// Rule: the folder part is painted whole or not at all, on a line of one height, also while the sidebar is resized; the row's
// accessible name always has the folder.
for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`a stopped row names its folder whole or not at all (${layout} ${viewport.width})`, async t => {
		const hub = await startFakeHub(html), now = new Date(STATE.now).getTime(), long = "a-folder-with-a-name-far-too-long-for-any-sidebar-row";
		const stopped = [["short", "phi"], ["long", long]].map(([id, dir]) => ({ id, name: id, cwd: `/Users/b/${dir}`, stopped: now - 3600_000 }));
		const board = () => ({ sessions: hub.state.sessions.map(s => ({ id: s.id, name: s.name, cwd: s.cwd, kind: "session", busy: false, waiting: 0 })), groups: [], runs: [], needs: [], stopped });
		hub.extra = { "/api/groups": board };
		const browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const page = await (await browser.newContext({ viewport, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" })).newPage();
		await page.clock.setFixedTime(new Date(STATE.now));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
		await settle(page);
		if (viewport.width < 761) await page.evaluate(() => setDrawer(true));
		hub.send("groups", board());
		await page.locator("#stopped [data-stopped-go=long]").waitFor();
		// What is painted of the line: its characters inside the box, and "…" where the box cuts its first line.
		const seen = id => page.$eval(`[data-stopped-menu=${id}] small`, el => {
			const box = el.getBoundingClientRect(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange(); let text = "", cut = false;
			for (let n; (n = walk.nextNode());) for (let i = 0; i < n.length; i++) {
				range.setStart(n, i); range.setEnd(n, i + 1); const r = range.getBoundingClientRect(), mid = r.y + r.height / 2;
				if (!r.width || mid > box.bottom || mid < box.top) continue;
				if (r.right > box.right + 0.05) cut = true; else text += n.data[i];
			}
			return { text: text.trim() + (cut ? "…" : ""), height: box.height };
		});
		const width = px => page.evaluate(w => { document.querySelector(".list").style.width = w; }, px ? `${px}px` : "");
		assert.doesNotMatch((await seen("short")).text, /in$|…/, "as the page opens: no dangling end");
		if (viewport.width > 760) await width(300); // the wide layouts' own 187 px has no room for any folder beside Resume
		const one = await seen("short");
		assert.equal(one.text, "1 h ago in phi", "a folder that fits: the line as it was");
		assert.deepEqual(await seen("long"), { text: "1 h ago", height: one.height }, "a folder that does not fit is left out");
		await page.getByRole("button", { name: `long 1 h ago in ${long}` }).waitFor({ timeout: 2000 });
		const got = new Set();
		for (let w = 180; w <= 700; w += 20) {
			await width(w); const s = await seen("long"); got.add(s.text);
			assert.equal(s.height, one.height, `${w} px: one line high`);
		}
		assert.deepEqual([...got], ["1 h ago", `1 h ago in ${long}`], "resized: without the folder, then with all of it");
		await width(180); assert.equal((await seen("long")).text, "1 h ago", "and narrow again");
	});
}

// brook 2026-12-27: "When I put my mouse on it, it shows, or not": with a mouse, Resume shows on hover and with the keyboard, and nothing
// moves; for a finger it is always there, grey.
for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`Resume shows with the mouse or the keyboard, always for a finger (${layout} ${viewport.width})`, async t => {
		const hub = await startFakeHub(html), now = new Date(STATE.now).getTime(), finger = layout !== "monitor";
		hub.extra = { "/api/groups": () => ({ sessions: hub.state.sessions.map(s => ({ id: s.id, name: s.name, cwd: s.cwd, kind: "session", busy: false, waiting: 0 })), groups: [], runs: [], needs: [], stopped: [{ id: "old", name: "old notes", cwd: "/Users/b/phi", stopped: now - 3600_000 }] }) };
		const browser = await launch(); t.after(async () => { await browser.close(); await hub.close(); });
		const page = await (await browser.newContext({ viewport, hasTouch: finger, isMobile: finger, reducedMotion: "reduce", locale: "en-US" })).newPage();
		await page.clock.setFixedTime(new Date(STATE.now)); await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`); await settle(page); if (viewport.width < 761) await page.evaluate(() => setDrawer(true));
		hub.send("groups", hub.extra["/api/groups"]()); const go = page.locator("[data-stopped-go=old]"); await go.waitFor(); await page.mouse.move(viewport.width - 5, 5); await settle(page);
		const look = () => go.evaluate(b => { const s = getComputedStyle(b), e = document.body.appendChild(document.createElement("i")); e.style.color = "var(--muted)"; const grey = getComputedStyle(e).color === s.color; e.remove(); return [+s.opacity, grey]; });
		const places = () => page.$$eval("#stopped *", all => all.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].join(); })), rest = await places();
		if (finger) return assert.deepEqual(await look(), [1, true]);
		assert.equal((await look())[0], 0);
		await page.locator("[data-stopped-menu=old]").hover({ position: { x: 20, y: 20 } }); await settle(page); assert.equal((await look())[0], 1); assert.deepEqual(await places(), rest, "nothing moves");
		await page.mouse.move(viewport.width - 5, 5); await settle(page); assert.equal((await look())[0], 0);
		await page.keyboard.press("Shift"); await page.locator("[data-stopped-menu=old]").focus(); await settle(page); assert.equal((await look())[0], 1, "with the keyboard"); assert.deepEqual(await places(), rest);
	});
}
