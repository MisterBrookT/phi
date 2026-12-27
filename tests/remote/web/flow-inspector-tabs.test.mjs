// @area ui-phone @speed pr
// brook 2026-12-27 01:05, on a picture of the inspector's "Info" menu: "here should add one + icon, this means add another tab.
// steps is a tab, instead of one in info. files is also a tab. finish these."
// And the bug of 01:02:40 the same night: a page with an old tab list saved its whole list, and the Terminal tab was lost.
// Rules: a change is one action on the hub's list, so an old page never undoes another's; every open page follows without a reload.
// tools 2026-12-27: on the Mac the + is only beside the picker; the list's order is Steps, Terminal, Canvas, Files, Feed, Todo, Jobs,
// Helpers, Outputs, Board, then others; a tab row too long for the screen scrolls and the + stays at its right.
// The + lists what has no tab of its own; a tap adds it as its own tab and shows it, never inside Info. x (mouse) or a hold (touch)
// closes a tab; Info stays.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { setInspTabs } from "../../helpers/insp-tabs.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "n-")));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { inspectorHub } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const token = "n".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
useBrowser(process.env.PHI_TEST_BROWSER);
let hub, base, beat;
const step = (id, name, label) => ({ id, name, label, input: "", preview: "ok", output: "ok", ms: 400 });
const messages = [
	{ id: "u1", role: "user", text: "Let a tab be added with a +" },
	{ id: "a1", role: "assistant", text: "", tools: [step("s1", "read", "~/w/inspector.ts"), step("s2", "edit", "~/w/inspector.ts"), step("s3", "bash", "npm test")] },
	{ id: "b1", role: "assistant", text: "The + is at the end of the tabs. It lists what is not open yet." },
];
test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), plugins: [inspectorHub()] }); base = `http://127.0.0.1:${hub.port}`;
	const send = () => fetch(`${base}/agent/A`, { method: "PUT", headers, body: JSON.stringify({ name: "inspector", pid: process.pid, named: true, cwd: dir, busy: false, messages }) });
	await send(); beat = setInterval(() => void send().catch(() => {}), 3000);
});
test.after(async () => { clearInterval(beat); await hub?.close(); });

const DEVICES = { iPhone: { width: 402, height: 874 }, iPad: { width: 1180, height: 820 }, monitor: { width: 1920, height: 1080 } };
async function open(t, device = "monitor", colorScheme = "light") {
	const viewport = DEVICES[device], page = await newPage(t, { viewport, hasTouch: device !== "monitor", isMobile: device !== "monitor", colorScheme, reducedMotion: "reduce" }), errors = [];
	page.setDefaultTimeout(8000); page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { localStorage.phiRemoteSession ||= "A"; });
	await page.goto(`${base}/v1/#token=${token}`);
	await page.waitForFunction(() => current?.id === "A" && liveOk);
	const saved0 = (await saved()).map(t => t.name).join();
	await page.waitForFunction(names => inspCfg.map(t => t.name).join() === names, saved0);
	return { page, errors };
}
const saved = async () => (await (await fetch(`${base}/api/inspector`, { headers })).json()).tabs;
const names = page => page.locator("#inspector [data-insp-tab]").allTextContents();
const follows = (page, want) => page.waitForFunction(w => [...document.querySelectorAll("#inspector [data-insp-tab]")].map(b => b.textContent).join() === w, want.join());
const settings = async page => { await page.evaluate(() => showAppearance()); await page.click('[data-set-nav="insp"]'); };
const row = (page, name) => page.locator(`#inspSetRows .insp-set-tab:has(input[value="${name}"])`);
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });

test("a page with an old list: B adds a tab, A changes another: both are kept", async t => {
	setInspTabs([["Files", "files"]]);
	const a = await open(t), b = await open(t);
	// A hears nothing of B's change, as when its stream is asleep.
	await a.page.evaluate(() => { events.close(); });
	await settings(b.page); await b.page.click("#inspSetRows [data-is=add]");
	await row(b.page, "Tab 3").waitFor();
	const end = Date.now() + 5000; while ((await saved()).length < 3 && Date.now() < end) await new Promise(r => setTimeout(r, 20));
	assert.deepEqual((await saved()).map(t => t.name), ["Info", "Files", "Tab 3"]);

	await settings(a.page);
	const sent = a.page.waitForResponse(r => r.url().endsWith("/api/inspector") && r.request().method() === "POST");
	await row(a.page, "Files").locator("input").fill("My files"); await a.page.keyboard.press("Tab"); await sent;
	assert.deepEqual((await saved()).map(t => t.name), ["Info", "My files", "Tab 3"]);
	assert.deepEqual([...a.errors, ...b.errors], []);
});

test("every open page follows without a reload; a name being typed stays; a renamed tab stays shown", async t => {
	setInspTabs([["Files", "files"], ["Steps", "steps"]]);
	const a = await open(t), b = await open(t);
	await a.page.evaluate(() => inspGo({ type: "open", tab: "files" }));
	await settings(a.page);
	const typing = row(a.page, "Steps").locator("input"); await typing.click(); await typing.press("End"); await a.page.keyboard.type(" of P");
	await b.page.evaluate(() => inspAct({ do: "rename", tab: "Files", name: "Docs" }));
	await follows(a.page, ["Info", "Docs", "Steps"]); await row(a.page, "Docs").waitFor();
	await a.page.keyboard.type("i");
	assert.equal(await row(a.page, "Steps").locator("input").inputValue(), "Steps of Pi");
	assert.deepEqual((await saved()).map(t => t.name), ["Info", "Docs", "Steps"], "nothing half typed was saved");
	assert.equal(await a.page.evaluate(() => wsState.inspTab), "docs", "the shown tab is still the shown one");
	await b.page.evaluate(() => inspAct({ do: "remove", tab: "Docs" }));
	await follows(a.page, ["Info", "Steps"]);
	assert.equal(await a.page.evaluate(() => wsState.inspTab), "info", "a closed tab gives way to Info");
	assert.deepEqual([...a.errors, ...b.errors], []);
});

test("inspAddTab: made once, saved, shown, the inspector opened; a late answer never undoes a newer list", async t => {
	setInspTabs([]);
	const { page, errors } = await open(t);
	await page.evaluate(() => ws.toggleInspector(false));
	await page.evaluate(() => inspAddTab("steps"));
	await page.locator('#inspSteps [data-step="s2"]').waitFor();
	assert.equal(await page.evaluate(() => wsState.inspTab), "steps");
	await page.evaluate(async () => { ws.toggleInspector(false); await inspAddTab("steps"); });
	assert.ok(await page.locator("#inspSteps").isVisible(), "the second call only shows it");
	assert.deepEqual((await saved()).map(t => [t.name, t.sections]), [["Info", ["info"]], ["Steps", ["steps"]]]);
	await page.evaluate(() => inspTake({ rev: inspRev - 1, tabs: [{ name: "Old", icon: "list", sections: [] }] }));
	assert.deepEqual(await names(page), ["Info", "Steps"]);
	assert.deepEqual(errors, []);
});

for (const device of Object.keys(DEVICES)) test(`${device} ${DEVICES[device].width}: + adds a tab and shows it, then it is closed where it is`, async t => {
	// Several sections in one tab, as in configs until now: loads unchanged, and what Info lists can still get a tab of its own.
	const info = [{ name: "Info", icon: "info", sections: ["info", "helpers", "cron", "todo"] }], mac = device !== "iPhone"; // wide: the tabs are in the picker's list, each with its x
	setInspTabs([["Files", "files"]], info);
	const { page, errors } = await open(t, device);
	// A plugin's section comes by itself, with the icon it gives.
	await page.evaluate(() => { const d = document.createElement("div"); d.textContent = "drawn"; inspSection("notes", "Notes", "inspNotes", document.createElement("div"), "globe"); inspSection("canvas", "Canvas", "inspCanvas", d); $("inspCanvas").hidden = false; ws.toggleInspector(true); });
	const press = l => device === "monitor" ? l.click() : l.tap(), plus = page.locator("[data-insp-add]"), items = page.locator(".insp-add [data-insp-new]");
	if (mac) {
		await page.click(".insp-pick"); assert.ok(await page.locator('[data-insp-close="files"]').isVisible(), "x in the row");
		await page.hover('[data-insp-close="files"]'); await shot(page, `close-${DEVICES[device].width}`);
		await press(plus); assert.ok(await page.locator(".insp-tabs").isHidden(), "one menu at a time");
		await page.keyboard.press("Escape"); assert.ok(await items.first().isHidden());
	} else {
		const [last, add] = await page.evaluate(() => ['[data-insp-tab="files"]', "[data-insp-add]"].map(q => { const r = document.querySelector("#inspector " + q).getBoundingClientRect(); return { x: r.right, y: r.top, w: r.width, h: r.height, l: r.left }; }));
		assert.ok(add.l >= last.x && Math.abs(add.y - last.y) < 1 && add.w >= 36 && add.h >= 36, "+ ends the tab row");
	}
	await press(plus);
	assert.deepEqual(await items.allTextContents(), ["Steps", "Terminal", "Canvas", "Todo", "Jobs", "Helpers", "Outputs", "Board", "Notes"], "all but Info and Files, in brook's order");
	const icons = await items.evaluateAll(l => l.map(b => b.querySelector("svg").innerHTML));
	assert.equal(new Set(icons).size, icons.length, "each has its own icon"); assert.ok(icons.every(Boolean));
	const box = await page.locator(".insp-add").boundingBox(), panel = await page.locator("#inspector").boundingBox();
	assert.ok(box.x >= panel.x && box.x + box.width <= panel.x + panel.width && box.y + box.height <= DEVICES[device].height, "the menu fits");
	await shot(page, `menu-${DEVICES[device].width}`);
	await press(items.filter({ hasText: "Canvas" }));
	await page.locator("#inspCanvas").waitFor();
	assert.deepEqual((await saved()).at(-1), { name: "Canvas", icon: "palette", sections: ["canvas"] });
	assert.deepEqual((await saved())[0], info[0], "Info is as it was");
	await press(plus); await press(items.filter({ hasText: "Jobs" })); await follows(page, ["Info", "Files", "Canvas", "Jobs"]);
	assert.equal(await page.evaluate(() => inspTabOf("cron")), "jobs", "its own tab comes before Info");

	const close = async id => {
		if (mac) { if (!await page.locator(".insp-tabs").isVisible()) await page.click(".insp-pick"); return page.click(`[data-insp-close="${id}"]`); }
		const b = await page.locator(`[data-insp-tab="${id}"]`).boundingBox(), cdp = await page.context().newCDPSession(page);
		await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
		await page.waitForTimeout(800); // a hold is a time: 550 ms
		await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await cdp.detach();
	};
	await close("canvas"); await follows(page, ["Info", "Files", "Jobs"]);
	assert.equal(await page.evaluate(() => wsState.inspTab), "jobs", "another tab closed: the shown one stays");
	await close("jobs"); await follows(page, ["Info", "Files"]);
	assert.equal(await page.evaluate(() => wsState.inspTab), "info");
	if (mac) assert.equal(await page.locator('[data-insp-close="info"]').count(), 0); else { await close("info"); }
	assert.deepEqual((await saved()).map(t => t.name), ["Info", "Files"], "Info stays");
	assert.deepEqual(errors, []);
});

const SIX = [["Files", "files"], ["Feed", "feed"], ["Steps", "steps"], ["Terminal", "terminal"], ["Canvas", "canvas"]];
for (const device of ["iPhone"]) test(`${device} ${DEVICES[device].width}: six tabs: the row scrolls, the + stays at its right with its list under it`, async t => {
	setInspTabs(SIX);
	const { page, errors } = await open(t, device), plus = page.locator("[data-insp-add]"), left = () => page.evaluate(() => document.querySelector(".insp-tabs").scrollLeft);
	const inside = async () => { const p = await plus.boundingBox(), i = await page.locator("#inspector").boundingBox(); assert.ok(p.x + p.width <= i.x + i.width && p.x > i.x + i.width - 70, `the + is at ${p.x}`); return p; };
	await page.evaluate(() => { for (const [k, n] of [["feed", "Feed"], ["canvas", "Canvas"]]) inspSection(k, n, "insp" + n, document.createElement("div")); ws.toggleInspector(true); });
	const at = await inside(); assert.equal(await left(), 0);
	assert.ok(await page.evaluate(() => { const r = document.querySelector(".insp-tabs"); return r.scrollWidth > r.clientWidth; }), "six do not fit");
	const cdp = await page.context().newCDPSession(page), y = at.y + at.height / 2, touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
	const drag = async (dx, dy) => { const x = at.x - 100; await touch("touchStart", [{ x, y }]); for (let i = 1; i <= 8; i++) await touch("touchMove", [{ x: x + dx * i / 8, y: y + dy * i / 8 }]); await touch("touchEnd", []); };
	const scrolled = async (f, was) => page.waitForFunction(f, was, { timeout: 3000 });
	await drag(-90, 2); await scrolled(() => document.querySelector(".insp-tabs").scrollLeft > 9);
	await inside();
	const was = await left(); await drag(90, 2); await scrolled(was => document.querySelector(".insp-tabs").scrollLeft < was - 5, was);
	assert.ok(await page.locator("#inspector").isVisible(), "a finger to the right on the row scrolls it, it does not close the inspector");
	// The finger's push still rolls the row for some 0.3 s, and would carry it away from the tab again (CI 12-27). A tap, the way brook opens a tab, stops it first.
	await page.evaluate(async () => { const r = document.querySelector(".insp-tabs"); for (let same = 0, at = -1; same < 15; await new Promise(requestAnimationFrame)) { same = r.scrollLeft === at ? same + 1 : 0; at = r.scrollLeft; } });
	await page.evaluate(() => inspGo({ type: "open", tab: "canvas" }));
	const c = await page.locator('[data-insp-tab="canvas"]').boundingBox();
	assert.ok(c.x + c.width <= at.x + 1, "the shown tab comes into sight");
	await plus.tap();
	const l = await page.locator(".insp-add").boundingBox(), p = await inside();
	assert.ok(l.y >= p.y + p.height && l.y < p.y + p.height + 12, "under the +"); assert.ok(l.x <= p.x + p.width && l.x + l.width >= p.x, "at the +");
	assert.ok(l.x >= 0 && l.x + l.width <= DEVICES[device].width && l.y + l.height <= DEVICES[device].height, "inside the screen");
	await shot(page, `six-${DEVICES[device].width}`);
	await page.keyboard.press("Escape");
	if (device === "iPhone") { await drag(2, 330); await page.locator("#inspector").waitFor({ state: "hidden" }); }
	assert.deepEqual(errors, []);
});

for (const device of ["iPad", "monitor"]) test(`${device} ${DEVICES[device].width}: six tabs: all in the picker's list, inside the panel`, async t => {
	setInspTabs(SIX);
	const { page, errors } = await open(t, device);
	await page.evaluate(() => { for (const [k, n] of [["feed", "Feed"], ["canvas", "Canvas"]]) inspSection(k, n, "insp" + n, document.createElement("div")); ws.toggleInspector(true); });
	await page.click(".insp-pick");
	assert.equal(await page.locator("[data-insp-tab]:visible").count(), 6);
	assert.ok(await page.evaluate(() => { const l = document.querySelector(".insp-tabs").getBoundingClientRect(), p = $("inspector").getBoundingClientRect(); return l.left >= p.left && l.right <= p.right && l.bottom <= p.bottom && $("inspector").scrollWidth <= $("inspector").clientWidth; }));
	await page.click('[data-insp-tab="canvas"]'); await page.waitForFunction(() => wsState.inspTab === "canvas");
	assert.deepEqual(errors, []);
});

// brook 2026-12-13: "Settings page: an 'Inspector' block listing tabs; per tab the known sections with checkboxes and up/down,
// add/rename/remove tab."
test("Settings: every change is one action; Info cannot be removed; a refusal is said there", async t => {
	setInspTabs([["Files", "files"]], [{ name: "Info", icon: "info", sections: ["info", "helpers", "cron", "todo"] }]);
	const { page, errors } = await open(t), sent = [];
	page.on("request", r => { if (r.method() === "POST" && r.url().endsWith("/api/inspector")) sent.push(r.postDataJSON()); });
	await settings(page);
	const act = async (f, name) => { const r = page.waitForResponse(r => r.url().endsWith("/api/inspector")); await f(); await r; if (name) await row(page, name).waitFor(); };
	const sec = k => page.locator(`#inspSetRows .insp-set-sec[data-tab="Info"][data-k="${k}"]`);
	await act(() => sec("cron").locator('[data-is="up"]').click());
	assert.deepEqual((await saved())[0].sections, ["info", "cron", "helpers", "todo"]);
	await act(() => sec("todo").locator('[data-is="on"]').click());
	assert.deepEqual((await saved())[0].sections, ["info", "cron", "helpers"]);
	await act(() => page.click('#inspSetRows [data-is="add"]'), "Tab 3");
	await act(async () => { await row(page, "Tab 3").locator("input").fill("Run"); await page.keyboard.press("Tab"); }, "Run");
	await act(() => row(page, "Run").locator('[data-is="up"]').click());
	assert.deepEqual((await saved()).map(t => t.name), ["Info", "Run", "Files"]);
	await act(async () => { await row(page, "Run").locator("input").fill("files"); await page.keyboard.press("Tab"); });
	await page.locator("#inspSetRows [role=status]", { hasText: "already a tab" }).waitFor();
	assert.ok(await row(page, "Info").locator('[data-is="del"]').isDisabled());
	await act(() => row(page, "Files").locator('[data-is="del"]').click());
	await follows(page, ["Info", "Run"]);
	assert.ok(sent.length === 7 && sent.every(a => a.do && !("tabs" in a)), JSON.stringify(sent));
	assert.deepEqual(errors, []);
});
