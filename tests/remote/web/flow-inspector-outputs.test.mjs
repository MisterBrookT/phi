// @area ui-phone @speed pr
// @passes-on-base 12-26 gate flake: waits for the session's answer before looking; same behaviour checked
// brook 12-20 (outputs, overnight via desk): "an Outputs section in the inspector, like ChatGPT's Summary > Outputs: what the
// session made, filled in automatically from its activity, zero manual steps." Rule: Info lists Outputs (hidden when empty);
// a file row opens the file preview, a link row opens the link. One case per layout: v1 at 402, v2 at 402 and 1920.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";
import { newPage, useBrowser, ensureTab } from "../../helpers/browser.mjs";

const SHOTS = process.env.PHI_SHOTS ?? ""; // a folder for screenshots, e.g. ~/.phi/shots/outputs
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const OUTPUTS = [
	{ kind: "image", path: "/w/a/fig.png", title: "fig.png", at: 3 },
	{ kind: "pr", url: "https://github.com/MisterBrookT/phi/pull/120", title: "PR #120", at: 2 },
	{ kind: "doc", path: "/w/a/paper.pdf", title: "paper.pdf", at: 1 },
];

test("v1 iphone 402: Info lists Outputs; a file row opens the preview, a link row opens the link; empty hides it", async t => {
	const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
	const hub = await startFakeHub(remoteAppHtml);
	hub.state.details.work.outputs = OUTPUTS;
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, hasTouch: true, reducedMotion: "reduce", colorScheme: "dark", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	// brook 2026-12-26 ("fix two flaky page tests ... Fix the cause"): settle() is fonts and frames, not data. The inspector
	// stays closed until the session's own answer (GET /api/sessions/work) is in, which on a busy runner came after it.
	await page.waitForFunction(() => current?.id === "work");
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	const sec = page.locator('#inspWork section[data-insp-sec="outputs"]');
	assert.equal(await sec.isVisible(), true, "Outputs shows in Info");
	assert.deepEqual(await sec.locator(".insp-out b").allTextContents(), ["fig.png", "PR #120", "paper.pdf"]);
	if (SHOTS) await page.screenshot({ path: join(SHOTS, "v1-402.png") });
	await page.evaluate(() => { window.opened = []; window.openFile = (p, k) => { window.opened.push([p, k]); }; window.open = u => { window.opened.push([u]); }; });
	await sec.locator('[data-insp-path="/w/a/fig.png"]').click();
	await sec.locator('[data-insp-url]').click();
	assert.deepEqual(await page.evaluate(() => window.opened), [["/w/a/fig.png", "image"], ["https://github.com/MisterBrookT/phi/pull/120"]]);
	await page.evaluate(() => { current.outputs = []; renderInspector(); }); await settle(page);
	assert.equal(await sec.isVisible(), false, "empty Outputs never draws");
	assert.deepEqual(errors, []);
});

const dir = mkdtempSync(join(tmpdir(), "phi-outs-"));
process.env.STATE_EVENTS = join(dir, "events");
const { emit } = await import("../../../state/index.ts");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
let hub, base, beat;
const v2 = useBrowser();
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(dir, "term.sock") });
	base = `http://127.0.0.1:${hub.port}`;
});
test.after(async () => { clearInterval(beat); await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {}); await hub.close(); });

for (const [device, viewport] of [["iphone", { width: 402, height: 874 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`v2 ${device} ${viewport.width}: Info shows Outputs for a Pi tab; a file row opens the file tab, a link row opens the link`, async t => {
		// A Pi tab: the tab's shell is the session's pid (piSessions matches by pid).
		const page = await newPage(t, { viewport, colorScheme: "dark" }), errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.goto(`${base}/v2/#token=${token}`);
		await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 30000 });
		await ensureTab(page);
		await page.waitForFunction(() => typeof active !== "undefined" && active, null, { timeout: 20000 });
		const id = await page.evaluate(() => active);
		const { procs } = await (await fetch(`${base}/api/term/tabs/${id}/info`, { headers })).json();
		const sid = `S-out-${device}`;
		emit("session", sid, "started", { fields: { pid: procs[0].pid, cwd: "/w/a", name: "maker" } });
		const put = () => fetch(`${base}/agent/${sid}`, { method: "PUT", headers, body: JSON.stringify({ name: "maker", named: true, cwd: "/w/a", busy: false, messages: [], outputs: OUTPUTS }) });
		await put(); clearInterval(beat); beat = setInterval(put, 3000);
		await page.evaluate(() => { window.opened = []; hooks.on("openPath", p => { window.opened.push(p); return true; }); hooks.on("termLink", u => { window.opened.push(u); return true; }); detailsView = "info"; });
		if (viewport.width < 700) await page.evaluate(() => document.getElementById("btn-details")?.click());
		for (let i = 0; i < 30 && await page.locator("#dbody .frow.out").count() < 3; i++) { await page.evaluate(() => detailsRefresh()); await page.waitForTimeout(500); }
		assert.deepEqual(await page.locator("#dbody .frow.out span:last-child").allTextContents(), ["fig.png", "PR #120", "paper.pdf"]);
		if (SHOTS) await page.screenshot({ path: join(SHOTS, `v2-${viewport.width}.png`) });
		await page.evaluate(() => { document.querySelector('#dbody .frow.out[data-kind="image"]').click(); document.querySelector('#dbody .frow.out[data-kind="pr"]').click(); });
		assert.deepEqual(await page.evaluate(() => window.opened), ["/w/a/fig.png", "https://github.com/MisterBrookT/phi/pull/120"]);
		assert.deepEqual(errors, []);
	});
}
