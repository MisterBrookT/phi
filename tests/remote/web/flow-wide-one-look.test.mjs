// @area ui-phone @speed pr
// brook's wish, 2026-12-27 (IPAD-ACCOUNTS.md, 4 "iPad looks like the Mac app"): "One wide look for Mac app, iPad and browser: the
// .is-mac-app rules become the rules of the wide page. Only what needs the Mac stays there: the space for the window buttons and
// the see-through window." "Touch: same look, but every target at least 44 px high to the finger."
// phi and tools, 2026-12-27, on the pictures: "no cut-off words in the Info panel, on the Mac app too"; "the path goes; '...' stays, on
// the selected row only"; "Menlo as second font in dark"; "Copy: the tap area grows to 44 px, the button does not".
// Rules, at 1180 and 1366 (iPad, finger) and 1920 (browser, mouse), light and dark:
// - sidebar, Info panel and chat card have the Mac app's width, the rows its height and text size, the card its radius and shadow;
// - only the Mac app keeps room for the window buttons and has a see-through page; elsewhere a still background is painted, without blur;
// - a row is its name; the open one has "..." (not in the Mac app); every action in Info shows all its words;
// - with a finger, every target of the chat, the sidebar and the Info panel takes a tap over 44 px, Copy and the message box too;
// - under 1000 px, where the Info panel lies over the chat, it is opaque, also in the Mac app; at 402 px none of this applies;
// - in a split the half with the focus is the card, as in the Mac app, and the other half ends where the Info panel begins;
// - brook, 2026-12-27, on the two backgrounds: "the background becomes a setting; both stay, B is the default" (via phi). Settings >
//   Appearance > Background changes it at once, for this device; the row is there only where a background is painted;
// - the dark theme names Menlo after Monaco, which iPadOS does not have.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const { themeVars } = await import("../../../plugins/remote/web/core/css/00-theme.ts"), { themeFiles } = await import("../../../plugins/remote/web/themes/index.ts");
useBrowser();
let hub;
test.before(async () => { hub = await startFakeHub(remoteAppHtml); });
test.after(() => hub.close());

async function open(t, { width, height, scheme = "light", mac = false, finger = false }) {
	const page = await newPage(t, { viewport: { width, height }, colorScheme: scheme, reducedMotion: "reduce", hasTouch: finger, isMobile: finger });
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(mac => { localStorage.phiRemoteSession = "work"; if (mac) document.addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("is-mac-app")); }, mac);
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await page.waitForFunction(() => current?.id === "work" && document.querySelector("#sessions .row"));
	await page.evaluate(() => { if (insp.hidden) ws.toggleInspector(true); });
	await settle(page);
	return page;
}
const look = page => page.evaluate(() => {
	const box = s => document.querySelector(s).getBoundingClientRect(), css = s => getComputedStyle(document.querySelector(s)), card = css("#card");
	return { side: box("aside.list").width, info: box("#inspector").width, card: [box("#card").x, box("#card").width], row: box("#sessions .row").height, rowText: css("#sessions .row b").fontSize, path: css("#sessions .row small").display,
		panels: [css("aside.list").backgroundColor, css("#inspector").backgroundColor], picker: css(".insp-pick").display, infoText: css("#inspector .insp-path").fontSize, radius: card.borderRadius, shadow: card.boxShadow, cardColor: card.backgroundColor, title: css("#title").color };
});
const own = page => page.evaluate(() => ({ room: parseFloat(getComputedStyle(document.querySelector(".list-head")).paddingLeft) >= 72, painted: getComputedStyle(document.querySelector(".app")).backgroundImage !== "none",
	blur: [...document.querySelectorAll(".app,aside.list,#inspector")].some(e => getComputedStyle(e).backdropFilter !== "none"), more: [...document.querySelectorAll("#sessions .row-more")].filter(e => e.checkVisibility()).map(e => e.dataset.more) }));
const cut = page => page.evaluate(() => [...document.querySelectorAll("#inspector .insp-act b")].filter(b => b.scrollWidth > b.clientWidth).map(b => b.textContent));

for (const [width, height, finger] of [[1180, 820, true], [1366, 1024, true], [1920, 1080, false]]) for (const scheme of ["light", "dark"]) test(`${width}px ${scheme}: the page looks like the Mac app`, async t => {
	const mac = await open(t, { width, height, scheme, mac: true }), page = await open(t, { width, height, scheme, finger });
	assert.deepEqual(await look(page), await look(mac));
	assert.deepEqual(await own(mac), { room: true, painted: false, blur: false, more: [] });
	assert.deepEqual(await own(page), { room: false, painted: true, blur: false, more: ["work"] });
	assert.deepEqual([await cut(page), await cut(mac)], [[], []], "all words of the actions");
});

for (const [width, height] of [[1180, 820], [1366, 1024]]) test(`${width}px: a finger has 44 px on every target`, async t => {
	const page = await open(t, { width, height, finger: true });
	const small = await page.evaluate(() => {
		const targets = [...document.querySelectorAll("#sessions .row, #sessions .row-more, #sessions .row-group, .head-btn, #attach, .copy-btn, .composer>.box, .insp-act, .insp-pick, .insp-plus")].filter(e => e.checkVisibility());
		return targets.map(e => {
			e.scrollIntoView({ block: "nearest" });
			const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, on = at => { const q = document.elementFromPoint(x, at); return !!q && e.contains(q); };
			let up = 0, down = 0; while (up < 60 && on(y - up - 1)) up++; while (down < 60 && on(y + down + 1)) down++;
			return [e.id || e.className, up + down + 1];
		}).filter(x => x[1] < 43.5);
	});
	assert.deepEqual(small, []);
	const box = await page.locator(".composer>.box").boundingBox();
	await page.touchscreen.tap(box.x + box.width / 2, box.y + 2);
	assert.equal(await page.evaluate(() => document.activeElement.id), "input", "a tap on the edge of the message box is a tap in the field");
	await page.locator("#sessions .row-more:visible").tap(); await page.locator('#sheetBody [data-close="work"]').waitFor();
	assert.ok((await page.locator(".copy-btn").first().boundingBox()).height < 30, "Copy is drawn as before");
});

for (const mac of [false, true]) test(`820px${mac ? ", Mac app" : ""}: the Info panel over the chat is opaque`, async t => {
	const page = await open(t, { width: 820, height: 1180, scheme: "dark", mac, finger: !mac });
	assert.match(await page.evaluate(() => getComputedStyle(document.querySelector("#inspector")).backgroundColor), /^rgb\(/);
});

test("1180px: a split has the Mac app's card, and its other half ends at the Info panel", async t => {
	const split = async mac => {
		const page = await open(t, { width: 1180, height: 820, mac, finger: !mac });
		await page.keyboard.press("Meta+D"); await page.locator("#wsOtherPane").waitFor(); await page.keyboard.press("Meta+BracketLeft"); await settle(page);
		return page.evaluate(() => { const c = getComputedStyle($("card")), o = $("wsOtherPane"); return { card: [c.margin, c.borderRadius, c.boxShadow], back: getComputedStyle(o).backgroundColor, gap: insp.getBoundingClientRect().left - o.getBoundingClientRect().right }; });
	};
	const mac = await split(true), pad = await split(false);
	assert.deepEqual([pad.card, pad.back], [mac.card, mac.back]); assert.equal(pad.gap, 0);
});

test("402px: the phone has no painted background and no picker", async t => {
	const page = await open(t, { width: 402, height: 874, finger: true });
	assert.deepEqual(await page.evaluate(() => [getComputedStyle(document.querySelector(".app")).backgroundImage, getComputedStyle(document.querySelector(".insp-pick")).display]), ["none", "none"]);
});

const painted = page => page.evaluate(() => getComputedStyle(document.querySelector(".app")).backgroundImage);
const choice = page => page.getByRole("combobox", { name: "Background" });
for (const [width, height, finger] of [[1180, 820, true], [1920, 1080, false]]) for (const scheme of ["light", "dark"]) test(`${width}px ${scheme}: Settings changes the background at once, and a reload keeps it`, async t => {
	const page = await open(t, { width, height, scheme, finger }), soft = await painted(page);
	await page.evaluate(() => { window.same = 1; showSettings(); });
	assert.equal(await choice(page).inputValue(), "fields"); assert.deepEqual(await choice(page).locator("option").allTextContents(), ["Soft colours", "Quiet"]);
	await choice(page).selectOption("wash");
	const quiet = await painted(page);
	assert.match(soft, /radial-gradient/); assert.match(quiet, /linear-gradient/); assert.doesNotMatch(quiet, /radial/);
	assert.equal(await page.evaluate(() => window.same), 1, "no reload");
	await page.reload(); await page.waitForFunction(() => current?.id === "work"); await settle(page);
	assert.equal(await painted(page), quiet);
	await page.evaluate(() => showSettings()); assert.equal(await choice(page).inputValue(), "wash");
	await choice(page).selectOption("fields"); assert.equal(await painted(page), soft);
	// A theme that paints no background has no choice, also while Settings is open.
	await page.getByRole("combobox", { name: "Theme" }).selectOption("floating-card");
	assert.equal(await painted(page), "none"); assert.equal(await choice(page).count(), 0);
});
for (const [name, o] of [["the Mac app at 1180", { width: 1180, height: 820, mac: true }], ["402px", { width: 402, height: 874, finger: true }]]) test(`${name}: Settings has no Background`, async t => {
	const page = await open(t, o);
	await page.evaluate(() => showSettings()); await page.getByRole("combobox", { name: "Font size" }).waitFor();
	assert.equal(await choice(page).count(), 0);
});

test("the dark theme's mono font: Monaco, then Menlo", () => {
	assert.equal(themeVars(themeFiles["glass-dark"])["--font-mono-list"], "Monaco,Menlo,monospace");
});
