// @area relay/pins @speed pr
// @passes-on-base 12-27 words only: the block under the mouse is behind the button and has its own test (flow-steps-steady)
// brook 2026-12-27: "there shouldn't still be 'thinking..' when this style, thinking is just one step", "for style, one source of truth",
// "the steps block should align with the other block on width", "they are just two styles ... same content, just different showing style".
// Rules, on the page: in concise the run's line is the only sign of work. It is one element from the turn's start, says the step or what Pi waits
// for, and becomes the summary in place; nothing above it moves and an answer without steps takes its place. verbose shows the same
// thought and the same wait as Pi's terminal does. Every kind of block has the same edges and text inset.
// tools 2026-12-27, for brook: the steps line and the red line have no box, so their words start and end where an answer's do ("nothing sticks
// out, nothing is indented"); the button itself never gets a colour. The block under the mouse is behind it: flow-steps-steady. verbose ends in Pi's own word, "Working". Only a click selects a line.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setInspTabs } from "../../helpers/insp-tabs.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "run-line-")));
process.env.PHI_HOME = join(dir, "p"); process.env.STATE_EVENTS = join(dir, "events");
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { inspectorHub } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const { settingsHub } = await import("../../../plugins/remote/hub/settings-routes.ts");
const { newPage, useBrowser } = await import("../../helpers/browser.mjs");
useBrowser(process.env.PHI_TEST_BROWSER);
const token = "s".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const pi = spawn("sleep", ["600"], { stdio: "ignore" });
let hub, base;
const now = Date.now(), step = (id, name, label, more = {}) => ({ id, name, label, call: `${name} ${label}`, input: "in", preview: "out", output: "out", ms: 1000, ...more });
const RUNS = { output: undefined, preview: undefined, ms: undefined, startedAt: now };
const before = [
	{ id: "u1", role: "user", text: "first ask", timestamp: now - 9000 }, { id: "a1", role: "assistant", text: "first answer", timestamp: now - 8000 },
	{ id: "c1", role: "system", text: "", html: '<div class="msgcard mc-chat"><div class="mc-head"><b>tools</b></div><div class="mc-body plain">a card</div></div>' },
	{ id: "u2", role: "user", text: "second ask", timestamp: now - 5000 }];
const answer = more => ({ id: "b1", role: "assistant", text: "", timestamp: now - 4000, ...more }), thought = (more = {}) => ({ id: "h1", text: "look **first**", ...more });
const put = (messages, more = {}) => fetch(`${base}/agent/A`, { method: "PUT", headers, body: JSON.stringify({ name: "alpha", named: true, pid: pi.pid, cwd: dir, busy: true, messages: [...before, ...messages], ...more }) });
const setDensity = density => fetch(`${base}/api/density`, { method: "POST", headers, body: JSON.stringify({ density }) });
test.before(async () => { hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), plugins: [inspectorHub(), settingsHub()] }); base = `http://127.0.0.1:${hub.port}`; setInspTabs([{ name: "Steps", icon: "list", sections: ["steps"] }], []); });
test.after(async () => { pi.kill(); await hub?.close(); });
async function open(t, style, [width, height] = [1920, 1080]) {
	await setDensity(style);
	const page = await newPage(t, { viewport: { width, height }, hasTouch: width < 1400 }), errors = [];
	page.setDefaultTimeout(8000); page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(d => { localStorage.phiRemoteSession = "A"; localStorage.phiDensity = d; }, style);
	await page.goto(`${base}/v1/#token=${token}`); await page.getByText("second ask").waitFor();
	return { page, errors };
}
const words = page => page.locator("#messages .step-run>span").first();

for (const [width, height] of [[1920, 1080], [402, 874]]) test(`concise at ${width}: one line from the turn's start to its summary, and nothing moves`, async t => {
	await put([]);
	const { page, errors } = await open(t, "concise", [width, height]);
	await page.locator(".step-run", { hasText: "Working…" }).waitFor();
	await page.evaluate(() => { window.line = document.querySelector("#messages .step-run"); window.mark = line.querySelector(".step-mark"); window.thinkingSeen = 0;
		const look = () => { if (!document.getElementById("thinking").hidden) thinkingSeen++; requestAnimationFrame(look); }; look(); });
	const y = () => page.evaluate(() => [document.querySelector('[data-key="u2"]'), document.querySelector("#messages .step-run")].map(e => Math.round(e.getBoundingClientRect().top)));
	const was = await y();
	const states = [
		["Rate limit. Retrying…", [], { wait: { text: "Rate limit. Retrying…", since: now } }],
		["Thinking…", [answer({ thinking: thought({ live: true }) })]],
		["Running make", [answer({ thinking: thought(), tools: [step("t1", "bash", "make", RUNS)] })]],
		["Compacting the context…", [answer({ thinking: thought(), tools: [step("t1", "bash", "make")] })], { wait: { text: "Compacting the context…", since: now } }],
		["Ran 1 command", [answer({ thinking: thought(), tools: [step("t1", "bash", "make")] })], { streaming: "the an" }],
		["Ran 1 command", [answer({ thinking: thought(), tools: [step("t1", "bash", "make")] }), { id: "b2", role: "assistant", text: "the answer", timestamp: now }], { busy: false }],
	];
	for (const [says, messages, more] of states) {
		await put(messages, more);
		await words(page).filter({ hasText: says }).waitFor();
		assert.deepEqual(await y(), was, `at "${says}"`);
		assert.ok(await page.evaluate(() => line.isConnected && document.querySelectorAll("#messages .step-run").length === 1), `the same element at "${says}"`);
	}
	assert.equal(await page.evaluate(() => window.thinkingSeen), 0, "no row of its own at any moment");
	assert.deepEqual(errors, []);
});

test("concise: an answer without steps stands where the line was; a run of only thinking is a line, its text in the tab", async t => {
	await put([]);
	const { page } = await open(t, "concise");
	const mid = el => { const r = el.getBoundingClientRect(); return Math.round(r.top + r.height / 2); };
	const line = await page.locator(".step-run", { hasText: "Working…" }).evaluate(mid);
	await put([answer({ text: "yes" })], { busy: false });
	assert.ok(Math.abs(await page.locator('[data-key="b1"]').evaluate(mid) - line) <= 1);
	await put([answer({ text: "yes", thinking: thought() })], { busy: false });
	await page.locator(".step-run", { hasText: "Thought" }).click();
	await page.locator("#inspSteps [data-step=h1]").click();
	assert.equal(await page.locator("#inspSteps .step-thought").innerText(), "look first");
});

test("verbose: the thought in place, and the wait's cause in the row under the chat", async t => {
	await put([answer({ thinking: thought(), tools: [step("t1", "bash", "make", { isError: true })] })], { wait: { text: "Rate limit. Retrying…", since: now } });
	const { page, errors } = await open(t, "verbose"), row = page.locator("#messages .thought");
	assert.equal(await row.innerText(), "look first");
	assert.equal(await row.evaluate(el => getComputedStyle(el).fontStyle), "italic");
	assert.equal(await row.evaluate(el => el.nextElementSibling.querySelector("details").dataset.tool), "t1", "then its call");
	await page.locator("#thinking", { hasText: "Rate limit. Retrying…" }).waitFor();
	assert.equal(await page.locator("#messages .step-run").count(), 0);
	assert.deepEqual(errors, []);
});

// tools 2026-12-27: "Chat 1446m" on an idle session.
test("a cut step: concise says interrupted and its clock stands, verbose shows the call line alone, as Pi's terminal", async t => {
	await put([answer({ tools: [step("t1", "bash", "make", RUNS)] })], { busy: false });
	const { page } = await open(t, "concise");
	assert.match(await page.locator(".step-bad").innerText(), /^make\s+interrupted$/);
	assert.equal(await page.locator("#messages .tool-el, #messages .step-mark, #inspSteps .tool-el").count(), 0);
	await setDensity("verbose");
	assert.equal(await page.locator('details[data-tool="t1"]').innerText(), "bash make");
	assert.ok(await page.locator('details[data-tool="t1"]').evaluate(el => el.classList.contains("run")), "on the colour of a call without a result");
});

test("no line is selected until a click; the tab shows the newest run; a second click lets go", async t => {
	await put([answer({ text: "done", tools: [step("t1", "bash", "make")] }), { id: "u3", role: "user", text: "more" }, { id: "d1", role: "assistant", text: "", tools: [step("t2", "bash", "test")] }], { busy: false });
	const { page } = await open(t, "concise"), lit = () => page.locator('#messages [aria-pressed="true"]').count();
	await page.locator("#inspSteps [data-step=t2]").waitFor();
	assert.equal(await lit(), 0);
	const lines = page.locator("#messages .step-run");
	await lines.last().click(); assert.equal(await lit(), 1, "the newest one too");
	await lines.first().click(); await page.locator("#inspSteps [data-step=t1]").waitFor(); assert.equal(await lit(), 1);
	await lines.first().click(); await page.locator("#inspSteps [data-step=t2]").waitFor(); assert.equal(await lit(), 0);
});

for (const style of ["concise", "verbose"]) for (const [width, height] of [[1920, 1080], [1180, 820], [402, 874]]) test(`${style} at ${width}: every kind of block has the same edges and the same text inset`, async t => {
	const block = { id: "n1", role: "system", text: "", block: { preview: "a block", full: "a block" } };
	await put([block, answer({ tools: [step("t1", "bash", "make"), step("t2", "question", "Which?"), step("t3", "bash", "publish", { isError: true })] })], { busy: false, question: { id: "q", question: "Which one?", options: ["a", "b"] } });
	const { page, errors } = await open(t, style, [width, height]);
	const kinds = { card: ".msgcard", block: ".note-row>.tool", question: ".steps-ask>.tool", ask: "#messages .ask", ...(style === "verbose" ? { call: "#messages .tools:not(.steps-ask,.note-row)>.tool" } : {}), ...(width > 760 ? { his: ".msg.user .bubble" } : {}) };
	const seen = await page.evaluate(kinds => Object.fromEntries(Object.entries(kinds).map(([k, sel]) => { const el = document.querySelector(sel); if (!el) return [k, "none"]; const r = el.getBoundingClientRect(), c = getComputedStyle(el); return [k, [r.left, r.right, parseFloat(c.paddingLeft) + parseFloat(c.borderLeftWidth), c.borderTopLeftRadius].join()]; })), kinds);
	assert.deepEqual([...new Set(Object.values(seen))].length, 1, JSON.stringify(seen));
	const box = await page.locator("#form .box").boundingBox(), [left, right] = Object.values(seen)[0].split(",").map(Number);
	assert.deepEqual([box.x, box.x + box.width], [left, right], "the message box");
	assert.deepEqual(errors, []);
});

for (const [width, height] of [[1920, 1080], [1180, 820], [402, 874]]) test(`concise at ${width}: the words, the red line and the time end flush with an answer's text; pointer and selection brighten them`, async t => {
	await put([answer({ text: "ok", tools: [step("t1", "bash", "make"), step("t2", "bash", "publish", { isError: true })] }), { id: "z", role: "assistant", text: "long words ".repeat(60), timestamp: now }], { busy: false });
	const { page } = await open(t, "concise", [width, height]);
	const seen = await page.evaluate(() => {
		const words = el => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); }, q = s => document.querySelector(s);
		const bubble = q('[data-key="z"] .bubble').getBoundingClientRect(), line = ".step-run:not(.step-bad)", go = q(`${line} .step-go`), box = go.getBoundingClientRect(), unit = box.width / go.viewBox.baseVal.width, ink = Math.max(...[...go.children].map(c => { const b = c.getBBox(); return b.x + b.width; }));
		return { edges: [bubble.left, bubble.right], answer: words(q('[data-key="z"] .bubble')).left, line: words(q(`${line}>span`)).left, red: words(q(".step-bad>span")).left, end: box.left + ink * unit, time: q(`${line} small`).getBoundingClientRect().right, arrow: box.left };
	});
	if (width === 1920) assert.deepEqual(seen.edges, [207, 1704]);
	assert.deepEqual([seen.line, seen.red], [seen.answer, seen.answer]); assert.equal(seen.answer, seen.edges[0]);
	assert.ok(Math.abs(seen.end - seen.edges[1]) <= 1, `the time and its arrow end at ${seen.edges[1]}: ${JSON.stringify(seen)}`);
	assert.ok(seen.time <= seen.arrow, "the time stands before its arrow");
	const line = page.locator(".step-run:not(.step-bad)"), look = () => line.evaluate(el => { const c = getComputedStyle(el); return { back: c.backgroundColor, text: c.color }; });
	const rest = await look(); assert.equal(rest.back, "rgba(0, 0, 0, 0)");
	if (width === 1920) { await line.hover(); const over = await look(); assert.equal(over.back, rest.back); assert.notEqual(over.text, rest.text); }
	if (width > 760) { await line.click(); await page.locator('.step-run[aria-pressed="true"]').waitFor(); await page.mouse.move(5, 5); const on = await look(); assert.equal(on.back, rest.back); assert.notEqual(on.text, rest.text); }
});

test("verbose: a thought being written has no dots of its own; the last row says Pi's word", async t => {
	const { liveSession } = await import("../../../plugins/core/live-session.ts");
	await put([answer({ thinking: { id: "h1", text: "compare the sizes.", live: true } })], liveSession({ busy: true, screen: [], footer: {}, subagents: [] }));
	const { page } = await open(t, "verbose");
	assert.equal(await page.locator("#messages .thought").innerText(), "compare the sizes.");
	assert.equal((await page.locator("#thinking .tl-t").textContent()).trim(), "Working");
});
