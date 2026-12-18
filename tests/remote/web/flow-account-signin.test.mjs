// @area ui-phone @speed pr
// brook 2026-12-18 (via desk, phi-personal's ask): "one sign-in path for every account". An /api/accounts row may carry
// signIn (a shell command, set by phi-personal when the row is signed out, failed or expired). Settings > Accounts shows
// Sign in on that row; a click opens a terminal tab running the command (POST /api/term/tabs {cmd}) and reloads the
// accounts every 3 s while that tab is open, so the row turns green by itself. A google (agy) row has the Google logo.
// New page (v2, where terminal tabs live): the tab comes to the front. Widths: 1920 and 1180 (the iPad).
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-signin-"));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "s".repeat(32), browser = useBrowser();
let hub, base, signedIn = false, reads = 0;
const accounts = () => ({ status: 200, body: { accounts: [
	{ id: "agy", label: "agy", provider: "google", state: signedIn ? "ok" : "signedOut", left: signedIn ? 90 : null, ...(signedIn ? {} : { signIn: "echo signing-in-agy; sleep 30" }) },
	{ id: "cc", label: "claude", provider: "claude", state: "ok", left: 80 },
] } });
const plugin = () => ({ route(method, path) { if (method === "GET" && path === "/api/accounts") { reads++; return accounts(); } } });
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], plugins: [plugin], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`;
});
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

for (const width of [1920, 1180]) test(`Sign in opens the command in a front terminal tab and the row turns green (v2, ${width})`, async t => {
	signedIn = false;
	const page = await newPage(t, { viewport: { width, height: 1000 }, colorScheme: "dark" }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${base}/v2/#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
	const accountsTab = async () => { await page.click("#btn-settings"); await page.click('[data-set-nav="accounts"]'); };
	await accountsTab();
	const row = page.locator(".acct-row", { hasText: "agy" });
	await row.waitFor();
	assert.equal(await row.locator('svg[aria-label="Google"]').count(), 1, "a google row has the Google logo");
	const ring = await row.locator(".acct-ring").boundingBox();
	assert.ok(ring.width <= 24 && ring.height <= 24, `the usage ring is small on this page too (${ring.width}x${ring.height})`);
	assert.equal(await row.locator("[data-signin-account]").isVisible(), true, "Sign in is visible");
	assert.equal(await page.locator(".acct-row", { hasText: "claude" }).locator("[data-signin-account]").count(), 0, "a signed-in row has no Sign in");
	const tabsBefore = await page.evaluate(() => window.__tabs.size);
	await row.locator("[data-signin-account]").click();
	await page.waitForFunction(n => window.__tabs.size === n + 1, tabsBefore, { timeout: 10000 });
	const front = await page.evaluate(() => { const t = [...window.__tabs.values()].pop(); return { on: t.el.classList.contains("on"), settings: document.getElementById("settings").hidden }; });
	assert.deepEqual(front, { on: true, settings: true }, "the sign-in tab is in front, settings closed");
	const r0 = reads; signedIn = true;
	await page.waitForFunction(() => (accountsData?.accounts || []).find(a => a.id === "agy")?.state === "ok", null, { timeout: 8000 });
	assert.ok(reads > r0, "accounts reloaded while the tab is open");
	if (width === 1920) { await accountsTab(); await row.locator("text=Usage").waitFor(); await page.screenshot({ path: join(process.env.PHI_SHOTS_DIR ?? dir, "account-signin.png") }); }
	assert.equal(await page.locator("[data-signin-account]").count(), 0, "no Sign in once signed in");
	assert.deepEqual(errors, []);
});
