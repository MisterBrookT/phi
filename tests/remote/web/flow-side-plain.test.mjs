// @area ui-phone @speed pr
// brook 2026-12-16 (ui-plain): "Sidebar: no icons on session rows by default (plain text names). Remove the default icon
// code, not just hide it; keep an icon only where it carries state (busy spinner, unread dot)." and "Sidebar header buttons
// (+ new session, settings): copy Otty's look and interaction pixel for pixel ... Match size, stroke, spacing, hover and
// pressed states, tooltip; measure from the screenshots."
// Rule: a session row is its name; the only marks on it are state (the busy spinner, a needs-you mark, a count). The two
// header buttons have Otty's title-bar button box, measured on ~/.phi/otty-ref/otty-title-center.png (2x retina): the
// chevron and panel buttons are 26x24 CSS px, radius 6, 2 px apart (centres 27-28 px apart), a 16 px Lucide glyph with
// stroke 2 (12x11 px drawn, 1.3 px lines), tertiary colour at rest; hover = Otty's [tab.hover] fill rgba(255,255,255,.10)
// and the primary text colour; pressed = [tab.active] fill rgba(255,255,255,.16); the tooltip is the native title. The phone
// keeps a 44 px touch area around the same visible box. One case per layout.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const OTTY = { w: 26, h: 24, radius: 6, gap: 2, glyph: 16, stroke: 2, hover: "rgba(255, 255, 255, 0.1)", pressed: "rgba(255, 255, 255, 0.16)" };

for (const [layout, viewport, touch] of [["iPhone", { width: 402, height: 874 }, true], ["iPad", { width: 1180, height: 820 }, true], ["monitor", { width: 1920, height: 1080 }, false]]) {
	test(`sidebar plain rows and Otty header buttons (${layout} ${viewport.width})`, async t => {
		const hub = await startFakeHub(remoteAppHtml), browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const ctx = await browser.newContext({ viewport, hasTouch: touch, reducedMotion: "reduce", colorScheme: "dark", locale: "en-US" });
		const page = await ctx.newPage(), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.clock.setFixedTime(new Date(STATE.now));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; localStorage.phiTheme = "glass-dark"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
		await settle(page);
		if (layout === "iPhone") { await page.evaluate(() => setDrawer(true)); await settle(page, 200); }
		const m = await page.evaluate(() => {
			const rows = [...document.querySelectorAll("#sessions .row[data-id]")];
			const btn = id => { const b = document.getElementById(id), r = b.getBoundingClientRect(), s = getComputedStyle(b), svg = b.querySelector("svg");
				return { w: r.width, h: r.height, left: r.left, right: r.right, radius: parseFloat(s.borderTopLeftRadius), title: b.title, bg: s.backgroundColor,
					glyph: svg.getBoundingClientRect().width, stroke: svg.getAttribute("stroke-width"), color: s.color }; };
			return { n: rows.length, icons: rows.flatMap(r => [...r.querySelectorAll("svg,.row-ic")].filter(e => !e.closest(".state")).map(() => r.dataset.id)),
				states: rows.filter(r => r.querySelector(".state.working")).length, busy: sessions.filter(s => s.busy).length,
				code: ["ICONS", "iconOf", "sessionIcon", "setIcon"].filter(k => { try { return typeof eval(k) !== "undefined"; } catch { return false; } }),
				set: btn("appearanceButton"), add: btn("newSession") };
		});
		assert.ok(m.n >= 3, "rows drawn");
		assert.deepEqual(m.icons, [], "no icon on a session row except its state");
		assert.ok(m.states > 0 && m.states <= m.busy, "the busy spinner stays");
		assert.deepEqual(m.code, [], "the default icon code is gone");
		for (const [name, b] of [["Settings", m.set], ["New session", m.add]]) {
			assert.equal(b.title, name, `${name}: tooltip`);
			assert.deepEqual([b.w, b.h, b.radius], [OTTY.w, OTTY.h, OTTY.radius], `${name}: Otty's box`);
			assert.deepEqual([b.glyph, b.stroke], [OTTY.glyph, String(OTTY.stroke)], `${name}: Otty's glyph size and stroke`);
			assert.equal(b.bg, "rgba(0, 0, 0, 0)", `${name}: no fill at rest`);
		}
		assert.equal(Math.round(m.add.left - m.set.right), OTTY.gap, "2 px between the buttons");
		if (!touch) {
			await page.hover("#newSession"); await settle(page);
			assert.equal(await page.$eval("#newSession", b => getComputedStyle(b).backgroundColor), OTTY.hover, "hover fill");
			const box = await page.locator("#newSession").boundingBox();
			await page.mouse.move(box.x + 5, box.y + 5); await page.mouse.down();
			assert.equal(await page.$eval("#newSession", b => getComputedStyle(b).backgroundColor), OTTY.pressed, "pressed fill");
			await page.mouse.up();
		} else {
			// The visible box is Otty's; the touch area is 44 px.
			const hit = await page.evaluate(() => { const r = document.getElementById("newSession").getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top - 8)?.closest("#newSession") ? 1 : 0; });
			assert.equal(hit, 1, "touch area reaches past the visible box");
		}
		assert.deepEqual(errors, []);
	});
}
