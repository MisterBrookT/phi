// @area ui-phone @speed pr
// @passes-on-base only the selector: a tab now has an x beside it, which is not a tab
// @passes-on-base test repair (12-09): the code changed on purpose or the test's setup was stale (CHANGELOG 2026-12-09)
// brook 2026-12-09 (iPad 1180, Home Screen app, iOS 26, light): "the pane title 'phi' at the top of the chat, and the inactive
// inspector tabs 'Files' and 'Feed', look blurred and washed out, as if behind frosted glass. 'Work' (active) is clear."
// iOS 26 draws its scroll edge blur over the top ~40pt below the status bar of a black-translucent Home Screen app
// (github.com/rexdotsh/ios-pwa-top-blur). Top bars start below env(safe-area-inset-top) plus that band (--safe-top);
// inactive tabs keep the muted color at AA contrast (>= 4.5).
// One case per layout: iPad 1180, monitor 1920.
// @passes-on-base only adds the preload test-run already gives; a bare node --test now matches CI
// brook 2026-12-14 (a local run matches CI): load the hermetic env here too, so a bare `node --test` never sees this Mac's ~/.phi.
import '../../helpers/hermetic.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { ipad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };
const INSET = 47;

// brook 2026-12-28 (iPad Home Screen app): the top as tight as on the Mac, not an empty band above the whole row. Without black-translucent
// a new install starts below the status bar (inset 0); an icon added before keeps its style and its inset until it is added again.
test("Home Screen app: a new install has no band above the top line; an older one keeps it, under its inset", async t => {
	assert.doesNotMatch(remoteAppHtml, /black-translucent"/, "the page does not ask to lie under the status bar");
	const hub = await startFakeHub(remoteAppHtml.replaceAll("(display-mode:standalone)", "(min-width:1px)")), browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	for (const [width, height, middle, card] of [[1180, 788, 22, 52], [402, 812, 22, 44]]) {
		const page = await (await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, reducedMotion: "reduce" })).newPage();
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`); await settle(page);
		const at = async inset => { await page.evaluate(i => document.documentElement.style.setProperty("--safe-inset", `${i}px`), inset); await settle(page); return page.evaluate(() => { const b = document.getElementById("title").getBoundingClientRect(); return [Math.round(b.top + b.height / 2), document.getElementById("card").getBoundingClientRect().top]; }); };
		assert.deepEqual(await at(0), [middle, card], `${width}: new install`);
		assert.deepEqual(await at(32), [middle + 72, card + 72], `${width}: older install, inset 32 and the band of 40`);
	}
});

test("standalone adds the edge band to the safe top", () => {
	assert.match(remoteAppHtml, /--safe-top:calc\(var\(--safe-inset\) \+ var\(--edge-band\)\)/);
	assert.match(remoteAppHtml, /@media\(display-mode:standalone\)\{:root\{--edge-band:min\(40px,99\*var\(--safe-inset\)\)\}\}/);
	assert.doesNotMatch(remoteAppHtml.replace(/--safe-inset:env\(safe-area-inset-top\)/, ""), /env\(safe-area-inset-top\)/, "every top offset goes through --safe-top");
});

for (const vp of Object.keys(LAYOUTS)) test(`top bar (${vp}): title and inspector tabs sit below the safe top, hit their labels, AA contrast`, async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const v = LAYOUTS[vp];
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.addStyleTag({ content: `:root{--safe-inset:${INSET}px!important}` });
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	const r = await page.evaluate(() => {
		const rgb = c => c.match(/[\d.]+/g).slice(0, 3).map(Number);
		const lum = c => { const [r, g, b] = rgb(c).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
		const bg = el => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const a = c.match(/(?:,|\/)\s*([\d.]+)\)$/); if (!/transparent/.test(c) && !(a && +a[1] < 0.5)) return c; /* a faint fill (the picker's 4% tint) shows the colour under it */ } return "rgb(255,255,255)"; };
		/* brook 12-10 (Otty look): wide + mouse shows the inspector tabs as one popup picker button. */const pick = document.querySelector(".insp-pick"), els = [document.getElementById("title"), ...(pick && getComputedStyle(pick).display !== "none" ? [pick] : document.querySelectorAll(".insp-tabs [data-insp-tab]"))];
		return { safe: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--safe-inset")), items: els.map(el => {
			const b = el.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
			const [a, c] = [lum(getComputedStyle(el).color), lum(bg(el))];
			return { name: el.textContent.trim(), top: b.top, bar: el.parentElement.getBoundingClientRect().top + parseFloat(getComputedStyle(el.parentElement).paddingTop || 0), hit: el.contains(hit), ratio: (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05) };
		}) };
	});
	assert.equal(r.safe, INSET);
	assert.equal(r.items.length, 2, "title + the picker (12-27: on the iPad too)");
	for (const i of r.items) {
		assert.ok(i.hit, `${i.name}: elementFromPoint hits the label`);
		assert.ok(i.top >= INSET, `${i.name}: starts below the safe-area inset (${i.top})`);
		assert.ok(i.ratio >= 4.5, `${i.name}: contrast ${i.ratio.toFixed(2)} >= 4.5`);
	}
	assert.deepEqual(errors, []);
});
