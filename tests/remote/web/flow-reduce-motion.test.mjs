// @area ui-phone @speed commit @real
// brook 12-18 (otty top 5, item 5a): "reduce-motion audit: every CSS transition/animation in plugins/remote/web honours
// prefers-reduced-motion (one rule, plus a test that lists any animation not covered)".
// Rule: with reduced motion on, no element of the phone page (v1 and v2) has a running transition or animation longer than 1ms.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startFakeHub, settle } from "../../helpers/ui-net.mjs";

const moving = () => {
	const ms = v => Math.max(...v.split(",").map(s => s.trim().endsWith("ms") ? parseFloat(s) : parseFloat(s) * 1000));
	const out = new Set();
	for (const el of document.querySelectorAll("*")) for (const pseudo of [null, "::before", "::after"]) {
		const cs = getComputedStyle(el, pseudo);
		const t = cs.transitionProperty !== "none" && ms(cs.transitionDuration) > 1;
		const a = cs.animationName !== "none" && ms(cs.animationDuration) > 1;
		if (t || a) out.add(`${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${el.classList.length ? "." + [...el.classList].join(".") : ""}${pseudo ?? ""}: ${t ? "transition " + cs.transitionProperty : ""}${a ? " animation " + cs.animationName : ""}`);
	}
	return [...out];
};

for (const which of ["remoteAppHtml", "remoteV2Html"]) test(`reduced motion: ${which} has no transition or animation left`, async () => {
	const build = await import("../../../plugins/remote/web/build.ts");
	// Every CSS rule, also those for elements not in the fixture, gets a probe element via its class names.
	const css = [...build[which].matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n");
	const classes = [...new Set([...css.replace(/\{[^{}]*\}/g, "{}").matchAll(/\.([A-Za-z_][\w-]*)/g)].map(m => m[1]))];
	const hub = await startFakeHub(build[which]);
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, reducedMotion: "reduce" });
		await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
		await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
		await settle(page);
		await page.evaluate(cls => { const d = document.createElement("div"); d.style.display = "none"; for (const c of cls) { const e = document.createElement("div"); e.className = c; d.append(e); } document.body.append(d); }, classes);
		assert.deepEqual(await page.evaluate(moving), []);
	} finally { await browser.close(); await hub.close(); }
});
