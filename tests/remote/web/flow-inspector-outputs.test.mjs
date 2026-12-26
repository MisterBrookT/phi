// @area ui-phone @speed pr
// @passes-on-base 12-26 gate flake: waits for the session's answer before looking; same behaviour checked
// brook 12-20 (outputs, overnight via desk): "an Outputs section in the inspector, like ChatGPT's Summary > Outputs: what the
// session made, filled in automatically from its activity, zero manual steps." Rule: Info lists Outputs (hidden when empty);
// a file row opens the file preview, a link row opens the link. One case per layout: iPhone 402, monitor 1920.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const SHOTS = process.env.PHI_SHOTS ?? ""; // a folder for screenshots, e.g. ~/.phi/shots/outputs
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const OUTPUTS = [
	{ kind: "image", path: "/w/a/fig.png", title: "fig.png", at: 3 },
	{ kind: "pr", url: "https://github.com/MisterBrookT/phi/pull/120", title: "PR #120", at: 2 },
	{ kind: "doc", path: "/w/a/paper.pdf", title: "paper.pdf", at: 1 },
];

for (const [device, viewport] of [["iphone", { width: 402, height: 874 }], ["monitor", { width: 1920, height: 1080 }]]) test(`${device} ${viewport.width}: Info lists Outputs; a file row opens the preview, a link row opens the link; empty hides it`, async t => {
	const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
	const hub = await startFakeHub(remoteAppHtml);
	hub.state.details.work.outputs = OUTPUTS;
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const ctx = await browser.newContext({ viewport, hasTouch: viewport.width < 1900, reducedMotion: "reduce", colorScheme: "dark", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	// tools 2026-12-26: settle() is fonts and frames, not data. The inspector
	// stays closed until the session's own answer (GET /api/sessions/work) is in, which on a busy runner came after it.
	await page.waitForFunction(() => current?.id === "work");
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	const sec = page.locator('#inspWork section[data-insp-sec="outputs"]');
	assert.equal(await sec.isVisible(), true, "Outputs shows in Info");
	assert.deepEqual(await sec.locator(".insp-out b").allTextContents(), ["fig.png", "PR #120", "paper.pdf"]);
	if (SHOTS) await page.screenshot({ path: join(SHOTS, `${viewport.width}.png`) });
	await page.evaluate(() => { window.opened = []; window.openFile = (p, k) => { window.opened.push([p, k]); }; window.open = u => { window.opened.push([u]); }; });
	await sec.locator('[data-insp-path="/w/a/fig.png"]').click();
	await sec.locator('[data-insp-url]').click();
	assert.deepEqual(await page.evaluate(() => window.opened), [["/w/a/fig.png", "image"], ["https://github.com/MisterBrookT/phi/pull/120"]]);
	await page.evaluate(() => { current.outputs = []; renderInspector(); }); await settle(page);
	assert.equal(await sec.isVisible(), false, "empty Outputs never draws");
	assert.deepEqual(errors, []);
});
