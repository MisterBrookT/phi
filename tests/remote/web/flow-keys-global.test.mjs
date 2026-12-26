// @area ui-phone @speed pr
// @passes-on-base 12-26: today's page is used only once its chat is shown; same behaviour checked
// brook 2026-12-13: "one keymap for phi, used by both pages through the same code. The new page must not hand-roll its own
// keys: it registers its actions into the shared keymap, so any key that works on the old page works 100% on the new page,
// and a test proves it (iterate every global keymap entry, fire it on both pages, assert its action runs)."
// Rule (2026-12-26: today's page is the only one): at iPhone 402, iPad 1180 and monitor 1920
// - every global entry of the keymap has an action (keyRun[id]);
// - pressing the key the page shows for it (Settings and the palette: keyShown) runs that action; in a desktop browser
//   that is the ⌃⇧ fallback for the keys the browser keeps; the palette lists the actions.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { settle, startFakeHub } from "../../helpers/ui-net.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-keys-"));
process.env.STATE_EVENTS = join(dir, "events");
const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const { termAsset } = await import("../../../plugins/remote/web/assets/term-assets.ts");

const token = "t".repeat(32), browser = useBrowser();
let hub;
test.before(async () => {
	hub = await startFakeHub(remoteAppHtml);
});
test.after(() => hub.close());

const LAYOUTS = { iphone: { width: 402, height: 874 }, ipad: { width: 1180, height: 820 }, monitor: { width: 1920, height: 1080 } };

async function openPage(t, viewport) {
	const page = await newPage(t, { viewport }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.route("**/term/ninja-keys.js", r => { const a = termAsset("/term/ninja-keys.js"); return r.fulfill({ status: 200, contentType: a.type, body: a.body }); });
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${token}`);
	// tools 2026-12-26: a bare ".msg" also matches the hidden "thinking" row, so this passed on a page without any data.
	await settle(page);
	await page.locator("#messages").getByText("Looks good, go on").waitFor();
	await page.locator("#input").blur();
	return { page, errors };
}
// Every global entry with the key this place shows, as Playwright key names.
const entries = page => page.evaluate(() => keyEntries().filter(x => x.scope === "global").map(x => ({ id: x.id, key: keyShown(x), has: !!keyRun[x.id] })));
const PW = { Meta: "Meta", Ctrl: "Control", Alt: "Alt", Shift: "Shift" };
const pwKey = k => { const p = k.split("+"), code = p.pop(); return [...p.map(m => PW[m]), code].join("+"); };

// Spies on every action, presses each key, returns the ids whose action did not run. The spy returns true (handled), so
// nothing else happens and the next key starts from the same page.
async function fireAll(page) {
	const missed = [];
	await page.evaluate(() => { window.__ran = []; for (const id of Object.keys(keyRun)) { keyRun[id] = () => { window.__ran.push(id); }; } });
	for (const { id, key } of await entries(page)) {
		await page.evaluate(() => { window.__ran = []; });
		await page.keyboard.press(pwKey(key));
		const ran = await page.evaluate(() => window.__ran.slice());
		if (!ran.includes(id)) missed.push(`${id} (${key}) ran [${ran}]`);
	}
	return missed;
}

for (const [vp, viewport] of Object.entries(LAYOUTS)) {
	test(`${vp} ${viewport.width}: every global key runs its action`, async t => {
		const { page, errors } = await openPage(t, viewport), list = await entries(page);
		assert.deepEqual(list.filter(x => !x.has).map(x => x.id), [], "an action for every entry");
		assert.ok(list.length >= 30, `${list.length} global entries`);
		// A desktop browser keeps ⌘T ⌘W ⌘1-9 ...: what the page shows there is the ⌃⇧ fallback.
		assert.equal(list.find(x => x.id === "closeTab").key, "Ctrl+Shift+KeyW");
		assert.deepEqual(await fireAll(page), [], "each key ran its action");
		const pal = await page.evaluate(() => keyPaletteItems().map(x => x.id));
		for (const id of ["nextModel", "voice", "attach", "expandAll", "cover", "awake"]) assert.ok(pal.includes(id), `the palette lists ${id}`);
		assert.deepEqual(errors, []);
	});
}
