// @area ui-phone @speed pr
// brook 2026-12-19 (v2 audit round 2, tools decision): "Spaces (#84) in the v2 sidebar, from the same board data (groups
// hub plugin), same look as v1 (tab strip, '+ Space'), same keys."
// Rule: the new page's sidebar shows the Spaces strip (All, each space, +; "+ Space" when there are none) above its rows,
// from the board's spaces (GET /api/groups). Picking a space lists only its sessions; an empty space says how to bring one
// in; a session row's right-click menu moves it (POST /api/groups/space {session, space}). The strip and its clicks are
// one copy with today's page (core/js/07-side-model.ts). One case per layout (402, 1180, 1920).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-spaces2-"));
process.env.STATE_EVENTS = join(dir, "events");
const { emit } = await import("../../../state/index.ts");
// Live pi sessions outside the page (orphaned sleeps as their pids, as in flow-term).
const pids = [];
for (const [id, name] of [["S-build", "builder"], ["S-ship", "shipper"], ["S-notes", "notes"]]) {
	const pid = Number(execFileSync("sh", ["-c", "sleep 600 >/dev/null 2>&1 & echo $!"], { encoding: "utf8" }).trim()); pids.push(pid);
	emit("session", id, "started", { fields: { pid, name, cwd: "/tmp" } });
}
process.on("exit", () => { for (const p of pids) try { process.kill(p); } catch {} });
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "w".repeat(32), auth = { authorization: `Bearer ${token}` }, browser = useBrowser();
let hub, base, spaces = {}, moves = [];
// The board: what the groups plugin serves, with spaces from a map this test controls.
const board = () => { const ids = ["S-build", "S-ship", "S-notes"]; return { sessions: ids.map(id => ({ id, name: id, cwd: "/tmp", kind: "session", busy: false, waiting: 0, ...(spaces[id] ? { space: spaces[id] } : {}) })), groups: [], runs: [], needs: [],
	spaces: [...new Set(Object.values(spaces))].map(name => ({ name, members: Object.keys(spaces).filter(k => spaces[k] === name) })) }; };
const groups = () => ({ async route(method, path, read) {
	if (method === "GET" && path === "/api/groups") return { status: 200, body: board() };
	if (method === "POST" && path === "/api/groups/space") { const b = await read(); moves.push(b); if (b.space) spaces[b.session] = b.space; else delete spaces[b.session]; return { status: 200, body: board() }; }
} });
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], plugins: [groups], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: auth }).catch(() => {}); await hub.close(); });

const sessionRows = page => page.evaluate(() => [...document.querySelectorAll("#rows .row[data-session]")].map(r => r.dataset.session).sort());
const strip = page => page.evaluate(() => [...document.querySelectorAll("#spaces [data-space],#spaces [data-space-add]")].map(b => (b.classList.contains("on") ? "*" : "") + b.textContent));

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${layout} ${viewport.width}: Spaces strip on the new page's sidebar: switch, empty note, move from the row menu`, { timeout: 120000 }, async t => {
		spaces = {}; moves = [];
		const page = await newPage(t, { viewport, colorScheme: "dark", hasTouch: viewport.width < 1400 }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.addInitScript(() => { try { localStorage.removeItem("phiSpace"); } catch {} });
		await page.goto(`${base}/v2/#token=${token}`);
		await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 30000 });
		if (viewport.width <= 700) await page.click("#btn-side");
		await page.waitForFunction(() => document.querySelectorAll("#rows .row[data-session]").length === 3, null, { timeout: 15000 });
		assert.deepEqual(await strip(page), ["+ Space"], "no spaces yet: + Space");
		spaces = { "S-build": "Build", "S-ship": "Build", "S-notes": "Notes" };
		await page.waitForFunction(() => document.querySelectorAll("#spaces [data-space]").length === 3, null, { timeout: 15000 });
		assert.deepEqual(await strip(page), ["*All", "Build", "Notes", "+"]);
		const r = await page.evaluate(() => { const a = document.getElementById("spaces").getBoundingClientRect(), s = document.getElementById("side").getBoundingClientRect(); return a.left >= s.left - 1 && a.right <= s.right + 1; });
		assert.ok(r, "the strip fits the sidebar");
		await page.click('#spaces [data-space="Build"]');
		assert.deepEqual(await sessionRows(page), ["S-build", "S-ship"], "Build lists only its sessions");
		assert.equal(await page.evaluate(() => localStorage.phiSpace), "Build", "remembered like today's page");
		if (process.env.PHI_SHOTS_DIR) await page.screenshot({ path: join(process.env.PHI_SHOTS_DIR, `spaces-v2-${viewport.width}.png`) });
		// Move shipper to Notes from its row's right-click menu.
		await page.click('#rows .row[data-session="S-ship"]', { button: "right" });
		await page.click('.menu [data-item="Move to Notes"]');
		await page.waitForFunction(() => document.querySelectorAll("#rows .row[data-session]").length === 1, null, { timeout: 15000 });
		assert.deepEqual(moves.at(-1), { session: "S-ship", space: "Notes" });
		// An empty space says how to bring one in.
		spaces = { "S-ship": "Notes", "S-notes": "Notes", "S-x": "Empty" };
		await page.waitForFunction(() => document.querySelector('#spaces [data-space="Empty"]'), null, { timeout: 15000 });
		await page.click('#spaces [data-space="Empty"]');
		assert.match(await page.locator("#side .space-empty").innerText(), /No sessions in Empty/);
		await page.click('#spaces [data-space=""]');
		assert.equal((await sessionRows(page)).length, 3, "All lists every session");
		assert.deepEqual(errors, []);
	});
}
