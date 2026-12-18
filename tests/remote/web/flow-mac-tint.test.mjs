// @area ui-phone @speed pr
// brook 2026-12-18: "One tint from the theme: Otty's glass-dark has [sidebar] background = "#2528325d" (~36% alpha) and the
// details panel none. --mac-side-tint comes from the theme's sidebar background alpha (one key drives both), so sidebar +
// inspector paint one ~36% tint over the glass."
// In the Mac app (<html class="is-mac-app">) at 1920 the sidebar and inspector paint the theme's [sidebar].background as is
// (alpha ~0.36), and html / body stay transparent, in light and dark.
// brook 12-18 (live side-by-side): light is Otty's light glass, no tint (alpha 0): the frosted material shows the wallpaper.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const { themeFiles } = await import("../../../plugins/remote/web/themes/index.ts");
const { rgba } = await import("../../../plugins/remote/web/core/css/00-theme.ts");

for (const [scheme, theme, alpha] of [["light", "glass-light", 0], ["dark", "glass-dark", 0.36]]) test(`mac tint (${scheme}): sidebar and inspector paint the theme's sidebar tint (alpha ${alpha})`, async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: "reduce", colorScheme: scheme, locale: "en-US" });
	const page = await ctx.newPage();
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; document.addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("is-mac-app")); });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.evaluate(() => ws.toggleInspector(true));
	await settle(page);
	const m = await page.evaluate(() => {
		const bg = s => getComputedStyle(document.querySelector(s)).backgroundColor;
		return { theme: document.documentElement.dataset.theme, html: bg("html"), body: bg("body"), side: bg("aside.list"), insp: bg("#inspector") };
	});
	assert.equal(m.theme, theme);
	const want = rgba(themeFiles[theme].sidebar.background);
	const parts = c => { const p = /rgba?\(([^)]+)\)/.exec(c)[1].split(/[\s,/]+/).filter(Boolean).map(Number); return p.length > 3 ? p : [...p, 1]; };
	for (const [k, c] of [["sidebar", m.side], ["inspector", m.insp]]) {
		const [r, g, b, a] = parts(c);
		assert.ok(Math.abs(a - alpha) < 0.02, `${k} alpha ~${alpha} (${c})`);
		if (alpha) assert.deepEqual([r, g, b], want.slice(0, 3), `${k} is the theme's [sidebar] colour (${c})`);
	}
	assert.equal(parts(m.html)[3], 0, "html transparent");
	assert.equal(parts(m.body)[3], 0, "body transparent");
});
