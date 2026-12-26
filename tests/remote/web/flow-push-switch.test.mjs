// @area ui-phone @speed pr
// @passes-on-base 2026-12-26 flake fix: waits for the per-event toggles, which arrive with their own request; same rule
// brook 2026-12-19 (v2 audit round 2, tools decision): "the phone's push switch on v2: without it the phone gets no
// notifications on the New page. Reuse the same subscribe code and routes; put the switch in Settings > Notifications
// (shared by both pages, one copy) next to the per-event toggles."
// Rule: Settings > Notifications starts with a "This device" switch on both pages. On subscribes this browser (service
// worker /sw.js, the hub's VAPID key from GET /api/push) and POSTs the subscription with test:true; off POSTs
// {unsubscribe} and drops it. A browser without web push says why instead of a switch. One case per layout on the new page
// (iPhone 402, iPad 1180, monitor 1920), plus today's page at iPhone 402.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-push-"));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { macControlsHub } = await import("../../../plugins/remote/mac/mac-controls.ts");
const token = "u".repeat(32), browser = useBrowser();
const seen = { subscribe: [], notify: [], unsubscribe: [] };
const push = { publicKey: async () => "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U", count: async () => seen.subscribe.length,
	subscribe: async s => { seen.subscribe.push(s.endpoint); }, unsubscribe: async e => { seen.unsubscribe.push(e); }, notify: async m => { seen.notify.push(m.body); } };
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], plugins: [macControlsHub({ file: join(dir, "mac.json"), caffeinate: () => ({ kill() {} }) })], push, phiHome: join(dir, "phi"), termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

// Headless Chromium has no push service: a stand-in PushManager that hands out a valid-looking subscription.
const fakePush = () => {
	const b64 = n => btoa(String.fromCharCode(...new Uint8Array(n).map((_, i) => (i * 7 + 4) & 255))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
	let sub = null;
	const make = () => ({ endpoint: "https://push.example.test/sub/" + Math.random().toString(36).slice(2), toJSON() { return { endpoint: this.endpoint, keys: { p256dh: b64(65), auth: b64(16) } }; }, unsubscribe: async () => { sub = null; return true; } });
	PushManager.prototype.getSubscription = async () => sub;
	PushManager.prototype.subscribe = async () => (sub = make());
	Notification.requestPermission = async () => "granted";
	Object.defineProperty(Notification, "permission", { get: () => (sub ? "granted" : "default") });
};

const cases = [["iPhone", 402, 874, "v2"], ["iPad", 1180, 820, "v2"], ["monitor", 1920, 1080, "v2"], ["iPhone", 402, 874, "v1"]];
for (const [layout, width, height, pg] of cases) {
	test(`${pg} ${layout} ${width}: Settings > Notifications has this device's push switch; on subscribes, off unsubscribes`, { timeout: 120000 }, async t => {
		const page = await newPage(t, { viewport: { width, height }, colorScheme: "dark", hasTouch: width < 1400 }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.addInitScript(fakePush);
		await page.goto(`${base}/${pg}/#token=${token}`);
		if (pg === "v2") { await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 30000 }); await page.click("#btn-settings"); }
		else { await page.waitForFunction(() => typeof showSettings === "function" && typeof token === "string" && token.length > 0, null, { timeout: 30000 }); await page.evaluate(() => showSettings()); }
		if (width > 760) await page.click('[data-set-nav="notify"]'); else await page.locator("#set-notify").scrollIntoViewIfNeeded();
		const sw = page.locator('#notifyRows [data-push][role="switch"]');
		await sw.waitFor({ timeout: 15000 });
		await page.locator('#notifyRows [data-notify="working"]').waitFor({ timeout: 15000 }); // the toggles come with GET /api/mac, after the switch
		assert.match(await page.locator("#notifyRows").innerText(), /This device[\s\S]*Agent starts working/, "the device switch leads the per-event toggles");
		assert.equal(await sw.getAttribute("aria-checked"), "false");
		const n0 = seen.subscribe.length, u0 = seen.unsubscribe.length;
		await sw.click();
		await page.locator('#notifyRows [data-push][aria-checked="true"]').waitFor({ timeout: 15000 });
		assert.equal(seen.subscribe.length, n0 + 1, "the subscription reached the Mac");
		assert.equal(seen.notify.at(-1), "Notifications are on", "a test notification");
		const box = await page.locator("#notifyRows").boundingBox();
		assert.ok(box.x >= 0 && box.x + box.width <= width + 1, "fits");
		if (process.env.PHI_SHOTS_DIR) await page.screenshot({ path: join(process.env.PHI_SHOTS_DIR, `push-${pg}-${width}.png`) });
		await page.locator('#notifyRows [data-push]').click();
		await page.locator('#notifyRows [data-push][aria-checked="false"]').waitFor({ timeout: 15000 });
		assert.equal(seen.unsubscribe.length, u0 + 1, "off unsubscribes on the Mac");
		assert.deepEqual(errors, []);
	});
}

test("v2 monitor 1920: a browser without web push says why instead of a switch", { timeout: 120000 }, async t => {
	const page = await newPage(t, { viewport: { width: 1920, height: 1080 } });
	await page.addInitScript(() => { delete window.PushManager; });
	await page.goto(`${base}/v2/#token=${token}`);
	await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 30000 });
	await page.click("#btn-settings"); await page.click('[data-set-nav="notify"]');
	await page.locator("#pushRow", { hasText: /Home Screen|iOS 16\.4/ }).waitFor({ timeout: 15000 });
	assert.equal(await page.locator("#notifyRows [data-push]").count(), 0);
});
