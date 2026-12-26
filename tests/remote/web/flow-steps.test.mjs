// @area relay/pins @speed pr
// @passes-on-base 12-26 phone sheet: only the tap that closes the inspector moved up, above the sheet
// brook 2026-12-26 (Phi next): Pi's steps can live in the inspector: one line per run in the chat, a click opens its timeline.
// Rule: off until a tab lists `steps`, and then the chat is as before; on, no step is lost, and a question, a picture and a
// failure nothing repaired stay in the chat; a tap opens that run; live steps follow; other sessions' runs never show.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "s-")));
process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { inspectorHub } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
useBrowser(process.env.PHI_TEST_BROWSER);
let hub, base, beat;
const step = (id, name, label, more = {}) => ({ id, name, label, call: `${name} ${label}`, input: `in of ${id}`, preview: `out of ${id}`, output: `out of ${id}`, ms: 1000, ...more });
const first = [
	{ id: "u1", role: "user", text: "first ask" },
	{ id: "a1", role: "assistant", text: "", tools: [step("t1", "read", "~/w/one.ts", { preview: "short of t1", output: `out of t1 ${"x".repeat(900)} end of t1` }), step("t2", "bash", "npm test", { isError: true, preview: "red once", output: "red once" }), step("t3", "edit", "~/w/one.ts", { images: [{ id: "im1", mimeType: "image/png" }] })] },
	{ id: "a2", role: "assistant", text: "", tools: [step("t4", "bash", "npm test")] },
	{ id: "a3", role: "assistant", text: "first answer" },
];
const second = [
	{ id: "u2", role: "user", text: "second ask" },
	{ id: "b1", role: "assistant", text: "", tools: [step("t5", "bash", "npm publish", { isError: true, preview: "no rights\ncancelled 0", output: "no rights\ncancelled 0" }), step("t6", "question", "Which name?")] },
	{ id: "b2", role: "assistant", text: "second answer" },
];
const chats = { A: [...first, ...second], B: [{ id: "x1", role: "user", text: "chat of beta" }, { id: "x2", role: "assistant", text: "", tools: [step("t9", "grep", "beta only")] }, { id: "x3", role: "assistant", text: "beta answer" }] };
// The hub keeps one session per pid, so each fake session is a process of its own.
const pis = Object.fromEntries(["A", "B"].map(id => [id, spawn("sleep", ["600"], { stdio: "ignore" })]));
const send = id => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name: id === "A" ? "alpha" : "beta", pid: pis[id].pid, named: true, cwd: dir, busy: false, messages: chats[id] }) });
const tabs = extra => fetch(`${base}/api/inspector`, { method: "POST", headers, body: JSON.stringify({ tabs: [{ name: "Info", icon: "info", sections: ["info"] }, ...extra] }) });
const STEPS = [{ name: "Steps", icon: "list", sections: ["steps"] }];

test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), plugins: [inspectorHub()] }); base = `http://127.0.0.1:${hub.port}`;
	for (const id of ["A", "B"]) await send(id);
	beat = setInterval(() => { for (const id of ["A", "B"]) void send(id).catch(() => {}); }, 3000);
});
test.after(async () => { clearInterval(beat); for (const p of Object.values(pis)) p.kill(); await hub?.close(); });
async function open(t, viewport) {
	const page = await newPage(t, { viewport, hasTouch: viewport.width < 1400 }), errors = [];
	page.setDefaultTimeout(10000); page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(() => { if (!localStorage.phiRemoteSession) localStorage.phiRemoteSession = "A"; });
	await page.goto(`${base}/v1/#token=${token}`);
	await page.getByText("second answer").waitFor();
	return { page, errors };
}
const labels = page => page.locator("#inspSteps [data-step]").evaluateAll(bs => bs.map(b => b.dataset.step));
const MONITOR = { width: 1920, height: 1080 };

test("off by default: every step is in the chat, no line, no pane", async t => {
	await tabs([]);
	const { page, errors } = await open(t, MONITOR);
	assert.equal(await page.locator("#messages details.tool").count(), 6);
	assert.equal(await page.locator("[data-step-run]").count(), 0);
	assert.ok(await page.locator("#inspSteps").isHidden());
	assert.deepEqual(errors, []);
});

for (const [device, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", MONITOR]]) {
	test(`${device}: one line per run, a click opens that run`, async t => {
		await tabs(STEPS);
		const { page, errors } = await open(t, viewport);
		const lines = page.locator("[data-step-run]");
		await lines.nth(1).waitFor();
		assert.deepEqual(await lines.locator("span").first().allTextContents(), ["Ran 4 steps: 1 edit, 2 commands, 1 failed"]);
		assert.deepEqual(await page.locator("#messages details.tool").evaluateAll(ds => ds.map(d => d.dataset.tool)), ["t5", "t6"], "the open failure and the question stay, the repaired failure does not");
		assert.equal(await page.locator("#messages [data-image=im1]").count(), 1, "a picture stays");
		const at = () => page.evaluate(() => $("chat").scrollTop);
		await page.evaluate(() => { setFollow(false); $("chat").scrollTop = 40; });
		const was = await at();
		await lines.first().click();
		await page.locator('#inspSteps [data-step="t1"]').waitFor();
		assert.deepEqual(await labels(page), ["t1", "t2", "t3", "t4"]);
		assert.match(await page.locator("#inspSteps").innerText(), /red once/, "a failed step is open");
		await page.locator('#inspSteps [data-step="t1"]').click();
		await page.locator("#inspSteps pre", { hasText: "end of t1" }).waitFor();
		assert.match(await page.locator("#inspSteps").innerText(), /in of t1/);
		assert.equal(await lines.first().getAttribute("aria-pressed"), "true");
		const box = await page.locator("#inspector").boundingBox();
		assert.ok(box.x >= 0 && box.x + box.width <= viewport.width + 1, "the pane is on the screen");
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing scrolls sideways");
		if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `steps-${viewport.width}.png`) });
		await page.evaluate(() => { $("inspector").scrollTop = 0; });
		if (viewport.width < 1000) {
			assert.equal(await at(), was, "the chat did not move under the pane");
			await page.touchscreen.tap(20, 120);
			await page.locator("#inspector").waitFor({ state: "hidden" });
			assert.equal(await at(), was, "nor when it closed");
			await lines.last().tap();
			await page.locator('#inspSteps [data-step="t5"]').waitFor();
			assert.deepEqual(await labels(page), ["t5"]);
		}
		assert.deepEqual(errors, []);
	});
}

test("the other half of a split and a helper's tab keep their steps", async t => {
	await tabs(STEPS);
	const { page } = await open(t, MONITOR);
	await page.locator("#messages [data-step-run]").nth(1).waitFor();
	await page.evaluate(() => wsSplit());
	await page.locator('#wsOtherPane details.tool[data-tool="t1"]').waitFor();
	assert.equal(await page.locator("#wsOtherPane [data-step-run]").count(), 0);
	assert.equal(await page.locator("#messages [data-step-run]").count(), 2);
	await page.route(/\/helper/, r => r.fulfill({ json: { agent: "worker", running: false, messages: [{ id: "h1", role: "assistant", text: "", tools: [{ id: "ht", name: "read", label: "h.ts", output: "x", preview: "x" }] }] } }));
	await page.evaluate(() => ws.open("helper", "h", "worker"));
	await page.locator('#wsPane details.tool[data-tool="ht"]').waitFor();
	assert.equal(await page.locator("#wsPane [data-step-run]").count(), 0);
});

test("only the same call repairs a failure: a long command with another end does not", async t => {
	await tabs(STEPS);
	const { page } = await open(t, MONITOR), long = "x".repeat(120);
	const kept = await page.evaluate(long => { const s = (id, call, isError) => ({ id, name: "bash", label: long, call, isError, output: "o", preview: "o" }), had = current.messages;
		current.messages = [{ id: "z", role: "assistant", text: "", tools: [s("p", long + "one", true), s("q", long + "two", false), s("r", long + "three", true), s("v", long + "three", false)] }];
		const el = document.createElement("div"); el.innerHTML = transcript(current.messages); current.messages = had; return [...el.querySelectorAll("details.tool")].map(d => d.dataset.tool); }, long);
	assert.deepEqual(kept, ["p"]);
});

test("a running step shows in the line and joins the open pane; another session shows only its own", async t => {
	await tabs(STEPS);
	// Steps is the first tab and none was ever picked: its pane is drawn all the same.
	await tabs([]); await fetch(`${base}/api/inspector`, { method: "POST", headers, body: JSON.stringify({ tabs: STEPS }) });
	const { page, errors } = await open(t, MONITOR);
	await page.locator('#inspSteps [data-step="t5"]').waitFor();
	const was = chats.A;
	t.after(async () => { chats.A = was; await send("A"); });
	chats.A = [...was, { id: "u3", role: "user", text: "third ask" }, { id: "c1", role: "assistant", text: "", tools: [step("t7", "read", "live.ts", { output: undefined, preview: undefined, ms: undefined, startedAt: Date.now() })] }];
	await send("A");
	await page.locator("[data-step-run] span", { hasText: "Reading live.ts" }).first().waitFor();
	await page.locator('#inspSteps [data-step="t7"]').waitFor();
	assert.deepEqual(await labels(page), ["t7"], "the pane follows the newest run");
	let answer; const held = new Promise(r => { answer = r; });
	await page.route(u => u.pathname.endsWith("/sessions/B"), async r => { await held; await r.continue(); });
	await page.evaluate(() => { void open("B"); });
	assert.deepEqual(await labels(page).then(async ids => await page.locator("#inspSteps").isVisible() ? ids : []), [], "the last session's steps go before the next one answers");
	answer();
	await page.locator('#inspSteps [data-step="t9"]').waitFor();
	assert.deepEqual(await labels(page), ["t9"]);
	assert.deepEqual(errors, []);
});

test("taking the tab away brings the steps back into the chat", async t => {
	await tabs(STEPS);
	const { page } = await open(t, MONITOR);
	await page.locator("[data-step-run]").first().waitFor();
	await page.evaluate(() => { $("messages").style.paddingTop = "2000px"; toBottom(); inspApply([{ name: "Info", icon: "info", sections: ["info"] }]); });
	await page.locator('#messages details.tool[data-tool="t1"]').waitFor();
	assert.equal(await page.locator("[data-step-run]").count(), 0);
	assert.ok(await page.evaluate(() => atBottom()), "a chat at its end stays there");
});
