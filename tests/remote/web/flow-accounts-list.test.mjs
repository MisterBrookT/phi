// @area ui-phone @speed pr
// 2026-12-25 (M6): Settings > Accounts reads phi's own route. Rules: a slow answer still fills the list; Sign in shows only on a
// row that carries signIn, so not on one whose login could not be read; Remove asks first and the row goes; an answer asked for
// before a remove never brings the row back. One case per layout: iPhone 402, iPad 1180, monitor 1920.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { fakeAccounts } from "../../helpers/fake-accounts.mjs";
import { accountsHub } from "../../../plugins/remote/hub/accounts.ts";

const dir = mkdtempSync(join(tmpdir(), "acct-page-")), fake = fakeAccounts(dir); process.env.PHI_PACKAGES = dir; useBrowser();
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts"), token = "a".repeat(32);
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], plugins: [accountsHub({ answerMs: 100, freshMs: 0 })], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await hub.close(); rmSync(dir, { recursive: true, force: true }); });

for (const [layout, width, height, pg] of [["iPhone", 402, 874, "v1"], ["iPad", 1180, 820, "v2"], ["monitor", 1920, 1080, "v2"]]) test(`${layout} ${width}: the accounts list, a slow answer, and Remove`, async t => {
	fake.reset(); fake.mode({ listMs: 400 });
	const page = await newPage(t, { viewport: { width, height }, colorScheme: "dark", hasTouch: width < 1900 }), errors = [], asked = [];
	page.on("pageerror", e => errors.push(e.message)); page.on("dialog", d => { asked.push(d.message()); void d.accept(); });
	await page.goto(`${base}/${pg}/#token=${token}`);
	if (pg === "v2") { await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 }); await page.click("#btn-settings"); await page.click('[data-set-nav="accounts"]'); }
	else { await page.waitForFunction(() => typeof showSettings === "function" && !!token, null, { timeout: 20000 }); await page.evaluate(() => showSettings()); }
	const row = name => page.locator("#accountsRows .acct-row", { hasText: name });
	await row("claude one").waitFor({ timeout: 15000 });
	assert.equal(await row("claude two").locator("[data-signin-account]").count(), 0, "a login that could not be read offers no Sign in");
	assert.equal(await row("codex one").locator("[data-signin-account]").count(), 1);
	const gone = page.waitForResponse(r => r.url().endsWith("/api/accounts/remove"));
	await page.evaluate(() => { const real = pageApi; let held; window.__late = new Promise(done => { held = done; }); pageApi = (key, ...a) => { if (key !== "getAccounts") return real(key, ...a); pageApi = real; const old = { accounts: accountsData.accounts }; return window.__late.then(() => old); }; window.__old = loadAccounts(true); window.__release = held; });
	await row("claude one").locator("[data-remove-account]").click(); await gone;
	await row("claude one").waitFor({ state: "detached", timeout: 15000 });
	await page.evaluate(async () => { window.__release(); await window.__old; });
	assert.equal(await row("claude one").count(), 0, "an older answer does not bring it back"); assert.equal(await row("codex one").count(), 1);
	assert.equal(asked.length, 1); assert.match(asked[0], /does NOT log out/i);
	assert.deepEqual(fake.ids(), ["slow-key", "cx"]); assert.deepEqual(errors, []);
});
