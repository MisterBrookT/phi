// @area ui-phone @speed pr
// @passes-on-base over-tests 2026-12-25: a new smoke of a layout that is right on base; LAYOUT_BREAK=1 proves it fails on a broken one
// brook's lead 'tools' 2026-12-25 (over-tests): "the look tests pin exact pixels, colours, SVG paths and font sizes, so every
// design change turns them red. Replace them with ONE layout smoke test, keeping only behaviour."
// Rule: at iPhone 402, iPad 1180 and monitor 1920 the main regions (sidebar, chat area, inspector; the tab bar on the phone)
// are inside the window and do not overlap each other, and the phone's session rows are 44px touch targets (the inspector's
// 44px rows: flow-otty-look).
// Set LAYOUT_BREAK=1 to inject a CSS override that pushes the sidebar over the chat: every layout case must then fail.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iPhone: { width: 402, height: 874, mobile: true }, iPad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };
const BREAK = "aside.list{position:fixed!important;left:0!important;top:0!important;width:600px!important;transform:none!important;z-index:9}";

let hub, browser;
test.before(async () => { hub = await startFakeHub(remoteAppHtml); browser = await launch(); });
test.after(async () => { await browser?.close(); await hub?.close(); });

/** The visible box of a region, or null when hidden or off-screen (the phone's closed sidebar). */
const boxes = page => page.evaluate(() => Object.fromEntries(Object.entries({ sidebar: "aside.list", chat: "#card", inspector: "#inspector", tabs: "#titleTabs" }).map(([k, s]) => {
	const el = document.querySelector(s); if (!el || !el.getClientRects().length || getComputedStyle(el).visibility === "hidden") return [k, null];
	const r = el.getBoundingClientRect(); return [k, r.right <= 0 || r.width < 1 || r.height < 1 ? null : { x: r.left, y: r.top, r: r.right, b: r.bottom }];
})));
const overlap = (a, b) => Math.min(a.r, b.r) - Math.max(a.x, b.x) > 1 && Math.min(a.b, b.b) - Math.max(a.y, b.y) > 1;

for (const [name, v] of Object.entries(LAYOUTS)) test(`${name} ${v.width}: regions inside the window, none overlapping${v.mobile && v.width < 500 ? "; 44px touch targets" : ""}`, async t => {
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, isMobile: v.mobile, reducedMotion: "reduce" });
	t.after(() => ctx.close());
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(css => { localStorage.phiRemoteSession = "work"; if (css) document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = css; document.head.append(s); }); }, process.env.LAYOUT_BREAK ? BREAK : "");
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await page.waitForFunction(() => !!current); // the inspector stays hidden until the session is there (36b-inspector.ts)
	await settle(page);
	if (v.width > 760) { await page.evaluate(() => ws.toggleInspector(true)); await settle(page); }
	const b = await boxes(page);
	assert.ok(b.chat, "the chat area shows");
	if (v.width > 760) { assert.ok(b.sidebar, "the sidebar shows"); assert.ok(b.inspector, "the inspector shows"); }
	else assert.ok(b.tabs, "the phone shows its tab bar");
	for (const [k, r] of Object.entries(b)) if (r) assert.ok(r.x >= -1 && r.y >= -1 && r.r <= v.width + 1 && r.b <= v.height + 1, `${k} is cut off: ${JSON.stringify(r)}`);
	for (const [a, c] of [["sidebar", "chat"], ["sidebar", "inspector"], ["chat", "inspector"], ["tabs", "sidebar"], ["tabs", "inspector"]]) if (b[a] && b[c]) assert.ok(!overlap(b[a], b[c]), `${a} overlaps ${c}: ${JSON.stringify([b[a], b[c]])}`);
	if (v.mobile && v.width < 500) {
		await page.evaluate(() => document.body.classList.add("open")); await page.waitForSelector("#sessions .row"); await settle(page, 300);
		const rows = await page.evaluate(() => [...document.querySelectorAll("#sessions .row")].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect().height));
		assert.ok(rows.length > 0, "the opened sidebar lists sessions");
		assert.deepEqual(rows.filter(h => h < 44), [], "session rows are 44px touch targets");
	}
	assert.deepEqual(errors, []);
});
