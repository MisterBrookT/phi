// @area relay/pins @speed pr
// brook 2026-12-27: "there should be a config that make it look like pi roam ... check the code, use that. everything toggled into,
// only show the output, instead of stdout everything." Roam's rules: apps/roam/plugins/transcript (README "Detail level").
// Rule: the setting "Density" alone decides the chat, on every open page at once. verbose, the default: every step in place with its
// output. precise: the steps between two texts are one line (Roam's Standard).
// In precise no step's output is in the chat; questions and pictures stay; a run with a failure nothing repaired later in the
// turn has one red line. A click opens the run in the Steps tab, where each step is closed until it is clicked.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "s-")));
process.env.PHI_HOME = join(dir, "p"); process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { inspectorHub } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const { settingsHub } = await import("../../../plugins/remote/hub/settings-routes.ts");
test.beforeEach(() => setDensity("precise"));
const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
useBrowser(process.env.PHI_TEST_BROWSER);
let hub, base, beat;
const step = (id, name, label, more = {}) => ({ id, name, label, call: `${name} ${label}`, input: `in of ${id}`, preview: `out of ${id}`, output: `out of ${id}`, ms: 1000, ...more });
const first = [
	{ id: "u1", role: "user", text: "first ask" },
	{ id: "a1", role: "assistant", text: "", tools: [step("t1", "read", "~/w/one.ts", { preview: "short of t1", output: `out of t1 ${"x".repeat(900)} end of t1` }), step("t2", "bash", "npm test", { isError: true, preview: "red once", output: "red once" }), step("t3", "edit", "~/w/one.ts", { images: [{ id: "im1", mimeType: "image/png" }] })] },
	{ id: "a2", role: "assistant", text: "a note on the way", tools: [step("t4", "bash", "npm test")] },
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
const setDensity = density => fetch(`${base}/api/density`, { method: "POST", headers, body: JSON.stringify({ density }) }).then(r => assert.equal(r.status, 200));
const STEPS = [{ name: "Steps", icon: "list", sections: ["steps"] }];

test.before(async () => {
	hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), plugins: [inspectorHub(), settingsHub()] }); base = `http://127.0.0.1:${hub.port}`;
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

const lineTexts = page => page.locator("#messages [data-step-run]:not(.step-bad) > span:first-of-type").allTextContents();
/** What the chat shows, in order: his words, the texts, the lines, red lines, tool blocks, pictures. */
const shape = page => page.evaluate(() => [...$("messages").children].flatMap(el => el.matches(".step-bad") ? ["red"] : el.matches("[data-step-run]") ? ["line"] : el.matches(".tools") ? [...el.querySelectorAll("details.tool")].map(d => "tool " + d.dataset.tool) : el.matches(".tool-images") ? ["picture"] : el.matches(".msg") && !el.hidden ? [el.textContent.trim()] : []));
const noOutput = async page => assert.doesNotMatch(await page.locator("#messages").innerText(), /out of t[1-5]|red once|no rights/, "no step's output is in the chat");

test("verbose, the default: every step is in the chat, no line", async t => {
	await tabs(STEPS); await setDensity("verbose");
	const { page, errors } = await open(t, MONITOR);
	assert.equal(await page.locator("#messages details.tool").count(), 6, "also with a Steps tab: the setting alone decides");
	assert.equal(await page.locator("#messages [data-step-run]").count(), 0);
	assert.deepEqual(errors, []);
});

test("precise: what stays in the chat", async t => {
	await tabs(STEPS);
	const { page, errors } = await open(t, MONITOR);
	await page.locator("[data-step-run]").first().waitFor();
	assert.deepEqual(await shape(page), ["first ask", "line", "picture", "a note on the way", "line", "first answer", "second ask", "line", "red", "tool t6", "second answer"], "the failed npm test was repaired by a later one; npm publish was not");
	await noOutput(page);
	assert.equal((await lineTexts(page))[0], "Read 1 file, ran 1 command, made 1 edit");
	const failed = page.locator(".step-run small .failed"), color = l => l.evaluate(el => getComputedStyle(el).color);
	assert.deepEqual(await failed.allInnerTexts(), ["1 failed"], "a failure is said once: the run with the red line has no count");
	assert.doesNotMatch(await page.locator("#messages").innerText(), /\d steps?/);
	assert.equal(await color(failed.first()), await color(page.locator(".step-run small").first()), "the count is grey: red is only the line of a failure nothing repaired");
	const red = page.locator(".step-bad"); assert.equal(await red.count(), 1);
	assert.match(await red.innerText(), /^npm publish\s+failed$/);
	assert.deepEqual(errors, []);
});

test("a change on one page shows at once on the other, without a reload, and keeps what is read in place", async t => {
	await setDensity("verbose");
	const a = await open(t, MONITOR), b = await open(t, { width: 402, height: 420 });
	await b.page.evaluate(() => { window.same = 1; setFollow(false); const el = document.querySelector('[data-key="a3"]'); $("chat").scrollTop += el.getBoundingClientRect().top - 20; });
	const top = () => b.page.locator('[data-key="a3"]').evaluate(el => el.getBoundingClientRect().top), was = await top();
	await a.page.click("#appearanceButton");
	assert.equal(await a.page.locator("select[data-density]").inputValue(), "verbose");
	assert.deepEqual(await a.page.locator("select[data-density] option").allTextContents(), ["Precise", "Verbose"]);
	await a.page.selectOption("select[data-density]", "precise");
	await b.page.locator("#messages [data-step-run]").first().waitFor();
	assert.equal(await b.page.evaluate(() => window.same), 1, "no reload");
	assert.ok(Math.abs(await top() - was) < 60, `the text being read stays (${was} -> ${await top()})`);
	await b.page.evaluate(() => { setDensity("verbose"); });
	await a.page.waitForFunction(() => document.querySelector("select[data-density]").value === "verbose");
	assert.deepEqual([...a.errors, ...b.errors], []);
});

test("the command palette has both densities", async t => {
	const { page } = await open(t, MONITOR);
	await page.keyboard.press("Meta+Shift+KeyP");
	await page.waitForFunction(() => paletteOpenNow());
	await page.keyboard.type("density: verbose"); await page.keyboard.press("Enter");
	await page.locator('#messages details.tool[data-tool="t1"]').waitFor();
	assert.equal(await page.evaluate(() => density), "verbose");
});

for (const [device, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", MONITOR]]) {
	test(`${device}: a click opens that run; its steps are closed, a click shows input and output`, async t => {
		await tabs(STEPS);
		const { page, errors } = await open(t, viewport), lines = page.locator("#messages [data-step-run]:not(.step-bad)");
		await lines.nth(2).waitFor();
		assert.ok((await lines.first().boundingBox()).height < 60, "one line");
		const at = () => page.evaluate(() => $("chat").scrollTop);
		await page.evaluate(() => { setFollow(false); $("chat").scrollTop = 10; });
		const was = await at();
		await lines.first().click();
		await page.locator('#inspSteps [data-step="t1"]').waitFor();
		assert.deepEqual(await labels(page), ["t1", "t2", "t3"]);
		assert.equal(await page.locator("#inspSteps pre").count(), 0, "every step is closed, the failed one too");
		assert.match(await page.locator('#inspSteps [data-step="t2"]').innerText(), /npm test[\s\S]*failed[\s\S]*1\.0s/);
		await page.locator('#inspSteps [data-step="t1"]').click();
		await page.locator("#inspSteps pre", { hasText: "end of t1" }).waitFor();
		assert.match(await page.locator("#inspSteps").innerText(), /in of t1/);
		assert.equal(await lines.first().getAttribute("aria-pressed"), "true");
		const box = await page.locator("#inspector").boundingBox();
		assert.ok(box.x >= 0 && box.x + box.width <= viewport.width + 1, "the pane is on the screen");
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing scrolls sideways");
		if (viewport.width < 1000) {
			assert.equal(await at(), was, "the chat did not move under the pane");
			await page.touchscreen.tap(20, 120);
			await page.locator("#inspector").waitFor({ state: "hidden" });
			await lines.last().tap();
			await page.locator('#inspSteps [data-step="t5"]').waitFor();
			assert.deepEqual(await labels(page), ["t5"]);
		}
		assert.deepEqual(errors, []);
	});
}

test("the red line opens the failed step itself", async t => {
	await tabs(STEPS);
	const { page } = await open(t, MONITOR);
	await page.locator(".step-bad").click();
	await page.locator("#inspSteps pre", { hasText: "no rights" }).waitFor();
	assert.equal(await page.locator('#inspSteps [data-step="t5"]').getAttribute("aria-expanded"), "true");
});

test("a click adds the Steps tab when it is missing (inspAddTab), and says so when that fails", async t => {
	await tabs([]);
	const { page } = await open(t, MONITOR);
	await page.evaluate(tab => { window.asked = []; window.inspAddTab = async key => { asked.push(key); inspApply([...inspCfg, tab]); inspGo({ type: "open", tab: inspTabOf("steps") }); }; }, STEPS[0]);
	await page.locator("[data-step-run]").first().click();
	await page.locator('#inspSteps [data-step="t1"]').waitFor();
	assert.deepEqual(await page.evaluate(() => asked), ["steps"]);
	await page.evaluate(() => { window.inspAddTab = () => Promise.reject(Error("no tab today")); });
	await page.locator("[data-step-run]").first().click();
	await page.getByText("no tab today").waitFor();
});

test("the other half of a split and a helper's tab follow the setting, and their lines open too", async t => {
	await tabs(STEPS);
	const { page } = await open(t, MONITOR);
	await page.evaluate(() => wsSplit());
	await page.locator("#wsOtherPane [data-step-run]").first().waitFor();
	assert.equal(await page.locator("#wsOtherPane details.tool").count(), 1, "only the question");
	await page.locator("#wsOtherPane [data-step-run]").first().click();
	await page.locator('#inspSteps [data-step="t1"]').waitFor();
	await page.route(/\/helper/, r => r.fulfill({ json: { agent: "worker", running: false, messages: [{ id: "h1", role: "assistant", text: "", tools: [{ id: "ht", name: "read", label: "h.ts", input: "helper in", output: "helper out", preview: "x" }] }] } }));
	await page.evaluate(() => ws.open("helper", "h", "worker"));
	await page.locator("#wsPane [data-step-run]").click();
	await page.locator('#inspSteps [data-step="ht"]').click();
	await page.locator("#inspSteps pre", { hasText: "helper out" }).waitFor();
	await setDensity("verbose");
	await page.locator('#wsPane details.tool[data-tool="ht"]').waitFor();
});

test("only the same call repairs a failure, in this turn: a long command with another end or a later turn does not", async t => {
	const { page } = await open(t, MONITOR), long = "x".repeat(120);
	const kept = await page.evaluate(long => { const s = (id, call, isError) => ({ id, name: "bash", label: long, call, isError, output: "o", preview: "o" }), m = (id, ...tools) => ({ id, role: "assistant", text: "t" + id, tools });
		const list = [m("1", s("p", long + "one", true)), m("2", s("q", long + "two", false), s("r", long + "three", true)), m("3", s("v", long + "three", false)), { id: "u", role: "user", text: "u" }, m("4", s("w", long + "one", false))];
		const el = document.createElement("div"); el.innerHTML = transcript(list); return [...el.querySelectorAll(".step-bad")].map(d => d.dataset.stepOpen); }, long);
	assert.deepEqual(kept, ["p"]);
});

test("several failures nothing repaired are one red line with the count", async t => {
	const { page } = await open(t, MONITOR);
	const red = await page.evaluate(() => { const s = id => ({ id, name: "bash", label: "make " + id, isError: true, output: "o" }), el = document.createElement("div"); el.innerHTML = transcript([{ id: "1", role: "assistant", text: "", tools: [s("a"), s("b"), s("c")] }]); return [...el.querySelectorAll(".step-bad")].map(x => x.textContent); });
	assert.equal(red.length, 1); assert.match(red[0], /^make c\s*failed, and 2 more$/);
});

test("while it works the line says what it does now, then sums up; the open pane follows; another session shows only its own", async t => {
	await tabs([]); await fetch(`${base}/api/inspector`, { method: "POST", headers, body: JSON.stringify({ tabs: STEPS }) });
	const { page, errors } = await open(t, MONITOR);
	await page.locator('#inspSteps [data-step="t5"]').waitFor();
	const was = chats.A, busy = on => fetch(`${base}/agent/A`, { method: "PUT", headers, body: JSON.stringify({ name: "alpha", pid: pis.A.pid, named: true, cwd: dir, busy: on, messages: chats.A }) });
	clearInterval(beat); t.after(async () => { chats.A = was; await send("A"); beat = setInterval(() => { for (const id of ["A", "B"]) void send(id).catch(() => {}); }, 3000); });
	const c1 = tools => ({ id: "c1", role: "assistant", text: "", timestamp: Date.now(), tools }), live = step("t7", "read", "live.ts", { output: undefined, preview: undefined, ms: undefined, startedAt: Date.now() });
	chats.A = [...was, { id: "u3", role: "user", text: "third ask" }, c1([live])]; await busy(true);
	const line = page.locator("#messages [data-step-run]:not(.step-bad)").last();
	await line.filter({ hasText: "Reading live.ts" }).waitFor();
	assert.ok(await line.evaluate(el => el.classList.contains("live")));
	await page.locator('#inspSteps [data-step="t7"]').waitFor();
	assert.deepEqual(await labels(page), ["t7"], "the pane follows the newest run");
	chats.A = [...chats.A.slice(0, -1), c1([step("t7", "read", "live.ts"), step("t8", "bash", "make", { isError: true })])]; await busy(true);
	await line.filter({ hasText: "Ran make" }).waitFor();
	assert.equal(await page.locator(".step-bad").count(), 1, "a run still going on may repair it: no red line yet");
	await busy(false);
	await line.filter({ hasText: "Read 1 file, ran 1 command" }).waitFor();
	assert.equal(await page.locator(".step-bad").count(), 2);
	let answer; const held = new Promise(r => { answer = r; });
	await page.route(u => u.pathname.endsWith("/sessions/B"), async r => { await held; await r.continue(); });
	await page.evaluate(() => { void open("B"); });
	assert.ok(await page.locator("#inspSteps").isHidden(), "the last session's steps go before the next one answers");
	answer();
	await page.locator('#inspSteps [data-step="t9"]').waitFor();
	assert.deepEqual(errors, []);
});

test("an opened step shows its input as a person reads it, JSON only for a tool without a known shape", async t => {
	const { page } = await open(t, MONITOR);
	const read = (name, input, raw) => page.evaluate(([name, s]) => { const d = document.createElement("div"); d.innerHTML = stepInput(name, s); return d.textContent; }, [name, raw ?? JSON.stringify(input, null, 2)]);
	assert.equal(await read("bash", { command: "echo \"<b>\"\nls", timeout: 5 }), 'echo "<b>"\nls');
	assert.equal(await read("read", { path: "src/a.ts" }), "src/a.ts");
	assert.equal(await read("read", { path: "src/a.ts", offset: 10, limit: 5 }), "src/a.ts  lines 10-14");
	assert.equal(await read("write", { path: "a.ts", content: "one\ntwo" }), "a.ts\n+ one\n+ two");
	assert.equal(await read("edit", { path: "a.ts", edits: [{ oldText: "x\ny", newText: "z" }, { oldText: "gone", newText: "" }] }), "a.ts\n- x\n- y\n+ z\n\n- gone");
	assert.equal(await read("grep", { pattern: "foo", path: "src" }), "foo\nsrc");
	const cut = `${JSON.stringify({ path: "a.ts", content: "one\ntwo\nthree" }).slice(0, -4)}\n… truncated`;
	assert.equal(await read("write", 0, cut), "a.ts\n+ one\n+ two\n+ thr…", "a long input is cut on its way here");
	assert.equal(await read("write", 0, '{"path":"a.ts","content":"one\\\n… truncated'), "a.ts\n+ one…");
	assert.match(await read("other", { a: 1 }), /^\{\s+"a": 1/);
	assert.equal(await read("bash", 0, "in of t1"), "in of t1", "text that is no JSON stays as it is");
});
