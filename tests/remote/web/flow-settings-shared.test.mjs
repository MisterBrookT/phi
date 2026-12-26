// @area ui-phone @speed pr
// brook 2026-12-13: "Settings looks ugly: restyle it after Otty's own settings window. Settings is shared phi, not the
// experiment: the same settings component must serve the old and the new page (one code path), so the restyle applies to both."
// Rule: at 402, 1180 and 1920 the page's own settings control opens Settings
// painting Otty's measured values (~/.phi/otty-ref/otty-settings-values.md): a 212 px
// section column on wide screens, 12 px card radius, 44 px rows, 38x22 toggles, 22 px section title.
// Writes ~/.phi/shots/otty2-settings-<width>.png when PHI_SHOTS=1.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-settings-"));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "e".repeat(32), browser = useBrowser();
let hub, base;
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "work", named: true, cwd: "/tmp", busy: false, messages: [{ id: "u", role: "user", text: "hello there" }] }) });
});
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

async function openSettings(t, viewport) {
	const page = await newPage(t, { viewport, colorScheme: "dark", hasTouch: viewport.width < 1900 }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	await page.goto(`${base}/#token=${token}`);
	await page.getByText("hello there").first().waitFor();
	if (viewport.width <= 760) await page.evaluate(() => setDrawer(true));
	await page.click("#appearanceButton");
	await page.locator(".set-root").waitFor();
	return { page, errors };
}

const read = page => page.evaluate(() => {
	const root = document.querySelector(".set-root"), box = root.parentElement.closest(".set-dialog") || root.parentElement;
	const cs = (el, p) => el && getComputedStyle(el)[p], vis = el => el && el.getClientRects().length > 0;
	const nav = root.querySelector(".set-nav"), card = root.querySelector(".set-sec:not(.set-off):not([hidden]) .set-card");
	const tog = [...root.querySelectorAll(".set-tog")].find(vis), title = [...root.querySelectorAll(".set-title,.set-h")].find(vis);
	const rows = [...root.querySelectorAll(".set-card>.set-row:not(.insp-set-sec)")].filter(vis).map(r => r.getBoundingClientRect().height);
	return {
		navWidth: vis(nav) ? nav.getBoundingClientRect().width : 0, cardRadius: cs(card, "borderTopLeftRadius"), minRow: Math.min(...rows), rowMin: cs(root.querySelector(".set-card>.set-row"), "minHeight"),
		tog: tog && [tog.getBoundingClientRect().width, tog.getBoundingClientRect().height], titleSize: cs(title, "fontSize"), fits: box.getBoundingClientRect().right <= innerWidth + 1,
	};
});

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${layout} ${viewport.width}: Settings opens in Otty's look`, async t => {
		const { page, errors } = await openSettings(t, viewport);
		if (viewport.width > 760) await page.click('[data-set-nav="device"]');
		else await page.locator("#set-device").scrollIntoViewIfNeeded();
		const s = await read(page);
		assert.ok(s.navWidth === (viewport.width > 760 ? 212 : 0), `section column 212 px on wide screens, none on the phone (${s.navWidth})`);
		assert.equal(s.cardRadius, "12px");
		assert.equal(s.rowMin, "44px"); assert.ok(s.minRow >= 44, `rows at least 44 px (${s.minRow})`);
		assert.deepEqual(s.tog, [38, 22], `toggle 38x22`);
		assert.equal(s.titleSize, "22px", `section title 22 px`);
		assert.ok(s.fits, `fits the screen`);
		// Theme: a select pill; picking a theme applies it.
		if (viewport.width > 760) await page.click('[data-set-nav="look"]'); else await page.locator("#set-look").scrollIntoViewIfNeeded();
		await page.selectOption("select[data-theme]", "glass-light");
		assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "glass-light", `the pick applies`);
		await page.selectOption("select[data-theme]", "auto");
		if (process.env.PHI_SHOTS) await page.screenshot({ path: join(homedir(), ".phi/shots", `otty2-settings-${viewport.width}.png`) });
		assert.deepEqual(errors, []);
	});
}
