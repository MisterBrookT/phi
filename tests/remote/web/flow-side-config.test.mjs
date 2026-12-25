// @area ui-phone @speed pr
// @passes-on-base the parent route is POST now (the relay forwards a body only with POST); the rule is unchanged
// brook 2026-12-13 (phi-personal docs/agents.md "Two tiers, the board, the sidebar"): "The sidebar is configurable in phi
// (levels, row parts, sort and filter), shared by both pages, one code path ... Drag a session onto a group in the sidebar to
// set its parent." Rule: on today's page and the new page, at iPhone 402, iPad 1180 and monitor 1920, phi's Groups config
// (core/js/07c-side-groups.ts, the default when the board has a meta session) draws the groups and the board's run state on
// the rows (no todo, brook 12-14), a finished subagent gone; dragging a session row onto a group POSTs its parent and the
// row moves under that group.
// brook 2026-12-14 (screenshot: "ml / ml", "learn / learn"): "A meta session is its group, drawn once: the group header IS
// the meta session's row ... Sessions with no group go below all groups." With a `head: true` level there is no header
// row: the meta session's row leads (click opens it, its spinner on it), its sessions indent under it, the drop target is
// that row. Writes ~/.phi/shots/board-<page>-<width>.png when PHI_SHOTS=1.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-side-")), runsDir = join(dir, "runs");
process.env.STATE_EVENTS = join(dir, "events");
mkdirSync(runsDir);
const { emit } = await import("../../../state/index.ts");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { groupsHub } = await import("../../../plugins/remote/hub/groups.ts");
const SESSIONS = [["S-orch", "tools", "/w/tools", { role: "meta" }], ["S-phi", "phi", "/w/tools/phi", { parent: "S-orch", todos: [{ text: "a", status: "done" }, { text: "b", status: "active" }, { text: "c", status: "pending" }] }],
	["S-w", "worker-1", "/w/tools/phi", { parent: "S-phi", role: "worker", run: "R1:work:t" }], ["S-old", "worker-0", "/w/tools/phi", { parent: "S-phi", role: "worker", run: "R0:work:t" }], ["S-life", "life", "/w/brook", { role: "meta" }], ["S-hub", "hub", "/w/hub", {}]];
// Their pid is an orphaned sleep, not this process: run from a tmux pane, the page would attach to that pane (flow-term.test.mjs, 12-12).
const outside = Number(execFileSync("sh", ["-c", "sleep 600 >/dev/null 2>&1 & echo $!"], { encoding: "utf8" }).trim());
process.on("exit", () => { try { process.kill(outside); } catch {} });
for (const [id, name, cwd, x] of SESSIONS) emit("session", id, "started", { fields: { pid: outside, cwd, name, ...(x.parent ? { parent: x.parent } : {}) } });
const build = { start: "work", states: { work: { agent: "worker", next: "review" }, review: { agent: "reviewer", choose: [{ if: "ok", go: "done" }, { else: "work", maxRounds: 3 }] }, done: { end: "done" } } };
writeFileSync(join(runsDir, "R1.jsonl"), [{ type: "started", id: "R1", name: "build", workflow: build, goal: "g", time: Date.now(), session: "S-phi" }, { type: "entered", state: "work", time: Date.now() }, { type: "slot_started", slot: 0, token: "t", time: Date.now() }].map(e => JSON.stringify(e)).join("\n"));

writeFileSync(join(runsDir, "R0.jsonl"), [{ type: "started", id: "R0", name: "build", workflow: build, goal: "g", time: Date.now(), session: "S-phi" }, { type: "ended", status: "done", time: Date.now() }].map(e => JSON.stringify(e)).join("\n"));

const token = "s".repeat(32), browser = useBrowser(), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
let hub, base, beat;
const putAll = () => Promise.all(SESSIONS.map(([id, name, cwd, x]) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name, named: true, cwd, busy: id === "S-w", messages: [], ...x }) })));
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock"), plugins: [groupsHub({ runsDir, tickMs: 100 })] });
	base = `http://127.0.0.1:${hub.port}`;
	await putAll(); beat = setInterval(putAll, 3000);
});
test.after(async () => { clearInterval(beat); await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {}); await hub.close(); });
const resetParent = () => fetch(`${base}/api/groups/parent`, { method: "POST", headers, body: JSON.stringify({ session: "S-hub", parent: "" }) });

const LAYOUTS = [["iphone", { width: 402, height: 874 }], ["ipad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]];
const PAGES = {
	v1: { path: "/v1/", list: "#sessions", row: id => `#sessions .row[data-id="${id}"]`, head: '#sessions .row-wrap.head[data-group="S-orch"]', redraw: "renderList()", show: () => setDrawer(true) },
	v2: { path: "/v2/", list: "#rows", row: id => `#rows .row[data-id="${id}"]`, head: '#rows .row.head[data-group="S-orch"]', redraw: "sideRender()", show: () => document.body.classList.add("show-side") },
};
for (const [pageName, P] of Object.entries(PAGES)) for (const [device, viewport] of LAYOUTS) {
	test(`${pageName} ${device} ${viewport.width}: the meta session's row is its group (drawn once), run state on rows, no todo; drag onto it sets the parent`, async t => {
		await resetParent();
		const page = await newPage(t, { viewport, colorScheme: "dark" }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}${P.path}#token=${token}`);
		await page.waitForFunction(sel => document.querySelector(sel), P.row("S-w"), { timeout: 20000 });
		await page.waitForFunction(([r, sel]) => { eval(r); return document.querySelector(sel)?.textContent.includes("build: work 1/3"); }, [P.redraw, P.row("S-phi")], { timeout: 10000 });
		const side = await page.evaluate(([list]) => [...document.querySelector(list).querySelectorAll(".ghead,.row-group,.row[data-id]")].map(el => el.dataset.id ? `${el.dataset.id}:${el.textContent.replace(/\s+/g, " ").trim()}` : `# ${el.textContent.trim()}`), [P.list]);
		const at = id => side.findIndex(s => s.startsWith(id + ":"));
		assert.ok(!side.some(s => s.startsWith("#")), `no header row: ${side.join(" | ")}`);
		assert.deepEqual([at("S-phi") - at("S-orch"), at("S-w") - at("S-orch")], [1, 2], `meta row, its session, its subagent: ${side.join(" | ")}`);
		assert.ok(at("S-life") >= 0 && at("S-hub") > Math.max(at("S-life"), at("S-w")), `a meta with no sessions is one row; the no-group row is last: ${side.join(" | ")}`);
		assert.equal(at("S-old"), -1, "a finished subagent leaves the sidebar");
		assert.equal(side.filter(s => /^[^:]*:tools\b/.test(s)).length, 1, `the meta session's name once: ${side.join(" | ")}`);
		assert.match(side[at("S-phi")], /build: work 1\/3/); assert.doesNotMatch(side.join(" "), /todo/, "no todo on rows");
		const depth = id => page.locator(P.row(id)).evaluate(el => Number(el.closest('[style*="--depth"]').style.getPropertyValue("--depth")));
		assert.deepEqual([await depth("S-orch"), await depth("S-phi"), await depth("S-hub")], [0, 1, 0], "its session indents under it");
		await page.evaluate(P.show);
		// The drawer slides in: wait until the row is on screen and has stopped moving.
		await page.waitForFunction(sel => { const r = document.querySelector(sel)?.getBoundingClientRect(), k = r && `${r.left},${r.top}`, was = window.__sideAt; window.__sideAt = k; return r && r.left >= 0 && r.right <= innerWidth && k === was; }, P.row("S-hub"), { polling: 100 });
		if (process.env.PHI_SHOTS === "1") { mkdirSync(join(homedir(), ".phi/shots"), { recursive: true }); await page.screenshot({ path: join(homedir(), `.phi/shots/board-${pageName}-${viewport.width}.png`) }); }
		// Drag hub onto the meta session's row: its parent becomes the meta session, kept by the hub.
		// 12-15: under nightly load a redraw can replace the rows mid-drag and the drop misses (iPhone v2 flaked): drag
		// again until the hub records the parent, bounded by a deadline.
		const parented = () => page.evaluate(async () => (await (await fetch("/api/groups", { headers: { authorization: "Bearer " + "s".repeat(32) } })).json()).sessions.find(s => s.id === "S-hub")?.parent === "S-orch");
		for (const end = Date.now() + 30_000; ;) {
			await page.locator(P.row("S-hub")).dragTo(page.locator(P.head).first());
			if (await page.waitForFunction(async () => (await (await fetch("/api/groups", { headers: { authorization: "Bearer " + "s".repeat(32) } })).json()).sessions.find(s => s.id === "S-hub")?.parent === "S-orch", null, { timeout: 3000 }).then(() => true, () => false)) break;
			assert.ok(Date.now() < end, `the drag never set the parent (${await parented()})`);
		}
		await page.waitForFunction(([r, list]) => { eval(r); const rows = [...document.querySelector(list).querySelectorAll(".row[data-id]")], ids = rows.map(el => el.dataset.id), depth = el => Number(el.closest('[style*="--depth"]')?.style.getPropertyValue("--depth") || 0);
			const o = ids.indexOf("S-orch"), h = ids.indexOf("S-hub"); return o >= 0 && h > o && depth(rows[h]) === 1 && rows.slice(o + 1, h).every(el => depth(el) >= 1); }, [P.redraw, P.list], { timeout: 10000 });
		// Clicking the meta session's row opens it (it is a row, not a header).
		if (pageName === "v1") {
			await page.locator(P.row("S-orch")).click();
			await page.waitForFunction(() => active === "S-orch", null, { timeout: 10000 });
		} else {
			const opened = page.waitForRequest(r => r.url().endsWith("/api/term/open-session") && r.postData()?.includes("S-orch"), { timeout: 10000 });
			// A DOM click: on the iPhone the drawer may still be settling after the drag's redraw.
			await page.locator(P.row("S-orch")).evaluate(el => el.click());
			await opened;
		}
		assert.deepEqual(errors, []);
	});
}

// brook 2026-12-13 (step 6): the inspector's Board tab on both pages: the selected session's group as a tree with roles,
// run states and what waits on brook (no todos, brook 12-14). Writes ~/.phi/shots/board-tab-<page>-<width>.png when PHI_SHOTS=1.
const innerWidthOf = page => page.viewportSize().width;
const TAB = {
	v1: { open: page => page.evaluate(() => { localStorage.phiRemoteSession = "S-phi"; }), go: async page => { await page.evaluate(() => { open("S-phi"); inspGo({ type: "tab", tab: "board" }); ws.toggleInspector(true); }); }, box: "#inspBoardBox" },
	v2: { open: async () => {}, go: async page => {
		await page.evaluate(() => openOutside(sideItems.find(x => x.session?.id === "S-phi")));
		if (innerWidthOf(page) <= 700) await page.click("#btn-details");
		const tab = page.locator('#dtabs .dtab[data-key="board"]'), pick = page.locator("#dpick");
		await tab.or(pick).filter({ visible: true }).first().waitFor();
		if (await tab.isVisible()) await tab.click(); else { await pick.click(); await page.click('.menu button[data-item="Board"]'); }
	}, box: "#dbody .board-tree" },
};
for (const [pageName, P] of Object.entries(PAGES)) for (const [device, viewport] of LAYOUTS) {
	test(`${pageName} ${device} ${viewport.width}: the Board tab shows the session's group as a tree`, async t => {
		const page = await newPage(t, { viewport, colorScheme: "dark" }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}${P.path}#token=${token}`);
		await page.waitForFunction(sel => document.querySelector(sel), P.row("S-w"), { timeout: 20000 });
		await TAB[pageName].go(page);
		const box = await page.waitForFunction(sel => { const el = document.querySelector(sel); return el && el.getClientRects().length && /build: work 1\/3/.test(el.textContent) && el; }, TAB[pageName].box, { timeout: 15000 });
		const rows = await box.evaluate(el => [...el.querySelectorAll(".bt-row")].map(r => [r.dataset.session || r.dataset.run || "", Number(r.style.getPropertyValue("--depth") || 0), r.textContent.replace(/\s+/g, " ").trim()]));
		const at = id => rows.findIndex(r => r[0] === id);
		assert.ok(at("S-orch") >= 0 && at("S-phi") > at("S-orch") && at("R1") > at("S-phi") && at("S-w") > at("R1"), JSON.stringify(rows));
		assert.equal(rows[at("S-w")][1], rows[at("S-phi")][1] + 2, "the worker sits under the run, under phi");
		assert.match(rows[at("S-orch")][2], /meta/); assert.doesNotMatch(rows[at("S-phi")][2], /todo/); assert.match(rows[at("S-w")][2], /worker/);
		if (process.env.PHI_SHOTS === "1") await page.screenshot({ path: join(homedir(), `.phi/shots/board-tab-${pageName}-${viewport.width}.png`) });
		assert.deepEqual(errors, []);
	});
}
