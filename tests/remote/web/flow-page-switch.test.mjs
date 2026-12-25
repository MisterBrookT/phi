// @area ui-phone @speed pr
// brook 2026-12-12: "the new page ships behind a switch and deletes nothing from the current page: a per-device setting
// 'New page' (stored on the device, and a config knob page.v2 default false). When on, the phi server serves the new page;
// when off, today's page, unchanged. Both available at once (/v2/ always serves the new one). The terminal tab kind is
// registered through the slot; a pi session opens as a terminal by default, or as a chat tab."
// Rule: at 402, 1180 and 1920 the switch flips the page both ways and /v1/, /v2/ always serve one page.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = mkdtempSync(join(tmpdir(), "phi-switch-"));
process.env.STATE_EVENTS = join(dir, "events");
const { emit } = await import("../../../state/index.ts");
emit("session", "S-sw", "started", { fields: { pid: process.pid, name: "switch-pi", cwd: "/tmp" } });
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const build = await import("../../../plugins/remote/web/build.ts");
const { pageFor } = build;
// The hub serves each page with its build id and idle-reload script (hub/page-pick.ts, #79).
const { withLocalBuild } = await import("../../../plugins/remote/hub/page-pick.ts");
const remoteAppHtml = withLocalBuild(build.remoteAppHtml), remoteV2Html = withLocalBuild(build.remoteV2Html);

const token = "s".repeat(32), browser = useBrowser();
let hub, base;
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") }); base = `http://127.0.0.1:${hub.port}`; });
test.after(async () => { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); });

const isV2 = page => page.evaluate(() => document.documentElement.dataset.page === "v2");
const ready = page => page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 20000 });

test("the page at /: the device cookie wins, else knobs.page.v2 (default off); /v1/ and /v2/ fixed", async () => {
	assert.equal(pageFor(undefined, false), "v1");
	assert.equal(pageFor(undefined, true), "v2");
	assert.equal(pageFor("a=1; phiPage=v1", true), "v1");
	assert.equal(pageFor("phiPage=v2", false), "v2");
	const get = async (p, cookie) => (await fetch(base + p, { headers: cookie ? { cookie } : {} })).text();
	assert.equal(await get("/"), remoteAppHtml, "off by default: today's page, unchanged");
	assert.equal(await get("/v1/"), remoteAppHtml);
	assert.equal(await get("/v2/"), remoteV2Html);
	assert.equal(await get("/", "phiPage=v2"), remoteV2Html);
	writeFileSync(join(process.env.PHI_HOME, "config.json"), JSON.stringify({ knobs: { page: { v2: true } } }));
	try {
		assert.equal(await get("/"), remoteV2Html, "the knob turns it on for a device that has not chosen");
		assert.equal(await get("/", "phiPage=v1"), remoteAppHtml, "a device that switched off keeps today's page");
	} finally { writeFileSync(join(process.env.PHI_HOME, "config.json"), "{}"); }
});

test("the relay picks the page the same way", async () => {
	const worker = (await import("../../../plugins/remote/transports/cloudflare/worker/src/index.ts")).default;
	const page = async (p, cookie) => (await worker.fetch(new Request("https://rc.test" + p, { headers: cookie ? { cookie } : {} }), {})).text();
	assert.doesNotMatch(await page("/"), /data-page="v2"/);
	assert.match(await page("/", "phiPage=v2"), /data-page="v2"/);
	assert.match(await page("/v2/"), /data-page="v2"/);
	assert.doesNotMatch(await page("/v1/", "phiPage=v2"), /data-page="v2"/);
});

for (const [device, viewport] of [["iphone", { width: 402, height: 874 }], ["ipad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${device}: Settings > New page turns the new page on, and off again`, async t => {
		const page = await newPage(t, { viewport }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}/#token=${token}`);
		assert.equal(await isV2(page), false);
		await page.waitForFunction(() => typeof showAppearance === "function");
		await page.evaluate(() => showAppearance());
		await Promise.all([page.waitForNavigation(), page.evaluate(() => document.getElementById("pageRow").click())]);
		assert.equal(await isV2(page), true, "on: the new page at /");
		await ready(page);
		assert.deepEqual(await page.evaluate(() => [...tabKinds.keys()].sort()), ["chat", "file", "health", "terminal", "web"], "kinds come through the slot");
		await page.evaluate(() => { showSettings(); setPage("device"); });
		assert.equal(await page.getAttribute("#pageRow", "aria-checked"), "true");
		await Promise.all([page.waitForNavigation(), page.click("#pageRow")]);
		assert.equal(await isV2(page), false, "off: today's page back");
		assert.deepEqual(errors, []);
	});
}

test("a pi session opens as a terminal by default, as a chat tab by right-click", async t => {
	const page = await newPage(t, { viewport: { width: 1180, height: 820 } }), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.goto(`${base}/v2/#token=${token}`);
	await ready(page);
	const row = page.locator("#rows .row.outside", { hasText: "switch-pi" });
	await row.click({ button: "right" });
	await page.click('.menu [data-item="Open as Chat"]');
	await page.waitForFunction(() => [...window.__tabs.values()].some(x => x.kind === "chat" && x.el.classList.contains("on")));
	assert.match(await page.getAttribute(".term.kind-chat.on iframe", "src"), /^\/v1\/\?session=S-sw/);
	await page.frameLocator(".term.kind-chat.on iframe").locator("#app").waitFor();
	await row.click();
	await page.waitForFunction(() => [...window.__tabs.values()].some(x => x.kind === "terminal" && x.el.classList.contains("on")));
	await page.reload();
	await ready(page);
	assert.ok(await page.evaluate(() => [...window.__tabs.values()].some(x => x.kind === "chat")), "the chat tab is saved with the layout");
	assert.deepEqual(errors, []);
});
