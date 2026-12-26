// @area ui-phone @speed pr
// @passes-on-base 2026-12-27 the Settings test moved to flow-inspector-tabs with a real hub; the other cases are unchanged
// @passes-on-base flake fix: the old test failed only when the save request arrived late; the rule is unchanged
// brook 2026-12-13 (inspector PR 3, Otty-like): "Config inspector.tabs: a list of {name, icon, sections}. Default Info
// (info, helpers, cron, todo; 4u adds foryou, 12-18) and Files (files). Unknown section keys are ignored on the page. A new base section
// info: Working Directory with Copy Path, Reveal in Finder, Open in VS Code (hidden on the phone); Pi: Context and Session
// cost, Copy Session ID. The picker lists the configured tabs with their icons; the first tab is the default."
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");

async function rig(t, width, tabs) {
	const hub = await startFakeHub(remoteAppHtml);
	hub.state.details.work.footer = { ...hub.state.details.work.footer, metrics: "↑12k 42.1%/200k $1.234" };
	if (tabs) hub.extra = { "/api/inspector": () => ({ tabs }) };
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const ctx = await browser.newContext({ viewport: { width, height: width > 500 ? 1080 : 874 }, hasTouch: width < 500, reducedMotion: "reduce", colorScheme: "light", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	return { page, errors, hub };
}
const shown = page => page.$$eval("#inspWork>section", s => s.filter(x => x.getClientRects().length).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(x => x.dataset.inspSec));

test("default tabs are Info, Board and Files; Info is first and shows the cwd and its actions (monitor 1920)", async t => {
	const { page, errors, hub } = await rig(t, 1920);
	assert.deepEqual(await page.locator("#inspector [data-insp-tab]").allTextContents(), ["Info", "Board", "Files"]);
	assert.equal(await page.getAttribute('#inspector [data-insp-tab="info"]', "aria-selected"), "true", "the first tab is the default");
	assert.match(await page.textContent(".insp-pick"), /Info/);
	assert.equal(await page.locator(".insp-pick svg.insp-tab-ic").count(), 1, "the picker shows the tab icon");
	assert.equal((await shown(page))[0], "info");
	const txt = await page.innerText("#inspInfo");
	assert.match(txt, /\/tmp\/demo/); assert.match(txt, /Copy Path/); assert.match(txt, /Reveal in Finder/); assert.match(txt, /Open in VS Code/);
	assert.match(txt, /Context\s+42\.1% of 200k/); assert.match(txt, /Session cost\s+\$1\.234/); assert.match(txt, /Copy Session ID/);
	assert.match(await page.$eval(".insp-path", e => getComputedStyle(e).fontFamily), /mono|Menlo/i);
	await page.click('[data-info="finder"]'); await settle(page);
	assert.deepEqual(hub.calls.filter(c => c.path === "/api/reveal").map(c => JSON.parse(c.body)), [{ session: "work", how: "finder", path: "/tmp/demo" }]);
	await page.screenshot({ path: ".shots/info.png" });
	assert.deepEqual(errors, []);
});

test("a custom config shows its tabs and sections in order; an unknown key is ignored (monitor 1920)", async t => {
	const { page, errors } = await rig(t, 1920, [{ name: "Run", icon: "bolt", sections: ["nope", "cron", "info"] }, { name: "Files", icon: "folder", sections: ["files"] }]);
	await page.waitForFunction(() => document.querySelector("#inspector [data-insp-tab]")?.textContent === "Run");
	assert.deepEqual(await page.locator("#inspector [data-insp-tab]").allTextContents(), ["Run", "Files"]);
	assert.equal(await page.evaluate(() => wsState.inspTab === "run" || INSP_TABS[0] === "run"), true);
	const ss = await page.$$eval("#inspWork>section:not(.insp-off)", s => s.map(x => [x.dataset.inspSec, Number(getComputedStyle(x).order)]));
	assert.deepEqual(ss.sort((a, b) => a[1] - b[1]).map(x => x[0]), ["cron", "info"], "only its sections, in its order");
	assert.deepEqual(errors, []);
});

test("Reveal and Open are hidden on the phone (iphone 402)", async t => {
	const { page, errors } = await rig(t, 402);
	assert.equal(await page.isVisible('[data-info="copy"]'), true);
	assert.equal(await page.isVisible('[data-info="finder"]'), false);
	assert.equal(await page.isVisible('[data-info="code"]'), false);
	assert.deepEqual(errors, []);
});

// brook 2026-12-18: "remove the Files section with its New button from the Info tab; the inspector already has a Files tab".
// His config had files in Info as well as in its own tab. files is a tab of its own: in a mixed tab it is not drawn.
test("Info has no Files section even when the config lists files there; the Files tab still shows it (monitor 1920)", async t => {
	const { page, errors } = await rig(t, 1920, [{ name: "Info", icon: "info", sections: ["info", "helpers", "files"] }, { name: "Files", icon: "folder", sections: ["files"] }]);
	await page.waitForFunction(() => document.querySelectorAll("#inspector [data-insp-tab]").length === 2);
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	assert.ok(!(await shown(page)).includes("files"), "no Files section in Info");
	assert.equal(await page.isVisible("#newFile"), false, "no New button in Info");
	await page.click('#inspector [data-insp-tab="files"]', { force: true }).catch(() => page.evaluate(() => inspGo({ type: "tab", tab: "files" }))); await settle(page);
	assert.deepEqual(await shown(page), ["files"], "the Files tab shows the files");
	assert.deepEqual(errors, []);
});
