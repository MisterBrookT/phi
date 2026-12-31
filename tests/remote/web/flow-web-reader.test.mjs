// @area ui-phone @speed pr
// brook 2026-12-04: "The in-app web viewer shows a blank page for sites that block frames." "When a site blocks frames, the
// Mac fetches the page server-side and Phi shows a clean reader view: title, readable text, images, and a link to the PDF."
// "Links to a PDF (by URL or content-type) open in the PDF viewer directly." "Safari only as the last fallback." "It must
// look like a good native reader on iPad: typography, width, dark mode, images sized well." One case per layout.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";
/** Close the file in front: Close on the iPhone, the x of its tab in wider windows. */
const shut = async page => { await page.locator("#closeFile:visible, #wsTabs .ws-tab.on .ws-x:visible").last().click(); await page.locator("#fileView").waitFor({ state: "hidden" }); };

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iphone: { width: 402, height: 874, mobile: true }, ipad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const JPG = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AH//Z";
const para = "Central banks moved rates in step, and this paper measures how far each one followed the others over twenty years of data. ";
const views = {
	"https://blog.test/post": { view: "reader", url: "https://blog.test/post", title: "Rates in step", byline: "Ada Lovelace", site: "Econ Blog", pdfUrl: "https://blog.test/post.pdf",
		html: `<h2>Method</h2><p>${para.repeat(4)}</p><img src="data:image/png;base64,${PNG}" alt="Figure 1"><p>${para.repeat(5)}</p>` },
	"https://blog.test/post.pdf": { view: "pages", pages: 2, label: "Page" },
	"https://arxiv.org/abs/2401.01234": { view: "pages", pages: 2, label: "Page" },
	"https://app.test/": { view: "safari", url: "https://app.test/", reason: "no readable article on the page" },
};

for (const vp of Object.keys(LAYOUTS)) test(`web links (${vp} ${LAYOUTS[vp].width}): reader view, PDF -> pages, unreadable -> Safari, normal -> tab`, async t => {
	const hub = await startFakeHub(remoteAppHtml);
	const frame = { "https://blog.test/post": { ok: false, reason: "the site sends X-Frame-Options: SAMEORIGIN" }, "https://x.test/download": { ok: true, pdf: true }, "https://app.test/": { ok: false }, "https://ok.test/": { ok: true } };
	hub.extra = { "/api/frame-check": q => frame[q.get("url")] ?? { ok: true },
		"/api/sessions/work/preview": q => { const u = q.get("url"), w = q.get("what"); if (w === "quick") return { title: "" }; if (q.get("page")) return { view: "page", page: Number(q.get("page")), pages: 2, image: JPG, mime: "image/jpeg" }; return { kind: "link", url: u, ...(views[u] ?? views["https://blog.test/post.pdf"]) }; } };
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const v = LAYOUTS[vp];
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
	const page = await ctx.newPage(), errors = [], popups = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	// Init scripts run in every frame; a sandboxed preview frame (opaque origin) throws on localStorage, so top frame only (12-04).
	await page.addInitScript(() => { if (window !== top) return; localStorage.phiRemoteSession = "work"; window.open = (u) => { (window.__opened ||= []).push(String(u)); return null; }; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	const tap = async url => { await page.evaluate(u => { const a = document.createElement("a"); a.href = u; a.textContent = "link"; document.getElementById("messages").append(a); a.click(); a.remove(); }, url); await settle(page, 150); };

	// brook 12-08: a tapped link to a site that refuses frames now opens a new browser tab (flow-link-tabs); the reader view
	// stays for openLink (the viewer's own links and fallbacks).
	const view = async u => { await page.evaluate(x => openLink(x), u); await settle(page, 150); };
	await view("https://blog.test/post");
	await page.locator("#fileBody article.reader").waitFor();
	assert.equal(await page.locator("#wsPane iframe").count(), 0, "no blank web tab");
	assert.equal(await page.textContent("#fileBody .reader h1"), "Rates in step");
	assert.match(await page.textContent("#fileBody .reader-site"), /Econ Blog/);
	assert.match(await page.textContent("#fileBody .reader-by"), /Ada Lovelace/);
	assert.match(await page.textContent("#fileBody .reader-body"), /Central banks moved rates/);
	const m = await page.evaluate(() => { const b = document.querySelector("#fileBody .reader-body"), p = b.querySelector("p"), img = b.querySelector("img"), cs = getComputedStyle(p);
		return { w: b.getBoundingClientRect().width, fs: parseFloat(cs.fontSize), lh: parseFloat(cs.lineHeight) / parseFloat(cs.fontSize), img: img.getBoundingClientRect().width <= b.getBoundingClientRect().width + 0.5, over: document.documentElement.scrollWidth > innerWidth }; });
	assert.ok(m.w / m.fs <= 36, `a readable measure (about 70 characters), not full width: ${m.w}px at ${m.fs}px`);
	assert.ok(m.fs >= 16, `body text at least 16px: ${m.fs}`); assert.ok(m.lh >= 1.45, `airy line height: ${m.lh}`);
	assert.ok(m.img, "images fit the column"); assert.equal(m.over, false, "nothing wider than the screen");
	if (process.env.PHI_SHOTS) await page.screenshot({ path: `.shots/web-reader-${vp}.png` });
	// Dark mode keeps it readable (text from the theme, not black on dark).
	await page.emulateMedia({ colorScheme: "dark" }); await settle(page, 100);
	const dark = await page.evaluate(() => getComputedStyle(document.querySelector("#fileBody .reader-body p")).color);
	assert.notEqual(dark, "rgb(0, 0, 0)");
	if (process.env.PHI_SHOTS) await page.screenshot({ path: `.shots/web-reader-${vp}-dark.png` });
	await page.emulateMedia({ colorScheme: "light" });
	// Its PDF link opens the PDF viewer.
	await page.click("#fileBody .reader-foot button");
	await page.locator("#fileBody .document-page :is(img, canvas)").first().waitFor();
	await shut(page);

	// A PDF by URL (arXiv abs) and by content-type: straight to PDF pages.
	for (const u of ["https://arxiv.org/abs/2401.01234", "https://x.test/download"]) {
		await tap(u);
		await page.locator("#fileBody .document-page :is(img, canvas)").first().waitFor();
		assert.equal(await page.locator("#wsPane iframe").count(), 0, u);
		await shut(page);
	}

	// Nothing readable: Safari, as the last fallback.
	await view("https://app.test/");
	await page.waitForFunction(() => (window.__opened || []).includes("https://app.test/"));
	assert.match(await page.textContent("#fileBody"), /Open in Safari/);
	await shut(page);

	// A normal page still opens in the in-app pane.
	await tap("https://ok.test/");
	await page.locator("#wsPane iframe.ws-web").waitFor();
	assert.equal(await page.getAttribute("#wsPane iframe.ws-web", "src"), "https://ok.test/", "normal page -> a web tab");
	assert.deepEqual(errors, []);
});
