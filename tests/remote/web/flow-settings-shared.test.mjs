// @area ui-phone @speed pr
// brook 2026-12-13: "Settings looks ugly: restyle it after Otty's own settings window. Settings is shared phi, not the
// experiment: the same settings component must serve the old and the new page (one code path), so the restyle applies to both."
// Rule: on both pages (/v1/ and /v2/) at 402, 1180 and 1920 the page's own settings control opens one Settings component
// (same section ids, same classes) painting Otty's measured values (~/.phi/otty-ref/otty-settings-values.md): a 212 px
// section column on wide screens, 12 px card radius, 44 px rows, 38x22 toggles, 22 px section title.
// Writes ~/.phi/shots/otty2-settings-<page>-<width>.png when PHI_SHOTS=1.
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

async function openSettings(t, pg, viewport) {
	const page = await newPage(t, { viewport, colorScheme: "dark", hasTouch: viewport.width < 1900 }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
	await page.goto(`${base}/${pg}/#token=${token}`);
	if (pg === "v2") {
		await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
		await page.click("#btn-settings");
	} else {
		await page.getByText("hello there").first().waitFor();
		if (viewport.width <= 760) await page.evaluate(() => setDrawer(true));
		await page.click("#appearanceButton");
	}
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
		sections: [...root.querySelectorAll(".set-sec")].map(s => s.id),
		classes: [...new Set([...root.querySelectorAll("*")].flatMap(el => [...el.classList]).filter(c => c.startsWith("set-") && c !== "set-off" && c !== "set-miss"))].sort(),
		navWidth: vis(nav) ? nav.getBoundingClientRect().width : 0, cardRadius: cs(card, "borderTopLeftRadius"), minRow: Math.min(...rows), rowMin: cs(root.querySelector(".set-card>.set-row"), "minHeight"),
		tog: tog && [tog.getBoundingClientRect().width, tog.getBoundingClientRect().height], titleSize: cs(title, "fontSize"), fits: box.getBoundingClientRect().right <= innerWidth + 1,
	};
});

const seen = {};
for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${layout} ${viewport.width}: the old and the new page open the same Settings, in Otty's look`, async t => {
		for (const pg of ["v1", "v2"]) {
			const { page, errors } = await openSettings(t, pg, viewport);
			if (viewport.width > 760) await page.click('[data-set-nav="device"]');
			else await page.locator("#set-device").scrollIntoViewIfNeeded();
			const s = await read(page);
			seen[`${pg}-${layout}`] = s;
			assert.ok(s.navWidth === (viewport.width > 760 ? 212 : 0), `${pg}: section column 212 px on wide screens, none on the phone (${s.navWidth})`);
			assert.equal(s.cardRadius, "12px", pg);
			assert.equal(s.rowMin, "44px", pg); assert.ok(s.minRow >= 44, `${pg}: rows at least 44 px (${s.minRow})`);
			assert.deepEqual(s.tog, [38, 22], `${pg}: toggle 38x22`);
			assert.equal(s.titleSize, "22px", `${pg}: section title 22 px`);
			assert.ok(s.fits, `${pg}: fits the screen`);
			// Theme: a select pill on both pages; picking a theme applies it.
			if (viewport.width > 760) await page.click('[data-set-nav="look"]'); else await page.locator("#set-look").scrollIntoViewIfNeeded();
			await page.selectOption("select[data-theme]", "glass-light");
			assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "glass-light", `${pg}: the pick applies`);
			await page.selectOption("select[data-theme]", "auto");
			if (process.env.PHI_SHOTS) await page.screenshot({ path: join(homedir(), ".phi/shots", `otty2-settings-${pg}-${viewport.width}.png`) });
			assert.deepEqual(errors, [], pg);
			await page.close();
		}
		const a = seen[`v1-${layout}`], b = seen[`v2-${layout}`];
		assert.deepEqual(a.sections, b.sections, "same section ids");
		assert.deepEqual(a.classes, b.classes, "same component classes");
	});
}
