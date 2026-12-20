// @area ui-phone @speed pr
// brook 2026-12-18 (via desk, phi-personal's ask): "one sign-in path for every account". An /api/accounts row may carry
// signIn (a shell command, set by phi-personal when the row is signed out, failed or expired). Settings > Accounts shows
// Sign in on that row; a click opens a terminal tab running the command (POST /api/term/tabs {cmd}) and reloads the
// accounts every 3 s while that tab is open, so the row turns green by itself. A google (agy) row has the Google logo.
// New page (v2, where terminal tabs live): the tab comes to the front. Widths: 1920 and 1180 (the iPad).
// brook 2026-12-19: "sign in from the iPhone". Sign in is now in the row on every page: POST /api/accounts/signin {id}, then
// GET /api/accounts/signin/<id> every 2 s while the row is open; the url shows as a link, the code with Copy, a one-line
// paste box POSTs /api/accounts/signin/<id>/input {text}; check.ok turns the row green and stops the polling. A row that
// needs a login shows its problem; the output tail shows only before a url. The Mac app keeps the terminal tab path
// (Terminal on the row). One case per layout: iPhone 402, iPad 1180, monitor 1920. Shots in ~/.phi/shots/signin-phone/.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser, ensureTab } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-signin-"));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "s".repeat(32), browser = useBrowser();
let hub, base, signedIn = false, reads = 0;
// The fake sign-in: started ids, the inputs sent, and what GET .../signin/<id> answers.
const flow = { started: [], inputs: [], polls: 0, state: {} };
const accounts = () => ({ status: 200, body: { accounts: [
	{ id: "agy", label: "agy", provider: "google", state: signedIn ? "ok" : "signedOut", left: signedIn ? 90 : null, ...(signedIn ? {} : { signIn: "echo signing-in-agy; sleep 30", problem: "login expired 2026-12-18 17:25 (login expired)" }) },
	{ id: "cc", label: "claude", provider: "claude", state: "ok", left: 80 },
] } });
const plugin = () => ({ async route(method, path, read) {
	if (method === "GET" && path === "/api/accounts") { reads++; return accounts(); }
	if (method === "POST" && path === "/api/accounts/signin") { const { id } = await read(); flow.started.push(id); return { status: 200, body: { session: `signin-${id}`, created: true } }; }
	const m = path.match(/^\/api\/accounts\/signin\/([\w-]+)(\/input)?$/);
	if (m && method === "GET" && !m[2]) { flow.polls++; return { status: 200, body: flow.state }; }
	if (m && method === "POST" && m[2]) { const { text } = await read(); flow.inputs.push([m[1], text]); return { status: 200, body: { sent: true } }; }
} });
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], plugins: [plugin], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`;
});
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

for (const [layout, width, height, pg] of [["iPhone", 402, 874, "v1"], ["iPad", 1180, 820, "v2"], ["monitor", 1920, 1080, "v2"]]) test(`${layout} ${width}: Sign in runs in the row: url, code with Copy, paste sends input, check.ok turns it green`, async t => {
	signedIn = false; Object.assign(flow, { started: [], inputs: [], polls: 0, state: { running: true, done: false, tail: ["Starting login", "Waiting for the browser"] } });
	const page = await newPage(t, { viewport: { width, height }, colorScheme: "dark", hasTouch: width < 1900 }), errors = [];
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { window.__opened = []; window.open = (...a) => { window.__opened.push(a[0]); return null; }; });
	await page.goto(`${base}/${pg}/#token=${token}`);
	if (pg === "v2") { await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 }); await page.click("#btn-settings"); }
	else { await page.waitForFunction(() => typeof showSettings === "function" && typeof token === "string" && token.length > 0, null, { timeout: 20000 }); await page.evaluate(() => showSettings()); }
	if (width > 760) await page.click('[data-set-nav="accounts"]');
	const row = page.locator(".acct-row", { hasText: "agy" });
	await row.waitFor();
	await row.scrollIntoViewIfNeeded();
	assert.match(await row.locator(".acct-problem").textContent(), /login expired/, "a row that needs a login shows why");
	await row.locator("[data-signin-account]").click();
	await page.waitForFunction(() => document.querySelector("[data-signin-flow=agy] .acct-tail"), null, { timeout: 8000 });
	assert.deepEqual(flow.started, ["agy"], "Sign in starts the login on the Mac");
	assert.match(await row.locator(".acct-tail").textContent(), /Waiting for the browser/, "before a url, the last lines show");
	flow.state = { ...flow.state, url: "https://auth.example.test/device", code: "99XC-KFROE" };
	await row.locator("a.acct-url").waitFor({ timeout: 8000 });
	assert.equal(await row.locator(".acct-tail").count(), 0, "the tail hides once a url is there");
	assert.equal(await row.locator(".acct-code").textContent(), "99XC-KFROE");
	// quarantine-3 (12-20, "take 3 quarantined tests out"): flaky in the nightly. Each 2 s poll rewrote the same html, so the
	// link and Copy were swapped for new nodes under a tap (lost clicks under load). An unchanged poll keeps the nodes.
	await page.evaluate(() => { window.__link = document.querySelector("a.acct-url"); });
	const polled = flow.polls; while (flow.polls < polled + 2) await new Promise(r => setTimeout(r, 100));
	assert.equal(await page.evaluate(() => window.__link === document.querySelector("a.acct-url")), true, "an unchanged poll does not replace the link");
	await row.locator("a.acct-url").click();
	assert.deepEqual(await page.evaluate(() => window.__opened), ["https://auth.example.test/device"], "the url opens in a new tab");
	await row.locator("[data-signin-copy]").click();
	await page.waitForFunction(() => navigator.clipboard.readText().then(t => t === "99XC-KFROE"), null, { timeout: 5000 });
	const box = row.locator(".acct-paste input");
	const fits = await page.evaluate(() => { const r = document.querySelector(".acct-paste").getBoundingClientRect(), c = document.querySelector("#accountsRows").getBoundingClientRect(); return r.left >= c.left - 1 && r.right <= c.right + 1 && r.right <= innerWidth; });
	assert.ok(fits, "the paste box fits in the card");
	await box.fill("4/0AbCode");
	await row.locator(".acct-paste button").click();
	await page.waitForFunction(() => /Sent/.test(document.querySelector("[data-signin-flow=agy]")?.textContent || ""), null, { timeout: 5000 });
	assert.deepEqual(flow.inputs, [["agy", "4/0AbCode"]], "the paste box posts the text as input");
	if (process.env.PHI_SHOTS !== "0") { const d = join(process.env.PHI_SHOTS_DIR ?? dir, "signin-phone"); mkdirSync(d, { recursive: true }); await page.screenshot({ path: join(d, `${layout}-${width}-code.png`) }); }
	flow.state = { ...flow.state, check: { at: Date.now(), ok: true } }; signedIn = true;
	await page.locator(".acct-row.acct-ok", { hasText: "agy" }).waitFor({ timeout: 8000 });
	const green = await page.evaluate(() => { const r = document.querySelector(".acct-row.acct-ok"), s = getComputedStyle(r).boxShadow, ok = getComputedStyle(document.documentElement).getPropertyValue("--palette-ok").trim(); return { s, ok }; });
	assert.ok(green.ok && green.s.includes("inset"), `the row turns green (${green.s})`);
	await page.waitForFunction(() => (accountsData?.accounts || []).find(a => a.id === "agy")?.state === "ok", null, { timeout: 8000 });
	await page.waitForFunction(() => document.querySelector("[data-signin-flow=agy] .acct-flow-ok"), null, { timeout: 5000 });
	assert.equal(await page.evaluate(() => signins.get("agy").timer), null, "polling stops once the check passed");
	assert.equal(await row.locator(".acct-problem").count(), 0, "no problem line once signed in");
	if (process.env.PHI_SHOTS !== "0") await page.screenshot({ path: join(process.env.PHI_SHOTS_DIR ?? dir, "signin-phone", `${layout}-${width}-ok.png`) });
	assert.deepEqual(errors, []);
});

for (const width of [1920, 1180]) test(`Mac app: Terminal opens the command in a front terminal tab and the row turns green (v2, ${width})`, async t => {
	signedIn = false;
	const page = await newPage(t, { viewport: { width, height: 1000 }, colorScheme: "dark" }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("is-mac-app")));
	await page.goto(`${base}/v2/#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });
	await ensureTab(page);
	const accountsTab = async () => { await page.click("#btn-settings"); await page.click('[data-set-nav="accounts"]'); };
	await accountsTab();
	const row = page.locator(".acct-row", { hasText: "agy" });
	await row.waitFor();
	assert.equal(await row.locator('svg[aria-label="Google"]').count(), 1, "a google row has the Google logo");
	const ring = await row.locator(".acct-ring").boundingBox();
	assert.ok(ring.width <= 24 && ring.height <= 24, `the usage ring is small on this page too (${ring.width}x${ring.height})`);
	assert.equal(await row.locator("[data-signin-account]").isVisible(), true, "Sign in is visible");
	assert.equal(await row.locator("[data-signin-terminal]").isVisible(), true, "the Mac app keeps Terminal");
	assert.equal(await page.locator(".acct-row", { hasText: "claude" }).locator("[data-signin-account]").count(), 0, "a signed-in row has no Sign in");
	const tabsBefore = await page.evaluate(() => window.__tabs.size);
	await row.locator("[data-signin-terminal]").click();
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
