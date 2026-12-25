// @area ui-phone @speed pr
// brook 2026-12-16 (ui-plain, footer at iPhone 402: "↑48k ↓9.1k R1.2M W61k CH 91.4% 3…" cut the evening moon off-screen):
// the footer's notices (the evening moon ☾, any one-glyph state mark) never truncate; the token counts shorten instead.
// Rule: when the footer shows a moon, its box is inside the viewport at iPhone 402, iPad 1180 and monitor 1920.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const shots = process.env.PHI_SHOTS;

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`footer moon stays on screen; counts shorten (${layout} ${viewport.width})`, async t => {
		const hub = await startFakeHub(remoteAppHtml);
		hub.state.details.work.footer = { ...hub.state.details.work.footer, metrics: "↑48k ↓9.1k R1.2M W61k CH 91.4% 31.2%/400k (auto)", notices: "☾", right: "claude-opus-5-5 medium" };
		const browser = await launch();
		t.after(async () => { await browser.close(); await hub.close(); });
		const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", colorScheme: "dark", locale: "en-US" });
		const page = await ctx.newPage();
		await page.clock.setFixedTime(new Date(STATE.now));
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
		await settle(page);
		await page.locator("#piFooter .pf-notices").waitFor();
		const r = await page.$eval("#piFooter .pf-notices", e => { const b = e.getBoundingClientRect(); return { left: b.left, right: b.right, text: e.textContent, clip: e.scrollWidth > e.clientWidth }; });
		assert.equal(r.text, "☾");
		assert.equal(await page.locator("#piFooter .pf-moon").getAttribute("title"), "evening");
		assert.ok(r.left >= 0 && r.right <= viewport.width, `moon inside the viewport (${r.left}-${r.right})`);
		assert.equal(r.clip, false, "the moon is not truncated");
		if (shots) await page.locator("#piFooter").screenshot({ path: `${shots}/footer-moon-${viewport.width}.png` });
	});
}
