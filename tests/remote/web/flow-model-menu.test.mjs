// @area ui-phone @speed pr
// brook 2026-12-28 (one short model menu): "the same everywhere a model is chosen ... Auto first, then the models of brook's own list,
// then those used lately. At most about 8 rows in all, no doubles. The chosen model is always among them, with the check. All other
// models only through search in the same menu."
// Rules, at iPhone 402, iPad 1180 and monitor 1920, with 480 models: the new chat and an open session show the same short list; the
// search finds the rest by name and id with the provider beside it; a pick works in both and is shown and remembered; the thinking
// levels are in the open session's menu without scrolling; by touch the search has no cursor until he taps it; a working session keeps
// its model and says why; a session or a hub from before this still gives Auto, the scope and what was used lately.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { fakeModelRoles } from "../../helpers/fake-model-roles.mjs";
import { modelRolesHub } from "../../../plugins/remote/hub/model-roles.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const dir = mkdtempSync(join(tmpdir(), "mm-")), token = "m".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
fakeModelRoles(dir); // worker: Opus 5.5, Astra, Neon (not signed in, so no session lists it)
useBrowser();
test.after(() => rmSync(dir, { recursive: true, force: true }));
test.beforeEach(() => { process.env.PHI_PACKAGES = dir; });

const AUTO = { id: "phi-auto/auto", name: "Auto: Claude Opus 5.5" }, OPUS = { id: "phi-anthropic/claude-opus-5-5", name: "Claude Opus 5.5" }, ASTRA = { id: "phi-codex/gpt-6.3-astra", name: "GPT 6.3 Astra" };
const SCOPED = { id: "phi-codex/gpt-6.2-sol", name: "GPT 6.2 Sol" }, TWIN = { id: "openrouter/anthropic/claude-opus-5.5", name: "Claude Opus 5.5" }, FAR = { id: "openrouter/zeta/far-model-9", name: "Zeta Far 9" };
const MODELS = [AUTO, ...Array.from({ length: 474 }, (_, i) => ({ id: `openrouter/lab/model-${i}`, name: `Lab Model ${i}` })), TWIN, OPUS, SCOPED, ASTRA, FAR];
const layouts = [["iPhone", { width: 402, height: 874 }, true], ["iPad", { width: 1180, height: 820 }, true], ["monitor", { width: 1920, height: 1080 }, false]];

async function rig(t, [, viewport, touch], { plugins = [modelRolesHub({ freshMs: 1 })], ...more } = {}) {
	const hub = await startRemoteHub({ token, port: 0, transports: [], plugins }); t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	let state = { name: "s1", cwd: "/tmp", busy: false, model: OPUS, selectedModel: OPUS.id, models: MODELS, scopedModels: [AUTO, SCOPED, OPUS], thinking: "low", thinkingLevels: ["off", "minimal", "low", "medium", "high", "xhigh", "max"], messages: [{ id: "u", role: "user", text: "old words" }], footer: { right: "claude-opus-5-5 low" }, ...more };
	const put = (b = {}) => { state = { ...state, ...b }; return fetch(`${base}/agent/s1`, { method: "PUT", headers, body: JSON.stringify(state) }); };
	await put();
	const page = await newPage(t, { viewport, hasTouch: touch, isMobile: touch }), errors = []; page.on("pageerror", e => errors.push(e.stack));
	page.setDefaultTimeout(8000); await page.goto(`${base}/#token=${token}`); await page.getByText("old words").waitFor({ state: "attached" });
	const press = q => touch ? page.locator(q).tap() : page.locator(q).click(), menu = page.locator("#ncMenu"), rows = page.locator("#ncMenu [data-act=model]");
	const ids = () => rows.evaluateAll(l => l.map(b => b.dataset.v)), chosen = () => page.locator("#ncMenu [data-act=model][data-on]").evaluateAll(l => l.map(b => b.dataset.v));
	const own = () => page.waitForFunction(id => [...document.querySelectorAll("#ncMenu [data-act=model]")].some(b => b.dataset.v === id), ASTRA.id);
	const asked = async () => { for (let i = 0; i < 100; i++) { const r = await (await fetch(`${base}/agent/s1/next?wait=0`, { headers })).json(); if (r.prompts?.length) return r.prompts; await new Promise(ok => setTimeout(ok, 30)); } };
	const shot = async name => { if (process.env.PHI_SHOTS) { mkdirSync(process.env.PHI_SHOTS, { recursive: true }); await page.screenshot({ path: join(process.env.PHI_SHOTS, `${name}-${viewport.width}.png`) }); } };
	return { page, put, press, menu, rows, ids, chosen, own, asked, errors, shot };
}
const inside = page => page.evaluate(() => { const m = document.getElementById("ncMenu").getBoundingClientRect(); return m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight && [...document.querySelectorAll("#ncMenu .nc-level, #ncMenu .nc-end .nc-row")].every(b => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b || b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }); });

for (const l of layouts) {
	test(`${l[0]}: an open session: the short list, a search for the rest, its levels, and the pick stays in the list`, async t => {
		const r = await rig(t, l), { page } = r, short = [AUTO.id, OPUS.id, ASTRA.id, SCOPED.id];
		await r.press("#piFooter .pf-model"); await r.own();
		assert.deepEqual(await r.ids(), short, "Auto, the roles' models that this Pi has, the scope, no doubles");
		assert.deepEqual(await r.chosen(), [OPUS.id]); assert.equal(await inside(page), true, "all of it on the screen, levels and ways on without scrolling");
		assert.equal(await page.evaluate(() => document.activeElement?.className === "nc-search"), !l[2], "by touch the keyboard waits for a tap on the search");
		await r.shot("open-session");
		await page.locator('#ncMenu [data-act=level][data-v="high"]').click(); assert.deepEqual(await r.asked(), [{ action: "thinking", value: "high" }]);
		await r.put({ thinking: "high" }); await page.locator('#ncMenu [data-act=level][data-v="high"][data-on]').waitFor();
		const find = page.locator("#ncMenu input");
		await find.fill("claude opus 5.5"); assert.deepEqual(await r.ids(), [AUTO.id, OPUS.id, TWIN.id], "his own first");
		assert.deepEqual(await r.rows.locator("small").allTextContents(), ["phi-anthropic", "openrouter"], "the same name, told apart by the provider");
		await r.shot("search");
		await find.fill("lab"); assert.equal((await r.ids()).length, 50); await page.getByText("424 more: type to narrow").waitFor();
		await find.fill("far-model"); assert.deepEqual(await r.ids(), [FAR.id], "by id too");
		await r.rows.first().click(); assert.deepEqual(await r.asked(), [{ action: "model", value: FAR.id }]); assert.equal(await r.menu.isHidden(), true);
		await r.put({ model: FAR, selectedModel: FAR.id }); await page.waitForFunction(id => current.selectedModel === id, FAR.id);
		await r.press("#piFooter .pf-model"); assert.deepEqual(await r.ids(), [...short, FAR.id]); assert.deepEqual(await r.chosen(), [FAR.id]);
		assert.deepEqual(r.errors, []);
	});

	test(`${l[0]}: a new chat: the same short list and search, and the pick starts with it`, async t => {
		const r = await rig(t, l), { page } = r;
		await page.evaluate(() => document.getElementById("newSession").click()); await r.press("[data-nc=model]"); await r.own();
		assert.deepEqual(await r.ids(), [AUTO.id, OPUS.id, ASTRA.id, SCOPED.id]); assert.deepEqual(await r.chosen(), [AUTO.id]); assert.equal(await inside(page), true);
		await r.shot("new-chat");
		await page.locator("#ncMenu input").fill("zeta far"); await r.rows.first().click();
		assert.equal(await page.evaluate(() => newChat.model), FAR.id); assert.match(await page.locator("[data-nc=model]").textContent(), /Zeta Far 9/);
		await r.press("[data-nc=model]"); assert.deepEqual(await r.chosen(), [FAR.id]); assert.equal((await r.ids()).length, 5);
		assert.deepEqual(r.errors, []);
	});
}

test("never more than 8: many used lately give way to the chosen one", async t => {
	const r = await rig(t, layouts[2], { model: FAR, selectedModel: FAR.id }), { page } = r;
	await page.evaluate(() => { localStorage.phiLately = JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8].map(n => "openrouter/lab/model-" + n).concat("gone/model")); });
	await r.press("#piFooter .pf-model"); await r.own();
	const ids = await r.ids(); assert.equal(ids.length, 8); assert.equal(new Set(ids).size, 8); assert.deepEqual(ids.slice(4), ["openrouter/lab/model-1", "openrouter/lab/model-2", "openrouter/lab/model-3", FAR.id]);
});

test("keys alone: open, arrows, Enter, Escape; the cursor is back in the message box", async t => {
	const r = await rig(t, layouts[2]), { page } = r;
	await page.locator("#input").focus(); await page.keyboard.press("Control+l"); await r.own();
	await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); assert.deepEqual(await r.asked(), [{ action: "model", value: ASTRA.id }]);
	assert.equal(await page.evaluate(() => document.activeElement.id), "input");
	await page.keyboard.press("Control+l"); for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
	assert.equal((await r.asked())[0].action, "thinking", "the arrows go on to the levels");
	await page.keyboard.press("Escape"); assert.equal(await r.menu.isHidden(), true); assert.equal(await page.evaluate(() => document.activeElement.id), "input");
});

test("a working session keeps its model and level and says so; it opens again when Pi is done", async t => {
	const r = await rig(t, layouts[0], { busy: true }), { page } = r;
	await r.press("#piFooter .pf-model"); await r.own(); await page.locator("#ncMenu").getByText("Pi is working. Stop it or wait, then try again.").waitFor();
	const sent = []; page.on("request", q => { if (q.url().endsWith("/action")) sent.push(q.url()); });
	await r.rows.first().tap({ force: true }); await page.locator("#ncMenu .nc-level").first().tap({ force: true });
	assert.deepEqual(sent, []); assert.equal(await r.menu.isVisible(), true);
	await r.put({ busy: false }); await page.waitForFunction(() => !document.querySelector("#ncMenu [aria-disabled]"));
	await r.rows.first().tap(); assert.deepEqual(await r.asked(), [{ action: "model", value: AUTO.id }]);
});

test("the session's actions are one step on, and go to the session", async t => {
	const r = await rig(t, layouts[0]), { page } = r;
	await r.press("#piFooter .pf-model"); await r.own(); await page.locator('#ncMenu [data-v="session"]').tap();
	assert.deepEqual(await page.locator("#ncMenu .nc-row span").allTextContents(), ["‹ Model", "Rewind", "Reload Pi", "New chat", "Compact"]);
	await page.locator('#ncMenu [data-v="compact"]').tap(); assert.deepEqual(await r.asked(), [{ action: "compact" }]);
});

test("an older hub and session: no roles, no scope, no models: the menu still works with what there is", async t => {
	process.env.PHI_PACKAGES = "";
	const r = await rig(t, layouts[2], { plugins: [], scopedModels: undefined }), { page } = r;
	await page.evaluate(id => { localStorage.phiLately = JSON.stringify([id]); }, FAR.id);
	await r.press("#piFooter .pf-model"); assert.deepEqual(await r.ids(), [AUTO.id, FAR.id, OPUS.id]);
	assert.equal(await page.locator("#ncMenu [data-act=roles]").count(), 0); await page.keyboard.press("Escape");
	await r.put({ models: undefined, selectedModel: undefined }); await page.waitForFunction(() => !current.models);
	await r.press("#piFooter .pf-model"); assert.deepEqual(await r.ids(), [AUTO.id]); assert.deepEqual(r.errors, []);
});
