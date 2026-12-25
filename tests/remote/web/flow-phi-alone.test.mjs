// @area ui-phone @speed pr
// 2026-12-25 (phi and pi-x separate): phi without an add-on shows no broken or empty screen. Rules: Settings has no Accounts and
// no Behavior section; Open Quickly has no Text tab while the Mac has no conversation index, and gets it back once there is
// one. One case per layout: iPhone 402, iPad 1180, monitor 1920, on both pages.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { accountsHub } from "../../../plugins/remote/hub/accounts.ts";
import { openQuicklyHub } from "../../../plugins/remote/hub/open-quickly.ts";

process.env.PHI_PACKAGES = ""; useBrowser();
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const dir = mkdtempSync(join(tmpdir(), "phi-alone-")), historyDb = join(dir, "history.db"), token = "a".repeat(32);
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, plugins: [accountsHub(), openQuicklyHub({ home: dir, historyDb })], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await hub.close(); rmSync(dir, { recursive: true, force: true }); });

for (const [layout, width, height] of [["iPhone", 402, 874], ["iPad", 1180, 820], ["monitor", 1920, 1080]]) for (const pg of ["v1", "v2"]) test(`${layout} ${width} ${pg}: no Accounts, no Behavior, and Text only with an index`, async t => {
	rmSync(historyDb, { force: true });
	const page = await newPage(t, { viewport: { width, height }, hasTouch: width < 1900 }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${base}/${pg}/#token=${token}`);
	await page.waitForFunction(v2 => v2 ? document.body.dataset.ready === "1" : typeof showSettings === "function" && !!token, pg === "v2", { timeout: 20000 });

	const box = pg === "v2" ? "ninja-keys .palette-scopes" : "#switcher .switch-tabs", first = pg === "v2" ? "Tabs" : "Sessions";
	const open = () => page.evaluate(v2 => { if (v2) keyRun.openQuickly(); else showSwitcher(true); }, pg === "v2");
	const close = () => page.evaluate(v2 => { if (v2) paletteClose(); else showSwitcher(false); }, pg === "v2");
	const tabsAre = want => page.waitForFunction(([sel, list]) => [...document.querySelectorAll(`${sel} [data-scope]`)].map(b => b.textContent).join() === list, [box, want.join()], { timeout: 10000 });
	await open(); await tabsAre([first, "Files", "Folders", "Conversations"]); await close();
	writeFileSync(historyDb, "");
	await open(); await tabsAre([first, "Files", "Folders", "Conversations", "Text"]); await close();

	const asked = ["accounts", "behavior"].map(id => page.waitForResponse(r => r.url().endsWith(`/api/${id}`)));
	await page.evaluate(() => showSettings());
	for (const r of await Promise.all(asked)) assert.equal(r.status(), 404);
	for (const id of ["accounts", "behavior"]) {
		await page.waitForFunction(i => document.querySelector(`[data-set-nav="${i}"]`)?.hidden && document.querySelector(`#set-${i}`)?.hidden, id, { timeout: 10000 });
		assert.equal(await page.locator(`#set-${id}`).isVisible(), false);
	}
	assert.deepEqual(errors, []);
});
