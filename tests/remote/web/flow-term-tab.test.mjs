// @area relay/pins @speed pr
// brook 2026-12-26 (Phi next): the terminal is one click away in the inspector: this session's Pi, or a shell in its folder.
// Rule: off until a tab lists `terminal`; then typing goes to that session's own Pi (never a second one) or to its shell; it
// follows a session switch; its width drags wider than the other tabs' and is kept; a Pi already in the middle is not opened twice.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { ensureServerArgs } from "../../../plugins/core/launch.ts";
import { testTmux } from "../../helpers/tmux-socket.mjs";

const hasTmux = (() => { try { execFileSync("tmux", ["-V"], { stdio: "ignore" }); return true; } catch { return false; } })();
const skip = !hasTmux && "no tmux";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "i-")));
delete process.env.TMUX;
Object.assign(process.env, { STATE_EVENTS: join(dir, "events"), PHI_TERM_VIEW_MS: "5000", SHELL: "/bin/sh" });
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { inspectorHub } = await import("../../../plugins/remote/hub/inspector-routes.ts");
const { tmux, stop: stopTmux } = testTmux(null, "phi-hub");
const token = "i".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
useBrowser(process.env.PHI_TEST_BROWSER);
let hub, base, beat;
const live = new Map();
const extra = {};
const send = (id, name, pid) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name, pid, named: true, cwd: join(dir, name), busy: false, messages: [{ id: "1", role: "user", text: `chat of ${name}` }], ...extra[id] }) });
const until = async (f, what, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 100))) if (await f()) return; assert.fail(`timed out: ${what}`); };
const tabs = extra => fetch(`${base}/api/inspector`, { method: "POST", headers, body: JSON.stringify({ tabs: [{ name: "Info", icon: "info", sections: ["info"] }, ...extra] }) });
const TERM = [{ name: "Terminal", icon: "terminal", sections: ["terminal"] }];

test.before(async () => {
	if (skip) return;
	hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), termSocket: join(dir, "t.sock"), plugins: [inspectorHub()] }); base = `http://127.0.0.1:${hub.port}`;
	execFileSync("tmux", ensureServerArgs());
	for (const [id, name] of [["A", "alpha"], ["B", "beta"]]) {
		mkdirSync(join(dir, name));
		tmux("new-session", "-d", "-s", name, `echo screen of ${name}; exec cat`);
		live.set(id, [name, Number(tmux("list-panes", "-t", `=${name}:`, "-F", "#{pane_pid}"))]);
		await send(id, ...live.get(id));
	}
	beat = setInterval(() => { for (const [id, a] of live) void send(id, ...a).catch(() => {}); }, 3000);
});
test.after(async () => {
	if (skip) return;
	clearInterval(beat);
	await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {});
	stopTmux(); await hub?.close();
});
async function open(t, viewport, store = {}) {
	const page = await newPage(t, { viewport, hasTouch: viewport.width < 1400 }), errors = [];
	page.setDefaultTimeout(10000); page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(s => { if (!localStorage.phiRemoteSession) Object.assign(localStorage, { phiRemoteSession: "A" }, s); }, store);
	await page.goto(`${base}/v1/#token=${token}`);
	await page.locator('#sessions [data-id="B"]').waitFor({ state: "attached" });
	return { page, errors };
}
const text = page => page.evaluate(() => { const b = termViews.get(termTab)?.t?.buffer.active, out = []; if (b) for (let y = 0; y < b.length; y++) out.push(b.getLine(y)?.translateToString(true) ?? ""); return out.join("\n"); });
const has = (page, s) => until(async () => (await text(page)).includes(s), `"${s}" in the tab`);
const showTab = async page => { await page.waitForFunction(() => INSP_TABS.includes("terminal")); await page.evaluate(() => inspGo({ type: "open", tab: "terminal" })); };
const type = async (page, s) => { await page.evaluate(() => termViews.get(termTab).t.focus()); await page.keyboard.type(s); };
const pane = name => tmux("capture-pane", "-p", "-t", `=${name}:`);

test("off by default: no tab lists it, no terminal is opened", { skip }, async t => {
	await tabs([]);
	const { page, errors } = await open(t, { width: 1440, height: 900 });
	await page.evaluate(() => ws.toggleInspector(true));
	assert.ok(await page.locator("#inspTerm").isHidden());
	assert.equal(await page.evaluate(() => termViews.size), 0);
	assert.deepEqual(errors, []);
});

for (const [device, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${device}: this session's Pi, a shell in its folder, a session switch`, { skip }, async t => {
		await tabs(TERM);
		const { page, errors } = await open(t, viewport), mark = `m${viewport.width}`;
		await showTab(page); await has(page, "screen of alpha");
		await type(page, `${mark}\n`); await until(() => pane("alpha").includes(mark), "typed text in alpha's Pi");
		if (process.env.PHI_SHOTS) await page.screenshot({ path: `${process.env.PHI_SHOTS}/term-tab-${viewport.width}.png` });
		await page.click('[data-term-pick="shell"]'); await until(() => page.evaluate(() => !!termViews.get("sh:A")?.up), "the shell is connected");
		await type(page, `pwd; echo ${mark}-$((40+2))\n`); await has(page, `${mark}-42`); await has(page, join(dir, "alpha").slice(-12));
		assert.ok(!pane("alpha").includes(`${mark}-42`), "the shell is not the Pi");
		await page.click('[data-term-pick="pi"]'); await has(page, mark);
		await page.evaluate(() => open("B")); await showTab(page); await has(page, "screen of beta");
		const box = await page.locator(".term-tab .term-stage").boundingBox(), fits = await page.evaluate(() => { const v = termViews.get(termTab); return v.t.cols * v.t.rows; });
		assert.ok(box.height > viewport.height * 0.6 && fits > 0, `the terminal fills the tab (${box.height} px)`);
		assert.ok(box.x >= 0 && box.x + box.width <= viewport.width);
		if (viewport.width < 761) { await page.click("[data-term-close]"); assert.ok(await page.locator("#chat").isVisible()); }
		assert.deepEqual(errors, []);
	});
}

test("monitor: it drags wider than the other tabs, which keep their width; a reload keeps it", { skip }, async t => {
	await tabs(TERM);
	const { page } = await open(t, { width: 1920, height: 1080 });
	const width = () => page.evaluate(() => document.getElementById("inspector").offsetWidth);
	await page.evaluate(() => inspGo({ type: "open", tab: "info" })); const info = await width();
	await showTab(page); await has(page, "screen of alpha");
	const cols = await page.evaluate(() => termViews.get(termTab).t.cols), g = await page.locator('#inspector [data-grip="insp"]').boundingBox();
	await page.mouse.move(g.x + g.width / 2, 300); await page.mouse.down(); await page.mouse.move(1920 - 900, 300, { steps: 4 }); await page.mouse.up();
	assert.ok(Math.abs(await width() - 900) <= 3, `dragged to 900, got ${await width()}`);
	await until(() => page.evaluate(c => termViews.get(termTab).t.cols > c, cols), "more columns");
	await page.evaluate(() => inspGo({ type: "open", tab: "info" })); assert.equal(await width(), info);
	await page.reload(); await showTab(page); await has(page, "screen of alpha");
	assert.ok(Math.abs(await width() - 900) <= 3, "kept over a reload");
});

// 2026-12-26, seen on the screenshots and in the measurement: at the page's 20 px a 600 px tab had 46 columns; inverse text on the
// clear background was black on dark; an idle terminal drew its cursor row 60 times a second, also while the tab was closed.
test("monitor: at least 60 columns, inverse text is readable, and an idle or closed terminal does not draw", { skip }, async t => {
	await tabs(TERM);
	const { page } = await open(t, { width: 1920, height: 1080 }, { phiTermPick: "shell" });
	await showTab(page); await until(() => page.evaluate(() => !!termViews.get("sh:A")?.up), "connected");
	assert.ok(await page.evaluate(() => termViews.get(termTab).t.cols) >= 60);
	const ink = page.evaluate(() => new Promise(ok => { const r = termViews.get(termTab).t.renderer, own = r.ctx.fillText.bind(r.ctx); r.ctx.fillText = (s, ...a) => { if (s === "@") { delete r.ctx.fillText; ok([r.ctx.fillStyle, r.theme.cursorAccent]); } own(s, ...a); }; }));
	await type(page, "clear; printf '\\033[7m\\100\\033[0m\\n'\n");
	const [got, want] = await ink; assert.notEqual(got, "#000000"); assert.ok(want);
	const lines = () => page.evaluate(() => new Promise(ok => { const r = termViews.get("sh:A").t.renderer, own = r.renderLine; let n = 0, frames = 0; r.renderLine = function (...a) { n++; return own.apply(this, a); };
		const cursor = r.renderCursor; let c = 0; r.renderCursor = function (...a) { c++; return cursor.apply(this, a); }; const f = () => { frames++; if (!done) requestAnimationFrame(f); }; let done = false; f();
		setTimeout(() => { done = true; r.renderLine = own; r.renderCursor = cursor; ok({ n, c, frames }); }, 2000); }));
	await new Promise(r => setTimeout(r, 500));
	const idle = await lines(); assert.ok(idle.n <= 12, `rows drawn in 2 s while idle: ${JSON.stringify(idle)}`);
	assert.ok(idle.n > 0, "the cursor still blinks");
	await page.evaluate(() => ws.toggleInspector(false)); await new Promise(r => setTimeout(r, 300));
	const closed = await lines(); assert.deepEqual([closed.n, closed.c], [0, 0], "nothing is drawn while the tab is closed");
	await showTab(page); await type(page, "echo back-$((40+2))\n"); await has(page, "back-42"); assert.ok((await lines()).n > 0, "it draws again");
});

test("a Pi already in the middle is not opened a second time", { skip }, async t => {
	await tabs(TERM);
	const { page } = await open(t, { width: 1920, height: 1080 }, { phiMiddle: "terminal" });
	await until(() => page.evaluate(() => !!termViews.get("A")?.up), "the middle is connected");
	await showTab(page);
	assert.match(await page.textContent(".term-tab .term-note"), /in the middle of the page/);
	assert.deepEqual(await page.evaluate(() => [...termViews.keys()]), ["A"]);
	await page.click('[data-term-pick="shell"]'); await until(() => page.evaluate(() => !!termViews.get("sh:A")?.up), "its shell opens beside it");
});

test("a command only Pi's terminal has, and a dialog open in Pi, lead to the terminal; without the tab nothing changes", { skip }, async t => {
	const pi = readFileSync(new URL("../../../node_modules/@earendil-works/pi-coding-agent/dist/core/slash-commands.js", import.meta.url), "utf8");
	const names = [...pi.matchAll(/name: "([a-z-]+)"/g)].map(m => m[1]);
	const onPage = ["new", "compact", "reload", "name", "model"], refused = /requires the Mac terminal/;
	const submit = async (page, text) => { await page.waitForFunction(() => current?.id === "A"); return type(page, text); }, type = (page, text) => page.evaluate(v => { document.getElementById("input").value = v; document.getElementById("form").requestSubmit(); }, text), status = page => page.textContent("#composerStatus");
	const dialog = async (id, d) => { if (d === undefined) delete extra[id]; else extra[id] = { dialog: d }; await send(id, ...live.get(id)); };
	t.after(() => dialog("A"));
	await tabs([]); await dialog("A", "Allow Accessibility?");
	const plain = await open(t, { width: 1440, height: 900 });
	await submit(plain.page, "/settings"); await until(async () => refused.test(await status(plain.page)), "as before");
	assert.equal(await plain.page.locator("#composerStatus .term-go").count(), 0);
	for (const n of names.filter(n => !onPage.includes(n))) assert.ok(await plain.page.evaluate(async n => await phoneSlash(`/${n}`) && /requires the Mac terminal/.test(document.getElementById("composerStatus").textContent), n), `/${n} of this Pi is not known to the page`);
	assert.ok(await plain.page.locator(".term-ask").isHidden());
	assert.equal(await plain.page.locator('#sessions [data-id="A"] .needs').count(), 0);
	await tabs(TERM);
	for (const viewport of [{ width: 402, height: 874 }, { width: 1440, height: 900 }]) {
		await dialog("A", "Allow Accessibility?");
		const { page, errors } = await open(t, viewport);
		await page.waitForFunction(() => INSP_TABS.includes("terminal")); await page.evaluate(() => ws.toggleInspector(false));
		await page.locator(".term-ask").waitFor();
		assert.match(await page.textContent(".term-ask"), /Pi waits in the terminal: Allow Accessibility\?/);
		assert.equal(await page.locator('#sessions [data-id="A"] .needs').count(), 1);
		await page.click(".term-ask .term-go"); await has(page, "screen of alpha");
		await page.evaluate(() => ws.toggleInspector(false)); await dialog("A");
		await page.locator(".term-ask").waitFor({ state: "hidden" });
		await submit(page, "/nonsense"); await until(async () => await status(page) === "Unknown command /nonsense", "still unknown");
		await submit(page, "/settings"); await until(async () => refused.test(await status(page)), "refused");
		await page.click("#composerStatus .term-go"); await has(page, "screen of alpha");
		assert.deepEqual(errors, []);
	}
});
