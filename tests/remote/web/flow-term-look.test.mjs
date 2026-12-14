// @area relay/pins @speed pr
// @passes-on-base 12-12 flake fix only (rows redraw between locate and read under load); no behaviour change to fail on base
// brook 2026-12-12: "give the NEW page Otty's Glass Dark look exactly, and the light theme ('Floating Card') too. One glass
// tint across the window, sidebar 187 and details 188 px, 13 px UI text, rows 38 px apart, tab states (idle, hover, active),
// the badges, and the title bar. Put the values in one set of CSS variables per theme; follow the device's light or dark mode."
// Rule: at 1747x891 each theme (picked by the device's colour scheme) paints the values in its variables, which equal Otty's
// theme files; 1180 keeps the same widths; 402 keeps the 13 px text. Writes ~/.phi/shots/v2-<theme>.png when PHI_SHOTS=1.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-look-"));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "t".repeat(32), browser = useBrowser();
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

// Otty's values (glass-dark.ottytheme, floating-card.ottytheme; window tint measured on otty-1747.png).
const themes = {
	dark: { surface: "rgb(46, 55, 33)", side: "rgba(37, 40, 50, 0.365)", tab: "rgb(201, 206, 219)", hover: "rgba(255, 255, 255, 0.1)", active: "rgba(255, 255, 255, 0.16)",
		activeText: "rgb(255, 255, 255)", activeBorder: "rgba(255, 255, 255, 0.18)", weight: ["400", "500"], radius: "8px", title: "rgb(220, 224, 234)", dot: "rgb(180, 217, 121)" },
	light: { surface: "rgb(236, 236, 238)", side: "rgba(0, 0, 0, 0)", tab: "rgb(82, 82, 91)", hover: "rgba(0, 0, 0, 0.04)", active: "rgba(255, 255, 255, 0.9)",
		activeText: "rgb(24, 24, 27)", activeBorder: "rgb(229, 229, 229)", weight: ["400", "700"], radius: "6px", title: "rgb(82, 82, 91)", dot: "rgb(0, 0, 0)" },
};

async function open(t, viewport, colorScheme) {
	const page = await newPage(t, { viewport, colorScheme }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${base}/v2/#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
	for (let i = 0; i < 3; i++) await page.evaluate(() => window.__newTab({ cwd: "/tmp" }));
	await page.waitForFunction(() => document.querySelectorAll("#rows .row").length >= 3, null, { timeout: 10000 });
	await page.waitForTimeout(400);
	return { page, errors };
}
// The sidebar redraws its rows on each poll, so a row can be missing for a moment (CI 12-12): read in one step, retry until found.
const style = async (page, sel, props) => {
	for (let i = 0; i < 40; i++) {
		const got = await page.evaluate(([s, ps]) => { const el = document.querySelector(s); if (!el) return null; const c = getComputedStyle(el); return Object.fromEntries(ps.map(p => [p, c.getPropertyValue(p)])); }, [sel, props]);
		if (got) return got;
		await page.waitForTimeout(50);
	}
	throw new Error(`${sel} not found`);
};

for (const [mode, want] of Object.entries(themes)) {
	test(`1747x891 ${mode}: Otty's widths, 13 px text, rows 38 px apart, tab states, badge and title bar colours`, async t => {
		const { page, errors } = await open(t, { width: 1747, height: 891 }, mode);
		assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), mode, "follows the device mode");
		assert.equal((await page.locator("#side").boundingBox()).width, 187);
		assert.equal((await page.locator("#details").boundingBox()).width, 188);
		assert.equal((await style(page, "body", ["font-size"]))["font-size"], "13px");
		const tops = await page.$$eval("#rows .row", r => r.map(x => x.getBoundingClientRect().top));
		for (let i = 1; i < tops.length; i++) assert.equal(tops[i] - tops[i - 1], 38, "rows 38 px apart");
		// One tint: body, sidebar veil, details veil; the side panels span the title bar.
		assert.equal((await style(page, "body", ["background-color"]))["background-color"], want.surface);
		assert.equal((await style(page, "#side", ["background-color"]))["background-color"], want.side);
		assert.equal((await style(page, "#details", ["background-color"]))["background-color"], want.side);
		assert.equal((await page.locator("#side").boundingBox()).y, 0, "sidebar runs under the title bar");
		assert.equal((await style(page, "#titlebar", ["color"])).color, want.title);
		// Tab states.
		const idle = await style(page, "#rows .row:not(.on)", ["color", "font-weight", "background-color", "border-radius"]);
		assert.deepEqual([idle.color, idle["font-weight"], idle["background-color"], idle["border-radius"]], [want.tab, want.weight[0], "rgba(0, 0, 0, 0)", want.radius]);
		const on = await style(page, "#rows .row.on", ["color", "font-weight", "background-color", "border-top-color"]);
		assert.deepEqual([on.color, on["font-weight"], on["background-color"], on["border-top-color"]], [want.activeText, want.weight[1], want.active, want.activeBorder]);
		// A poll can redraw the rows between the hover and the read (CI 12-12): hover again until a hovered row is read.
		let hover = "";
		for (let i = 0; i < 10 && !hover; i++) { await page.hover("#rows .row:not(.on)"); await page.waitForTimeout(50); hover = await page.evaluate(() => { const r = document.querySelector("#rows .row:not(.on):hover"); return r ? getComputedStyle(r).backgroundColor : ""; }); }
		assert.equal(hover, want.hover);
		// Badge: the finished dot is the theme accent.
		// Add and read in one step: a poll can redraw the rows in between and drop the probe (CI 12-12).
		assert.equal(await page.evaluate(() => { const b = document.createElement("span"); b.className = "badge dot"; document.querySelector("#rows .row").append(b); const c = getComputedStyle(b).backgroundColor; b.remove(); return c; }), want.dot);
		if (process.env.PHI_SHOTS) await page.screenshot({ path: join(homedir(), ".phi/shots", `v2-${mode === "dark" ? "glass-dark" : "floating-card"}.png`) });
		assert.deepEqual(errors, []);
	});
}

test("1180 keeps 187 / 188 and 38 px rows; 402 keeps 13 px text", async t => {
	const { page } = await open(t, { width: 1180, height: 820 }, "dark");
	assert.equal((await page.locator("#side").boundingBox()).width, 187);
	assert.equal((await page.locator("#details").boundingBox()).width, 188);
	const tops = await page.$$eval("#rows .row", r => r.map(x => x.getBoundingClientRect().top));
	assert.equal(tops[1] - tops[0], 38);
	const phone = (await open(t, { width: 402, height: 874 }, "light")).page;
	assert.equal((await style(phone, "body", ["font-size"]))["font-size"], "13px");
});
