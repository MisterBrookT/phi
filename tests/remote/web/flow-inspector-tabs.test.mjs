// @area ui-phone @speed pr
// brook 2026-12-27 01:05, on a picture of the inspector's "Info" menu: "here should add one + icon, this means add another tab.
// steps is a tab, instead of one in info. files is also a tab. finish these."
// And the bug of 01:02:40 the same night: a page with an old tab list saved its whole list, and the Terminal tab was lost.
// Rules: a change is one action on the hub's list, so an old page never undoes another's; every open page follows without a reload.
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
	const info = [{ name: "Info", icon: "info", sections: ["info", "helpers", "cron", "todo"] }], mac = device === "monitor";
	setInspTabs([["Files", "files"]], info);
	const { page, errors } = await open(t, device);
	// A plugin's section comes by itself, with the icon it gives.
	await page.evaluate(() => { const d = document.createElement("div"); d.textContent = "drawn"; inspSection("canvas", "Canvas", "inspCanvas", d, "palette"); $("inspCanvas").hidden = false; ws.toggleInspector(true); });
	const press = l => mac ? l.click() : l.tap(), plus = page.locator(mac ? ".insp-head [data-insp-add]" : ".insp-tabs [data-insp-add]"), items = page.locator(".insp-add [data-insp-new]");
	if (mac) {
		await page.click(".insp-pick");
		assert.ok(await page.evaluate(() => { const l = [...document.querySelectorAll(".insp-tabs [data-insp-tab],.insp-tabs [data-insp-add]")].map(b => b.getBoundingClientRect().top); return l.at(-1) > l.at(-2); }), "+ is the menu's last row");
		await page.click(".insp-tabs [data-insp-add]"); await items.first().waitFor(); assert.ok(await page.locator(".insp-tabs").isHidden());
		await page.keyboard.press("Escape"); assert.ok(await items.first().isHidden());
	} else {
		const [last, add] = await page.evaluate(() => ['[data-insp-tab="files"]', "[data-insp-add]"].map(q => { const r = document.querySelector(".insp-tabs " + q).getBoundingClientRect(); return { x: r.right, y: r.top, w: r.width, h: r.height, l: r.left }; }));
		assert.ok(add.l >= last.x && add.y === last.y && add.w >= 36 && add.h >= 36, "+ ends the tab row");
	}
	await press(plus);
	assert.deepEqual(await items.allTextContents(), ["Helpers", "Jobs", "Outputs", "Todo", "Board", "Terminal", "Steps", "Canvas"].filter(n => n), "all but Info and Files");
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

test("iPhone 402: with every section open the tabs go on in a second line and the + is still in reach", async t => {
	setInspTabs(["helpers", "cron", "outputs", "todo", "files", "board", "terminal", "steps"].map(k => [k[0].toUpperCase() + k.slice(1), k]));
	const { page, errors } = await open(t, "iPhone");
	await page.evaluate(() => ws.toggleInspector(true));
	const b = await page.locator(".insp-tabs [data-insp-add]").boundingBox();
	assert.ok(b.x + b.width <= 402, `the + ends at ${b.x + b.width}`);
	await page.locator(".insp-tabs [data-insp-add]").tap();
	assert.match(await page.innerText(".insp-add"), /Everything has a tab/);
	await shot(page, "full-402");
	assert.deepEqual(errors, []);
});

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
