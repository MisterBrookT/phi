// @area ui-phone @speed pr
// brook 2026-12-10: "Otty's glass look for the Phi Mac app. The sidebar and the inspector are see-through, showing the desktop
// blurred behind the window (macOS vibrancy); the chat in the middle is a rounded card (radius ~12px, soft shadow, small margin
// from the window edge) on top. The phone and the plain browser page must look exactly as today."
// brook's wish, 2026-12-27: one wide look. A browser has the same panels and card over a painted page (flow-wide-one-look); the phone is unchanged.
// The app marks the page with <html class="is-mac-app"> (apps/phi-mac init script); only then, on wide screens, is the glass on.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const CASES = [
	{ name: "mac app 1920", width: 1920, height: 1080, mac: true, glass: true },
	{ name: "browser 1920", width: 1920, height: 1080, mac: false, glass: false },
	{ name: "mac app on iPhone width 402", width: 402, height: 874, mac: true, glass: false },
	{ name: "browser 402", width: 402, height: 874, mac: false, glass: false },
];

async function measure(browser, hub, c, scheme, theme) {
	const ctx = await browser.newContext({ viewport: { width: c.width, height: c.height }, reducedMotion: "reduce", colorScheme: scheme, locale: "en-US" });
	const page = await ctx.newPage();
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(({ mac, theme }) => { localStorage.phiRemoteSession = "work"; if (theme) localStorage.phiTheme = theme; if (mac) document.addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("is-mac-app")); }, { mac: c.mac, theme });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	if (c.width > 760) { await page.evaluate(() => ws.toggleInspector(true)); await settle(page); }
	const m = await page.evaluate(() => {
		const cs = s => getComputedStyle(document.querySelector(s));
		const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return c === "transparent" ? 0 : 1; const p = m[1].split(/[\s,/]+/).filter(Boolean); return p.length > 3 ? Number(p[3]) : 1; };
		return { html: alpha(cs("html").backgroundColor), body: alpha(cs("body").backgroundColor), app: alpha(cs(".app").backgroundColor),
			side: alpha(cs("aside.list").backgroundColor), insp: alpha(cs("#inspector").backgroundColor),
			radius: parseFloat(cs(".card").borderTopLeftRadius), shadow: cs(".card").boxShadow, cardBg: alpha(cs(".card").backgroundColor),
			margin: parseFloat(cs(".card").marginTop) };
	});
	return { m, page, ctx };
}

for (const scheme of ["light", "dark"]) test(`mac glass (${scheme}): a see-through page only in the Mac app on wide screens`, async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const plain = {};
	for (const c of CASES) {
		const { m, page, ctx } = await measure(browser, hub, c, scheme);
		if (c.glass) {
			assert.equal(m.body, 0, "body background transparent");
			assert.equal(m.html, 0, "html background transparent");
			assert.equal(m.app, 0, ".app background transparent");
			assert.ok(m.side < 1, `sidebar not opaque (${m.side})`);
			assert.ok(m.insp < 1, `inspector not opaque (${m.insp})`);
			if (scheme === "dark") {
				assert.equal(m.radius, 0, "Glass Dark has no chat card");
				assert.equal(m.shadow, "none", "Glass Dark has no chat-card shadow");
			} else {
				assert.ok(m.radius > 0, `card radius ${m.radius}`);
				assert.notEqual(m.shadow, "none", "card has a shadow");
				assert.equal(m.cardBg, 1, "the card is opaque");
				assert.ok(m.margin > 0, "card sits off the window edge");
			}
			if (scheme === "light") { mkdirSync(".shots", { recursive: true }); await page.screenshot({ path: ".shots/glass.png" }); }
		} else {
			assert.equal(m.body, 1, `${c.name}: body stays opaque`);
			if (c.width < 761) assert.equal(m.side, 1, `${c.name}: sidebar stays opaque`);
			const key = c.width;
			if (plain[key]) assert.deepEqual(m, plain[key], `${c.name}: the Mac class changes nothing off wide screens`);
			else plain[key] = m;
		}
		await ctx.close();
	}
});

test("Floating Card keeps a rounded chat card on the Mac app", async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const { m, ctx } = await measure(browser, hub, CASES[0], "dark", "floating-card");
	assert.ok(m.radius > 0, `card radius ${m.radius}`);
	assert.notEqual(m.shadow, "none", "Floating Card has a shadow");
	assert.ok(m.margin > 0, "Floating Card sits off the window edge");
	await ctx.close();
});
