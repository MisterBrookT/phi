// @area relay/pins @speed pr
// brook 2026-12-13 (tried the New page in Phi.app, "ugly next to Otty"): "match ui font, mono font and sizes, spacing, colours,
// radii from the theme file"; "the window title (tab/session name) sits centred in the top bar of the window like Otty, not
// inside the content; no second title row above the terminal"; "no meaningless icons in the sidebar: Otty's rows are plain
// names (a spinner only when busy)"; "the sidebar groups like Otty (by project) with workers nested under the session that
// started them"; "Otty uses macOS vibrancy: in Phi.app the page is glass; the browser page keeps a solid tint".
// Rule: at 1747x891 (brook's window), 1180 and 402 on /v2/: the tab name is centred in the window's top bar and the terminal
// starts right under it; a terminal or pi session row has no icon, a busy one a spinner; By Project puts sessions under
// Otty-style headers with a worker nested under its parent; the terminal is Monaco 20 on the Mac with Otty's 12 x 27 cells and
// a transparent grid, 8 px container padding; the 188 px details panel shows its tab as a dropdown; with .is-mac-app the
// page is see-through, without it solid. Writes ~/.phi/shots/otty2-<width>.png when PHI_SHOTS=1.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser, ensureTab } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-otty-"));
process.env.STATE_EVENTS = join(dir, "events");
const { emit } = await import("../../../state/index.ts");
for (const [id, name, cwd, parent, busy] of [["S-phi", "phi", "/w/tools/phi", null, true], ["S-hub", "hub", "/w/hub"], ["S-worker", "worker-keys", "/w/tools/phi", "S-phi"], ["S-anon", null, "/w/travel"]]) {
	emit("session", id, "started", { fields: { pid: process.pid, cwd, ...(name ? { name } : {}), ...(parent ? { parent } : {}) } });
	if (busy) emit("session", id, "busy");
}
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "o".repeat(32), browser = useBrowser();
let hub, base;
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/api/term/ui`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ group: "project" }) });
});
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

async function open(t, viewport, mac = false) {
	const page = await newPage(t, { viewport, colorScheme: "dark" }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	if (mac) await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("is-mac-app")));
	await page.goto(`${base}/v2/#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
	await ensureTab(page);
	// brook 12-20: /v2/ spawns no shell on a visit with no tab; this test opens its own.
	await ensureTab(page);
	await page.waitForFunction(() => document.querySelector('#rows .row[data-id="S-worker"]'), null, { timeout: 10000 });
	return { page, errors };
}
/** Read the sidebar in one step: it redraws on each poll. */
const side = page => page.evaluate(() => [...document.querySelectorAll("#rows > *")].map(el => el.classList.contains("ghead")
	? { head: el.textContent.trim() } : { id: el.dataset.id, depth: Number(el.style.getPropertyValue("--depth") || 0), icons: el.querySelectorAll(".kind-ic,.orb").length, spin: !!el.querySelector(".badge.spin") }));

for (const [name, viewport] of [["Mac 1747", { width: 1747, height: 891 }], ["iPad 1180", { width: 1180, height: 820 }], ["iPhone 402", { width: 402, height: 874 }]]) {
	test(`${name}: title centred in the top bar, plain rows, groups with nested workers, Otty's terminal`, async t => {
		const { page, errors } = await open(t, viewport);
		const wide = viewport.width > 700;
		// The title: centred in the window's top bar; the terminal starts under the bar, with no title row of its own.
		await page.waitForFunction(() => document.getElementById("wtitle").textContent.trim());
		const g = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return { title: r("#wtitle"), bar: r("#titlebar"), terms: r("#terms"), rows: document.querySelectorAll("#terms h1,#terms .tab-title").length }; });
		assert.ok(Math.abs(g.title.left + g.title.width / 2 - (g.bar.left + g.bar.width / 2)) <= 1, "title centred in the bar");
		assert.ok(g.title.top >= g.bar.top && g.title.bottom <= g.bar.bottom, "title inside the top bar");
		// brook 12-20: wide, the terminal is a floating card 4 px under the bar; the phone keeps it flush.
		assert.ok(Math.abs(g.terms.top - g.bar.bottom - (wide ? 4 : 0)) <= 1, "terminal right under the bar");
		if (wide) assert.equal(g.bar.top, 0, "the bar is the window's top strip");
		// Sidebar: Otty's By Project headers; the worker under its parent; plain names; a spinner only on the busy session.
		if (!wide) await page.click("#btn-side");
		const rows = await side(page);
		const at = id => rows.findIndex(r => r.id === id);
		assert.ok(rows.some(r => r.head === "Phi") && rows.some(r => r.head === "Hub"), "project headers");
		assert.equal(at("S-worker"), at("S-phi") + 1, "worker right under its parent");
		assert.equal(rows[at("S-worker")].depth, 1, "nested one level");
		assert.ok(rows.filter(r => r.id).every(r => r.icons === 0), "no icon on terminal or session rows");
		// 12-13 in Phi.app: unnamed sessions all read "pi"; like Otty (title, else folder) they show their folder.
		assert.equal(await page.locator('#rows .row[data-id="S-anon"] .title').innerText(), "travel");
		assert.deepEqual(rows.filter(r => r.spin && r.id.startsWith("S-")).map(r => r.id), ["S-phi"], "a session spins only while busy");
		// Terminal: the theme's mono font; on the Mac Otty's size 20 and its 12 x 27 cells; transparent grid; container padding 8.
		const term = await page.evaluate(() => { const tab = [...window.__tabs.values()].find(x => x.el.classList.contains("on")), m = tab.t.renderer?.getMetrics?.();
			const cs = getComputedStyle(tab.el); return { caret: cs.caretColor, font: tab.t.options.fontFamily, size: tab.t.options.fontSize, bg: tab.t.options.theme.background, m, pad: [cs.right, cs.bottom].map(parseFloat) }; });
		assert.match(term.font, /^Monaco,/);
		assert.equal(term.bg, "rgba(0,0,0,0)");
		assert.deepEqual(term.pad, wide ? [8, 8] : [4, 4], "Otty's container padding 8 (4 on the phone)");
		// 12-13 in Phi.app: WebKit drew its text caret down the (contenteditable) pane as a full-height white line.
		assert.equal(term.caret, "rgba(0, 0, 0, 0)", "no browser caret over the terminal");
		if (viewport.width >= 1400) { assert.equal(term.size, 20); assert.deepEqual([term.m.width, term.m.height], [12, 27]); }
		// Details panel at Otty's 188 px: the current tab as a dropdown, not a strip of icons.
		if (wide) {
			assert.equal(await page.locator("#dpick").isVisible(), true);
			assert.match(await page.locator("#dpick").innerText(), /Info/);
			assert.equal(await page.locator("#dtabs .dtab[draggable]").first().isVisible(), false);
		}
		if (process.env.PHI_SHOTS) await page.screenshot({ path: join(homedir(), ".phi/shots", `otty2-${viewport.width}.png`) });
		assert.deepEqual(errors, []);
	});
}

test("Mac app glass: see-through page in Phi.app, a solid tint in the browser", async t => {
	const bg = page => page.evaluate(() => ["html", "body", "#terms"].map(s => getComputedStyle(document.querySelector(s)).backgroundColor));
	const app = (await open(t, { width: 1747, height: 891 }, true)).page;
	assert.deepEqual(await bg(app), ["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"]);
	assert.equal(await app.evaluate(() => getComputedStyle(document.getElementById("side")).backgroundColor), "rgba(37, 40, 50, 0.365)", "the sidebar keeps Otty's veil");
	const web = (await open(t, { width: 1747, height: 891 })).page;
	assert.notEqual((await bg(web))[1], "rgba(0, 0, 0, 0)", "the browser page keeps its solid tint");
});
