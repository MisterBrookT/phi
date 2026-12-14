// @area ui-phone @speed pr
// brook 12-10: "Restyle phi's wide/Mac hub page to feel like Otty." Copy the style, not Otty's files or values. Wide layout with a
// mouse only: rows at a row size, group headers smaller, semibold and muted; numbers mono. The inspector is a flat panel with no
// lines, small muted section headers, action rows of an icon plus text in the accent, job rows as a small table, and a popup
// picker (icon, name, chevron) instead of the underlined tabs. In a split, no border on the focused pane: the other pane gets a
// dark overlay and a click still focuses it. The phone (402px) does not change: tabs and 44px touch targets stay.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, settle, startFakeHub, STATE } from "../../helpers/ui-net.mjs";

const { remoteAppHtml } = await import("../../../plugins/remote/web/build.ts");
const now = Date.parse(STATE.now);

async function rig(t, v) {
	const hub = await startFakeHub(remoteAppHtml), w = hub.state.details.work;
	w.helpers = [{ id: "run-a", agent: "worker", task: "split css", line: "worker  split css  1m35s  opus", running: true, startedAt: now - 95_000 }];
	w.jobList = [{ id: "7", command: "npm test", label: "npm", state: "running", started: now - 61_000 }];
	const browser = await launch();
	t.after(async () => { await browser.close(); await hub.close(); });
	const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: v.mobile, isMobile: v.mobile, reducedMotion: "reduce", colorScheme: "dark", locale: "en-US" });
	const page = await ctx.newPage(), errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.clock.setFixedTime(new Date(STATE.now));
	await page.addInitScript(() => { localStorage.phiRemoteSession = "work"; });
	await page.goto(`${hub.base}/#token=${"t".repeat(32)}`);
	await settle(page);
	await page.evaluate(() => ws.toggleInspector(true)); await settle(page);
	return { page, errors };
}

test("Otty look (monitor 1920): sizes, inspector rows and picker, split overlay", async t => {
	const { page, errors } = await rig(t, { width: 1920, height: 1080, mobile: false });
	const s = await page.evaluate(() => {
		const cs = (q, p) => getComputedStyle(document.querySelector(q), p);
		const probe = document.createElement("h2"); document.querySelector(".list-scroll").append(probe);
		const accent = (() => { const d = document.createElement("i"); d.style.color = "var(--accent)"; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; })();
		const act = document.querySelector(".insp-act");
		return {
			row: parseFloat(cs("#sessions .row b").fontSize), header: parseFloat(getComputedStyle(probe).fontSize), headerWeight: getComputedStyle(probe).fontWeight,
			inspHeader: parseFloat(cs("#inspector h2").fontSize), inspRow: parseFloat(cs(".insp-act").fontSize),
			actIcon: !!act.querySelector("svg") && getComputedStyle(act.querySelector("svg")).display !== "none", actColor: cs(".insp-act b").color, accent, actH: act.getBoundingClientRect().height,
			num: cs(".insp-proc .insp-num").fontFamily, dot: cs(".insp-proc .insp-dot").display,
			sepLine: [...document.querySelectorAll("#inspector h2, #inspector section, .insp-tabs")].map(e => getComputedStyle(e).borderBottomStyle).filter(x => x !== "none").length,
			picker: cs(".insp-pick").display, tabs: cs(".insp-tabs").display,
		};
	});
	assert.ok(s.header < s.row, `group header ${s.header}px is smaller than a row ${s.row}px`);
	assert.ok(Number(s.headerWeight) >= 600, "headers are semibold");
	assert.ok(s.inspHeader < s.inspRow, "inspector headers are smaller than its rows");
	assert.ok(s.actIcon, "action rows have an icon");
	assert.equal(s.actColor, s.accent, "action rows use the accent");
	assert.ok(s.actH >= 30 && s.actH <= 34, `action rows are about 32px (${s.actH})`);
	assert.match(s.num, /mono|Monaco|Menlo/i, "numbers are mono");
	assert.equal(s.dot, "block", "job rows start with a dot");
	assert.equal(s.sepLine, 0, "no separator lines inside the inspector");
	assert.equal(s.picker, "flex", "the picker shows"); assert.equal(s.tabs, "none", "the tab row is replaced by the picker");
	// The picker opens a menu of the existing tabs, a check on the active one; picking Files switches.
	await page.click(".insp-pick");
	assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".insp-tabs")).display), "flex", "menu opens");
	assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.insp-tabs [aria-selected="true"]'), "::before").content !== "none"), true, "check on the active tab");
	await page.click('.insp-tabs [data-insp-tab="files"]'); await settle(page);
	assert.equal(await page.evaluate(() => document.body.classList.contains("files-open")), true, "picking Files switches");
	assert.match(await page.textContent(".insp-pick"), /Files/);
	assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".insp-tabs")).display), "none", "menu closes");
	if (process.env.PHI_SHOTS) await page.screenshot({ path: ".shots/wide.png" });
	// Split: no border on the focused pane, an overlay on the other, a click on it focuses it.
	await page.keyboard.press("Meta+D"); await settle(page);
	const split = await page.evaluate(() => {
		const a = getComputedStyle(document.querySelector("main.main"), "::after"), o = getComputedStyle(document.querySelector("#wsOtherPane"), "::after");
		return { border: a.content !== "none" && a.borderTopWidth !== "0px", overlay: o.content !== "none" && o.opacity === "1" && /(0, 0, 0, 0\.25|0 0 0 \/ 0\.25)\)$/.test(o.backgroundColor), bg: o.backgroundColor, pe: o.pointerEvents };
	});
	assert.equal(split.border, false, "no border on the focused pane");
	assert.equal(split.overlay, true, `the other pane has a 25% dark overlay (${split.bg})`);
	assert.equal(split.pe, "none");
	const focusBefore = await page.evaluate(() => JSON.parse(localStorage.phiWs).split.focus);
	await page.locator("#wsOtherPane").click({ position: { x: 200, y: 400 } }); await settle(page);
	assert.notEqual(await page.evaluate(() => JSON.parse(localStorage.phiWs).split.focus), focusBefore, "a click focuses the other pane");
	assert.deepEqual(errors, []);
});

test("Otty look leaves the phone alone (iphone 402): tabs, no picker, 44px rows", async t => {
	const { page, errors } = await rig(t, { width: 402, height: 874, mobile: true });
	const s = await page.evaluate(() => ({
		tabs: getComputedStyle(document.querySelector(".insp-tabs")).display, picker: getComputedStyle(document.querySelector(".insp-pick")).display,
		tabH: document.querySelector(".insp-tabs button").getBoundingClientRect().height,
		rowH: document.querySelector(".insp-row").getBoundingClientRect().height,
		sessionRow: document.querySelector("#sessions .row").getBoundingClientRect().height,
	}));
	assert.equal(s.tabs, "flex"); assert.equal(s.picker, "none");
	assert.ok(s.tabH >= 36, `tab height ${s.tabH}`);
	assert.ok(s.rowH >= 44, `inspector rows keep 44px touch targets (${s.rowH})`);
	assert.ok(s.sessionRow >= 40, `session rows unchanged (${s.sessionRow})`);
	assert.deepEqual(errors, []);
});
