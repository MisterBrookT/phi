// @area ui-phone @speed pr
// brook 2026-12-27: "the height alignment of sidebar, main page, and inspector, it should be concise... better refer to otty. That icon is
// very small, main space left for content. When I put my mouse on it, it shows, or not." One line at the top, one height (--top-h), and
// what is under it starts at one height; the small icons come with the mouse or the keyboard, in room that is always theirs.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
useBrowser();
let hub;
test.before(async () => { hub = await startFakeHub(remoteAppHtml); });
test.after(() => hub.close());

const MAC = { width: 1747, height: 891, mac: true }, MONITOR = { width: 1920, height: 1080 }, IPAD = { width: 1180, height: 820, finger: true }, IPHONE = { width: 402, height: 874, finger: true };
async function open(t, { width, height, mac = false, finger = false }, tabs) {
	const page = await newPage(t, { viewport: { width, height }, reducedMotion: "reduce", hasTouch: finger, isMobile: finger });
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(mac => { localStorage.phiRemoteSession = "work"; if (mac) document.addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("is-mac-app")); }, mac);
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await page.waitForFunction(() => current?.id === "work" && document.querySelector("#sessions .row"));
	if (width > 760) await page.evaluate(() => ws.toggleInspector(true));
	if (tabs) await openTabs(page);
	await page.mouse.move(width / 2, height / 2); await settle(page); return page;
}
const openTabs = async page => { await page.evaluate(() => { ws.open("helper", "a", "price list"); ws.open("job", "1", "npm test"); ws.focus("chat"); }); await settle(page); };
const ICONS = ["#appearanceButton", "#newSession", ".ws-plus", ".insp-plus"], X = ".ws-tab .ws-x";
/** The middle of each thing in the top line, and the top of what is under it in the three columns. */
const line = page => page.evaluate(all => {
	const box = s => document.querySelector(s).getBoundingClientRect(), seen = s => document.querySelector(s)?.checkVisibility();
	return { mid: [...all, ".insp-pick", "#title", ".ws-tab", ".ws-tab .ws-t"].filter(seen).map(s => [s, box(s).top + box(s).height / 2]), under: ["#sessions", "#card", "#inspWork"].map(s => box(s).top) };
}, ICONS);
const shown = page => page.evaluate(all => all.filter(s => +getComputedStyle(document.querySelector(s)).opacity > 0), [...ICONS, X]);
const places = page => page.evaluate(() => [...document.querySelectorAll(".list-head *,.title-tabs *,.ws-tabs *,.insp-head *,#sessions .row,.ws-plus")].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].join(); }));

for (const [name, at, mid] of [["Mac app", MAC, 16], ["monitor 1920", MONITOR, 16], ["iPad 1180", IPAD, 22]]) test(`${name}: everything in the top line has one middle, and the three columns start at one height`, async t => {
	const page = await open(t, at);
	for (const [state, act] of [["title", () => {}], ["tabs", () => openTabs(page)], ["below the band iPadOS needs", () => page.evaluate(() => document.documentElement.style.setProperty("--edge-band", "40px"))]]) {
		await act(); await settle(page); const down = state.startsWith("below") ? 40 : 0, now = await line(page);
		assert.ok(now.mid.length >= 6, state); assert.deepEqual(now.mid.filter(([, y]) => Math.abs(y - mid - down) > 0.51), [], `${state}: the middle is ${mid + down}`); // the Mac app's lights are at 16 (apps/phi-mac, TRAFFIC_LIGHTS)
		assert.deepEqual(now.under, [2 * mid + 8 + down, 2 * mid + 8 + down, 2 * mid + 8 + down], state);
	}
});

for (const [name, at] of [["Mac app", MAC], ["monitor 1920", MONITOR]]) test(`${name}: the small icons show with the mouse over the sidebar, a tab or the inspector, or the keyboard in their line, and nothing moves`, async t => {
	const page = await open(t, at, true), rest = await places(page), side = ICONS.slice(0, 2);
	assert.deepEqual(await shown(page), []);
	// What says something stays: a running session, one that asks, the view picker.
	assert.deepEqual(await page.evaluate(() => ["#sessions .state.working", "#sessions .state:not(.working) svg", ".insp-pick"].map(s => { const e = document.querySelector(s); return !!e && e.checkVisibility({ opacityProperty: true }); })), [true, true, true]);
	const over = async (s, want) => { await page.mouse.move(at.width / 2, at.height / 2); await page.locator(s).first().hover(); await settle(page); assert.deepEqual(await shown(page), want, s); assert.deepEqual(await places(page), rest, `${s}: nothing moves`); };
	await over("#newSession", side); await over("#sessions .row", side); await over(".insp-pick", [".insp-plus"]); await over("#inspWork h2", [".insp-plus"]); await over(".ws-tab:has(.ws-x)", [".ws-plus", X]);
	await page.mouse.move(at.width / 2, at.height / 2);
	for (const [s, want] of [["#appearanceButton", side], [".insp-pick", [".insp-plus"]], [".ws-tab:has(.ws-x)", [".ws-plus", X]]]) {
		await page.keyboard.press("Shift"); await page.locator(s).first().focus(); await settle(page); assert.deepEqual(await shown(page), want, `${s}: with the keyboard`); assert.deepEqual(await places(page), rest); await page.evaluate(() => document.activeElement.blur());
	}
	// A browser's open row has a menu button (the Mac app has none): it comes the same way.
	if (!at.mac) { const more = () => page.locator("#sessions .on .row-more").evaluate(e => +getComputedStyle(e).opacity); await page.mouse.move(at.width / 2, at.height / 2); await settle(page); assert.equal(await more(), 0); await page.locator("#sessions .on .row").hover(); await settle(page); assert.ok(await more() > 0); assert.deepEqual(await places(page), rest); await page.mouse.move(at.width / 2, at.height / 2); }
	// The x has no room kept for it: the tab is even at both ends, and it lies over the name's end.
	assert.deepEqual(await page.locator(".ws-tab:has(.ws-x)").first().evaluate(b => { const r = b.getBoundingClientRect(), n = b.querySelector(".ws-t").getBoundingClientRect(), x = b.querySelector(".ws-x").getBoundingClientRect(); return [Math.round(n.left - r.left), Math.round(r.right - n.right), x.left < n.right && x.right <= r.right]; }), [10, 10, true]);
	// While its menu is open the + stays.
	await page.locator(".insp-plus").click(); await page.mouse.move(at.width / 2, at.height / 2); await settle(page); assert.deepEqual(await shown(page), [".insp-plus"]);
});

test("iPad 1180: touch has no hover, so everything shows", async t => { assert.deepEqual(await shown(await open(t, IPAD, true)), [...ICONS, X]); });

for (const [name, at] of [["Mac app", MAC], ["iPad 1180", IPAD]]) test(`${name}: tabs stand in the title's place, the first with the session's name; without them the title is back`, async t => {
	const page = await open(t, at, true), names = () => page.locator("#wsTabs .ws-t").allInnerTexts();
	assert.deepEqual(await names(), ["phi split", "price list", "npm test"]); assert.equal(await page.locator("#title").isVisible(), false);
	assert.equal(await page.evaluate(() => $("wsTabs").getBoundingClientRect().bottom <= $("card").getBoundingClientRect().top), true, "no row of their own in the card");
	// A long session name is cut before it pushes the others out; its title and its spoken text have all of it.
	const long = "Rewrite the garden shop's price list and check every product page"; await page.evaluate(n => { sessions.find(s => s.id === "work").name = n; renderTabs(); }, long); const chat = page.locator(".ws-tab").first();
	assert.ok((await chat.boundingBox()).width <= 200); assert.equal(await chat.locator(".ws-t").evaluate(e => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow), "ellipsis"); assert.equal(await chat.getAttribute("title"), long); await page.getByRole("tab", { name: long }).waitFor(); assert.ok(await page.locator(".ws-tab").nth(2).isVisible());
	// The sidebar away: in the Mac app the tabs start right of the window's buttons.
	await page.evaluate(() => document.body.classList.add("side-hidden")); await settle(page); const first = await page.locator(".ws-tab").first().boundingBox(); assert.ok(at.mac ? first.x >= 72 : first.x < 40, String(first.x));
	await page.evaluate(() => { ws.close("helper:a"); ws.close("job:1"); }); await page.locator("#title").waitFor(); assert.equal(await page.locator("#wsTabs").isVisible(), false);
});

test("iPhone 402: the title and the way back stay on top, the tabs are a row in the card", async t => {
	const page = await open(t, IPHONE, true);
	assert.deepEqual(await page.locator("#wsTabs .ws-t").allInnerTexts(), ["Chat", "price list", "npm test"]);
	assert.deepEqual(await page.evaluate(() => [$("title").checkVisibility(), $("openSessions").checkVisibility(), $("card").firstElementChild.id, $("titleTabs").getBoundingClientRect().height]), [true, true, "wsTabs", 44]);
	assert.deepEqual(await shown(page), [...ICONS, X]);
	await page.setViewportSize({ width: 1180, height: 820 }); await page.waitForFunction(() => document.querySelector("#wsTabs .ws-t").textContent === "phi split"); assert.equal(await page.evaluate(() => $("card").contains($("wsTabs"))), false, "turned wide, they go up");
});

test("Mac app: a long session list scrolls under the top line, not under the window's buttons", async t => {
	const page = await open(t, { ...MAC, height: 220 });
	await page.evaluate(() => { document.querySelector(".list-scroll").scrollTop = 80; }); await settle(page);
	assert.ok(await page.evaluate(() => document.querySelector(".list-scroll").scrollTop > 0 && document.querySelector(".list-head").getBoundingClientRect().top === 0 && document.querySelector(".list-scroll").getBoundingClientRect().top >= 32));
});

// Many and long tabs scroll inside the line: not under the inspector's picker, nor under the lights with the sidebar hidden, in one half of a split too.
for (const [name, at] of [["Mac app", MAC], ["Mac app 1000", { ...MAC, width: 1000 }], ["iPad 1180", IPAD]]) test(`${name}: many long tabs stay between the lights and the inspector; an empty part of the line drags the window`, async t => {
	const page = await open(t, at, true), drags = (x, y) => page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e.closest('[data-tauri-drag-region="deep"]') && !e.closest("button,a,input,[role=button]"); }, [x, y]);
	const strip = async () => page.evaluate(() => { const b = $("wsTabs"), r = b.getBoundingClientRect(), pad = parseFloat(getComputedStyle(b).paddingLeft), plus = b.querySelector(".ws-plus").getBoundingClientRect(), on = b.querySelector(".on").getBoundingClientRect(); return { from: r.left, text: r.left + pad, to: r.right, plus: plus.right, on: [on.left, on.right], plusFrom: plus.left, insp: insp.getBoundingClientRect().left, side: document.querySelector("aside.list").getBoundingClientRect().right, scrolls: b.scrollWidth > b.clientWidth, high: getComputedStyle(b).overflowY === "hidden", wide: document.documentElement.scrollWidth <= innerWidth }; });
	const few = await strip(), y = at.finger ? 22 : 16;
	assert.equal(await drags(few.to - 40, y), true, "right of the tabs"); if (at.mac) assert.deepEqual([await drags(170, y), await drags(few.insp + 160, y)], [true, true], "the sidebar's and the inspector's part");
	await page.evaluate(() => { for (let i = 0; i < 25; i++) ws.open("job", "j" + i, "a rather long name of a job, number " + i); }); await settle(page);
	const check = async side => { const s = await strip(); assert.deepEqual([s.scrolls, s.high, s.wide], [true, true, true]); assert.ok(s.from >= s.side - 0.5 && s.to <= s.insp + 0.5 && s.plus <= s.insp, JSON.stringify(s)); assert.ok(s.on[0] >= s.from && s.on[1] <= s.plusFrom + 0.5, `the shown tab is in sight: ${JSON.stringify(s)}`); if (side) assert.ok(s.from >= 72, `right of the lights: ${s.from}`); };
	await check(false); assert.notEqual(await page.evaluate(() => getComputedStyle(wsPlus).backgroundColor), "rgba(0, 0, 0, 0)", "no tab shows through the +");
	await page.evaluate(() => document.body.classList.add("side-hidden")); await settle(page); await check(!!at.mac);
	await page.evaluate(() => { $("wsTabs").scrollLeft = 300; }); if (at.mac) assert.equal(await page.evaluate(() => !!document.elementFromPoint(40, 16).closest(".ws-tab")), false, "no tab under the lights, scrolled too");
	await page.evaluate(() => { document.body.classList.remove("side-hidden"); ws.toggleInspector(false); }); await settle(page); assert.ok((await strip()).to <= at.width);
});

// brook 2026-12-27: "When I put my mouse on it, it rendered a block": the page's one hover block, on everything in the line and on the rows.
test("monitor 1920: the block under the mouse is the same everywhere", async t => {
	const page = await open(t, MONITOR, true), fill = await page.evaluate(() => { const e = document.body.appendChild(document.createElement("i")); e.style.background = "var(--hover-fill)"; const c = getComputedStyle(e).backgroundColor; e.remove(); return c; });
	for (const [over, block = over] of [["#newSession"], [".ws-tab:not(.on)"], [".ws-tabs .ws-plus"], [".insp-pick"], [".insp-plus"], ["#inspWork .insp-row"], ["#sessions .row-wrap:not(.on) .row", "#sessions .row-wrap:not(.on)"]]) {
		await page.locator(over).first().hover(); await settle(page); const now = await page.locator(block).first().evaluate(e => getComputedStyle(e).backgroundColor + getComputedStyle(e).backgroundImage); assert.ok(now.includes(fill), `${over}: ${now}`);
	}
});
