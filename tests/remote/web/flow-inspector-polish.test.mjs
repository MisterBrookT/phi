// @area ui-phone @speed pr
// @passes-on-base only the fixture changed: 4u items now show in every session, so these cases empty the 4u list too; 12-13 inspector PR 3: the first tab is Info (was Work)
// brook 12-05: "the inspector Work tab shows 'Helpers: None' and 'Cron jobs: None'. Hide a section entirely when empty; if all
// are empty, show one quiet line. One general rule for every inspector section."
// One case per layout: iPhone 402, iPad 1180, monitor 1920.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const LAYOUTS = { iphone: { width: 402, height: 874, mobile: true }, ipad: { width: 1180, height: 820, mobile: true }, monitor: { width: 1920, height: 1080, mobile: false } };

async function open(t, vp, helpers, scheme = "light") {
	const hub = await startFakeHub(remoteAppHtml), w = hub.state.details.work;
	w.helpers = helpers; w.jobList = []; w.screen = []; hub.state.foryou.macStrip = { count: 0, rows: [] }; // no todo, 4u or Mac helper rows: only what each case sets
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const v = LAYOUTS[vp];
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, reducedMotion: "reduce", colorScheme: scheme, locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	return { page, errors };
}
const headings = page => page.$$eval("#inspWork section:not([data-insp-sec=info])", s => s.filter(x => x.offsetParent).map(x => x.querySelector("h2")?.textContent));

for (const vp of Object.keys(LAYOUTS)) test(`inspector (${vp}): empty sections hide; one quiet line when all are empty`, async t => {
	const { page, errors } = await open(t, vp, []);
	assert.deepEqual(await headings(page), []);
	const txt = await page.$$eval("#inspWork>:not([data-insp-sec=info])", s => s.filter(x => x.getClientRects().length).map(x => x.innerText).join("\n"));
	assert.doesNotMatch(txt, /None|Helpers|Cron jobs/);
	assert.ok(txt.trim().split("\n").length <= 1, "at most one quiet line");
	assert.deepEqual(errors, []);
});

for (const vp of Object.keys(LAYOUTS)) test(`inspector (${vp}): one helper shows only Helpers`, async t => {
	const { page, errors } = await open(t, vp, [{ id: "r", agent: "worker", task: "polish", running: false, state: "done" }]);
	assert.deepEqual(await headings(page), ["Helpers"]);
	assert.doesNotMatch(await page.$$eval("#inspWork>:not([data-insp-sec=info])", s => s.filter(x => x.getClientRects().length).map(x => x.innerText).join("\n")), /None/);
	assert.deepEqual(errors, []);
});
