// @area ui-phone @speed pr
// brook 2026-12-18 (Mac app kept running the old page after a release; the glass tint from #78 never showed):
// Rule: the hub's own page checks /version like the relay page and reloads onto a new build when idle, never while typing.
// Rule: the hub answers GET /version with only {build}, no token needed, and the page it serves carries that build.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const { withLocalBuild, localBuild } = await import("../../../plugins/remote/hub/page-pick.ts");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");

test("hub /version answers the served page's build, without a token", async t => {
	const hub = await startRemoteHub({ token: "x".repeat(32), port: 0 });
	t.after(() => hub.close());
	const v = await (await fetch(`http://127.0.0.1:${hub.port}/version`)).json();
	assert.deepEqual(v, { build: localBuild });
	const page = await (await fetch(`http://127.0.0.1:${hub.port}/`)).text();
	assert.ok(page.includes(`const PHI_BUILD=${JSON.stringify(localBuild)}`));
});

async function rig(t) {
	const hub = await startFakeHub("");
	let build = "A";
	hub.extra = { "/version": () => ({ build }) };
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: "reduce" })).newPage();
	await page.route(`${hub.base}/`, r => r.fulfill({ contentType: "text/html", body: withLocalBuild(remoteAppHtml, build) }));
	await page.clock.install();
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	return { page, flip: b => { build = b; } };
}

test("idle page reloads onto the new build (monitor 1920)", async t => {
	const { page, flip } = await rig(t);
	assert.equal(await page.evaluate(() => PHI_BUILD), "A");
	flip("B");
	const nav = page.waitForEvent("framenavigated");
	await page.clock.fastForward(120_000); // jump: runFor fires every page timer for 2 min and took over 30 s
	await nav; await page.waitForLoadState();
	assert.equal(await page.evaluate(() => PHI_BUILD), "B");
});

test("no reload while typing in the input (monitor 1920)", async t => {
	const { page, flip } = await rig(t);
	flip("B");
	await page.focus("#input");
	for (let i = 0; i < 8; i++) { await page.keyboard.type("x"); await page.clock.runFor(10_000); }
	assert.equal(await page.evaluate(() => PHI_BUILD), "A");
	assert.equal(await page.inputValue("#input"), "xxxxxxxx");
});
