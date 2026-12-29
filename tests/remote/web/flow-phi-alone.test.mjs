// @area ui-phone @speed pr
// @passes-on-base phi has an accounts row of its own now (OpenCode Go, Mac only); the test asks for a computer without it, the rules are unchanged
// 2026-12-25 (phi and pi-x separate): phi without an add-on shows no broken or empty screen. Rules: Settings has no Accounts and
// no Behavior section (removed 2026-12-26, nothing asks for it either); Open Quickly has no Text tab while the Mac has no conversation index, and gets it back once there is
// one. One case per layout: iPhone 402, iPad 1180, monitor 1920.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, plugins: [accountsHub({ go: false }) /* as on another computer than a Mac */, openQuicklyHub({ home: dir, historyDb })], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await hub.close(); rmSync(dir, { recursive: true, force: true }); });

for (const [layout, width, height] of [["iPhone", 402, 874], ["iPad", 1180, 820], ["monitor", 1920, 1080]]) test(`${layout} ${width}: no Accounts, no Behavior, and Text only with an index`, async t => {
	rmSync(historyDb, { force: true });
	const page = await newPage(t, { viewport: { width, height }, hasTouch: width < 1900 }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${base}/#token=${token}`);
	await page.waitForFunction(() => typeof showSettings === "function" && !!token, null, { timeout: 20000 });

	const box = "#switcher .switch-tabs";
	const open = () => page.evaluate(() => { showSwitcher(true); });
	const close = () => page.evaluate(() => { showSwitcher(false); });
	const tabsAre = want => page.waitForFunction(([sel, list]) => [...document.querySelectorAll(`${sel} [data-scope]`)].map(b => b.textContent).join() === list, [box, want.join()], { timeout: 10000 });
	await open(); await tabsAre(["Sessions", "Files", "Folders", "Conversations"]); await close();
	writeFileSync(historyDb, "");
	await open(); await tabsAre(["Sessions", "Files", "Folders", "Conversations", "Text"]); await close();

	const behavior = []; page.on("request", r => { if (r.url().includes("/api/behavior")) behavior.push(r.url()); });
	const asked = page.waitForResponse(r => r.url().endsWith("/api/accounts"));
	await page.evaluate(() => showSettings());
	assert.equal((await asked).status(), 404);
	await page.waitForFunction(() => document.querySelector('[data-set-nav="accounts"]')?.hidden && document.querySelector("#set-accounts")?.hidden, undefined, { timeout: 10000 });
	assert.equal(await page.locator("#set-accounts").isVisible(), false);
	assert.equal(await page.locator('[data-set-nav="behavior"], #set-behavior').count(), 0);
	assert.deepEqual(behavior, []);
	assert.deepEqual(errors, []);
});

// 12-28: the style of the session rows and the Files panel was in the personal package. phi alone cut a long folder name hard and showed Files as bare text.
for (const [layout, width, height] of [["iPhone", 402, 874], ["iPad", 1180, 820], ["monitor", 1920, 1080]]) test(`${layout} ${width}: session rows and Files have their style`, async t => {
	const cwd = join(dir, "a-folder-name-far-too-long-for-the-list-".repeat(3)); mkdirSync(cwd, { recursive: true }); writeFileSync(join(cwd, "a.md"), "x");
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ name: "one", named: true, pid: process.pid, cwd, busy: false, messages: [{ id: "1", role: "user", text: "hi" }] }) });
	const page = await newPage(t, { viewport: { width, height }, hasTouch: width < 1900 });
	await page.goto(`${base}/#token=${token}`); await page.locator("#sessions .row").waitFor({ state: "attached" });
	if (width < 761) {
		await page.evaluate(() => setDrawer(true)); await page.locator("#sessions .row small").waitFor();
		assert.deepEqual(await page.locator("#sessions .row small").evaluate(e => [getComputedStyle(e).textOverflow, e.scrollWidth > e.clientWidth]), ["ellipsis", true], "a long folder ends in …");
		await page.evaluate(() => setDrawer(false));
	}
	await page.evaluate(() => setFiles(true)); const row = page.locator("#fileList .file-row").first(); await row.waitFor();
	assert.deepEqual(await row.evaluate(e => [getComputedStyle(e).display, e.offsetHeight >= 48]), ["flex", true], "a file row is tall enough to tap");
	assert.equal(await page.locator("#fileCrumbs").evaluate(e => getComputedStyle(e).display), "flex");
});
