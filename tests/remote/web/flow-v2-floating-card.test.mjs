// @area ui-phone @speed pr
// brook 12-20 (/v2/ readiness, item 3): "brook's look is Otty Glass Dark with the Floating Card layout (the terminal on a
// card floating over a glass background)"; the live /v2/ showed a flat olive page with no card edge or shadow. With brook's
// saved look (theme Auto in dark mode -> /api/theme dark = glass-dark), the terminal sits in a card (radius, shadow,
// margin) and the page behind it is the glass backdrop, not a flat colour. Cases at 1180 and 1920.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-card-"));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "c".repeat(32), browser = useBrowser();
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

for (const viewport of [{ width: 1180, height: 820 }, { width: 1920, height: 1080 }]) {
	test(`v2 ${viewport.width}: Glass Dark puts the terminal in a floating card over a glass backdrop`, async t => {
		const page = await newPage(t, { viewport, colorScheme: "dark" });
		await page.goto(`${base}/v2/#token=${token}`);
		await page.waitForFunction(() => document.documentElement.dataset.theme && document.querySelector("#terms"), null, { timeout: 20000 });
		if (process.env.SHOTS) { await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env.SHOTS}/chromium-${viewport.width}.png` }); }
		const s = await page.evaluate(() => {
			const c = getComputedStyle(document.querySelector("#terms")), b = getComputedStyle(document.body);
			return { theme: document.documentElement.dataset.theme, radius: parseFloat(c.borderTopLeftRadius), shadow: c.boxShadow, marginBottom: parseFloat(c.marginBottom), bodyImage: b.backgroundImage };
		});
		assert.equal(s.theme, "glass-dark");
		assert.ok(s.radius >= 8, `card radius (${s.radius})`);
		assert.notEqual(s.shadow, "none", "card shadow");
		assert.ok(s.marginBottom > 0, `card floats off the window edge (${s.marginBottom})`);
		assert.match(s.bodyImage, /gradient/, "glass backdrop behind the card");
	});
}
