// @area ui-phone @speed pr
// brook 2026-12-17: "Cmd+Shift+[ and Cmd+Shift+] don't switch sessions on the iPad" and "the sidebar shows big 1-9 number
// boxes all the time; match Otty: hidden, shown small only while ⌘ is held".
// Rule: in WebKit with an iPad user agent, ⌘⇧[ / ⌘⇧] as an iPad hardware keyboard sends them (key '{'/'}', e.code empty or
// BracketLeft/Right, metaKey+shiftKey) move to the previous/next session. At iPhone 402, iPad 1180 and monitor 1920 the
// sidebar shows no tab numbers at rest, shows them while ⌘ is down, hides them after keyup and after window blur.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { userInfo } from "node:os";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { startFakeHub } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const browser = useBrowser("webkit");
// Otty (measured 12-17 from a 2x capture of the running app, ⌘ held): "⌘1".."⌘9" plain text, ~10px, no box, the row's text
// colour, right-aligned ~11px in from the row edge; at rest nothing (status dots only).
let hub;
test.before(async () => { hub = await startFakeHub(remoteAppHtml); });
test.after(() => hub.close());
const IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const LAYOUTS = { iphone: { width: 402, height: 874 }, ipad: { width: 1180, height: 820 }, monitor: { width: 1920, height: 1080 } };

async function open(t, viewport, ua) {
	const page = await newPage(t, { viewport, serviceWorkers: "block", ...(ua ? { userAgent: ua, hasTouch: true } : {}) }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await page.waitForFunction(() => document.querySelectorAll("#sessions .row[data-id]").length > 2, null, { timeout: 20000 });
	await page.evaluate(() => document.activeElement?.blur?.());
	return { page, errors };
}
const order = page => page.evaluate(() => orderedSessions(sessions).map(s => s.id));
const send = (page, init) => page.evaluate(init => document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })), init);

for (const code of ["", "Bracket"]) test(`iPad hardware keyboard: ⌘⇧[ and ⌘⇧] step sessions (e.code ${code ? "set" : "empty"})`, async t => {
	const { page, errors } = await open(t, LAYOUTS.ipad, IPAD_UA);
	assert.equal(await page.evaluate(() => keyPlace()), "ipad");
	const ids = await order(page);
	// iPad Safari keeps ⌘⇧[ ⌘⇧] for its own tabs, so the shortcut list shows the ⌃⇧ keys that reach the page.
	assert.deepEqual(await page.evaluate(() => [keyLabel("prevTab"), keyLabel("nextTab")]), ["⌃⇧[", "⌃⇧]"]);
	await page.evaluate(id => open(id), ids[1]); await page.waitForFunction(id => active === id, ids[1]);
	await send(page, { key: "}", code: code && "BracketRight", ctrlKey: true, shiftKey: true }); await page.waitForFunction(id => active === id, ids[2], { timeout: 5000 });
	await page.evaluate(id => open(id), ids[1]); await page.waitForFunction(id => active === id, ids[1]);
	await page.evaluate(id => open(id), ids[1]); await page.waitForFunction(id => active === id, ids[1]);
	await send(page, { key: "}", code: code && "BracketRight", metaKey: true, shiftKey: true });
	await page.waitForFunction(id => active === id, ids[2], { timeout: 5000 });
	await send(page, { key: "{", code: code && "BracketLeft", metaKey: true, shiftKey: true });
	await page.waitForFunction(id => active === id, ids[1], { timeout: 5000 });
	assert.deepEqual(errors, []);
});

for (const [name, viewport] of Object.entries(LAYOUTS)) test(`tab numbers only while ⌘ is held (${name})`, async t => {
	const { page } = await open(t, viewport, name === "monitor" ? null : IPAD_UA);
	await page.evaluate(() => document.body.classList.add("open"));
	const shown = () => page.evaluate(() => [...document.querySelectorAll("#sessions [data-num]")].filter(b => /^\d$/.test(b.dataset.num) && !["none", "normal", ""].includes(getComputedStyle(b, "::after").content)).length);
	if (name !== "iphone") await page.screenshot({ path: `${userInfo().homedir}/.phi/shots/ipad-tabs/${process.env.SHOT_TAG || "after"}-${viewport.width}-rest.png` });
	assert.equal(await shown(), 0, "no numbers at rest");
	await send(page, { key: "Meta", code: "MetaLeft", metaKey: true });
	if (name !== "iphone") await page.screenshot({ path: `${userInfo().homedir}/.phi/shots/ipad-tabs/${process.env.SHOT_TAG || "after"}-${viewport.width}-held.png` });
	assert.ok(await shown() > 0, "numbers while ⌘ is down");
	const small = await page.evaluate(() => { const s = getComputedStyle(document.querySelector("#sessions [data-num]"), "::after"); return { size: parseFloat(s.fontSize), border: s.borderTopWidth, bg: s.backgroundColor }; });
	assert.ok(small.size <= 10.5, `small (${small.size}px)`); assert.equal(small.border, "0px", "no box"); assert.match(small.bg, /rgba\(0, 0, 0, 0\)|transparent/, "no box fill");
	await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keyup", { key: "Meta", code: "MetaLeft", bubbles: true })));
	assert.equal(await shown(), 0, "hidden after keyup");
	await send(page, { key: "Meta", code: "MetaLeft", metaKey: true });
	await page.evaluate(() => dispatchEvent(new Event("blur")));
	assert.equal(await shown(), 0, "hidden after blur");
});
