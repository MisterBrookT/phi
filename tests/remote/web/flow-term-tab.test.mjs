// @area relay/pins @speed pr
// @passes-on-base 2026-12-27 only the setup: the tabs come from the config file, a whole list can no longer be posted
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
import { runInNewContext } from "node:vm";
import { newPage, useBrowser } from "../../helpers/browser.mjs";
import { setInspTabs } from "../../helpers/insp-tabs.mjs";
import { ensureServerArgs } from "../../../plugins/core/launch.ts";
import { crateBinary } from "../../../plugins/remote/hub/rust-bin.ts";
import { testTmux } from "../../helpers/tmux-socket.mjs";

const hasTmux = (() => { try { execFileSync("tmux", ["-V"], { stdio: "ignore" }); return true; } catch { return false; } })();
const skip = !hasTmux && "no tmux";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "i-")));
delete process.env.TMUX;
Object.assign(process.env, { STATE_EVENTS: join(dir, "events"), PHI_TERM_VIEW_MS: "3000", SHELL: "/bin/sh" });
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
const tabs = extra => setInspTabs(extra);
const TERM = [{ name: "Terminal", icon: "terminal", sections: ["terminal"] }];

test.before(async () => {
	if (skip) return;
	await crateBinary("phi-term-host"); // the first open of a new host's code compiles it (32 s on 12-26), which looked like a terminal that never opens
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
	await page.addInitScript(s => {
		if (!localStorage.phiRemoteSession) Object.assign(localStorage, { phiRemoteSession: "A" }, s);
		window.fakeKeyboard = 0; Object.defineProperty(window.visualViewport, "height", { get: () => innerHeight - window.fakeKeyboard });
		if (s.quickLimit) window.__phiTermMs = Number(s.quickLimit);
		if (s.forgetBar) { const own = window.fetch; window.fetch = async (u, o) => { const r = await own(u, o); if (!String(u).includes("/api/term/open-session")) return r; const b = await r.json(); delete b.bar; return new Response(JSON.stringify(b), { status: r.status }); }; } // an older host
	}, store);
	await page.goto(`${base}/v1/#token=${token}`);
	await page.locator('#sessions [data-id="B"]').waitFor({ state: "attached" });
	return { page, errors };
}
const text = page => page.evaluate(() => { const b = termViews.get(termTab)?.t?.buffer.active, out = []; if (b) for (let y = 0; y < b.length; y++) { const l = b.getLine(y), s = l?.translateToString(true) ?? ""; if (l?.isWrapped) out[out.length - 1] += s; else out.push(s); } return out.join("\n"); }); // a long path wraps on a phone
const has = (page, s) => until(async () => (await text(page)).includes(s), `"${s}" in the tab`);
const showTab = async page => { await page.waitForFunction(() => INSP_TABS.includes("terminal")); await page.evaluate(() => inspGo({ type: "open", tab: "terminal" })); };
const type = async (page, s) => { await page.evaluate(() => termViews.get(termTab).t.focus()); await page.keyboard.type(s); };
const pane = name => tmux("capture-pane", "-p", "-t", `=${name}:`);

test("off by default: no tab lists it, no terminal is opened", { skip }, async t => {
	tabs([]);
	const { page, errors } = await open(t, { width: 1440, height: 900 });
	await page.evaluate(() => ws.toggleInspector(true));
	assert.ok(await page.locator("#inspTerm").isHidden());
	assert.equal(await page.evaluate(() => termViews.size), 0);
	assert.deepEqual(errors, []);
});

for (const [device, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
	test(`${device}: this session's Pi, a shell in its folder, a session switch`, { skip }, async t => {
		tabs(TERM);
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
	tabs(TERM);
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
	tabs(TERM);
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
	tabs(TERM);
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
	tabs([]); await dialog("A", "Allow Accessibility?");
	const plain = await open(t, { width: 1440, height: 900 });
	await submit(plain.page, "/settings"); await until(async () => refused.test(await status(plain.page)), "as before");
	assert.equal(await plain.page.locator("#composerStatus .term-go").count(), 0);
	for (const n of names.filter(n => !onPage.includes(n))) assert.ok(await plain.page.evaluate(async n => await phoneSlash(`/${n}`) && /requires the Mac terminal/.test(document.getElementById("composerStatus").textContent), n), `/${n} of this Pi is not known to the page`);
	assert.ok(await plain.page.locator(".term-ask").isHidden());
	assert.equal(await plain.page.locator('#sessions [data-id="A"] .needs').count(), 0);
	tabs(TERM);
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

// brook 2026-12-26 (Phi next, via phi): "hide tmux's green status bar in the Terminal tab", "the key row must sit directly above the
// keyboard and the cursor's line must stay visible", "when the terminal does not open, never an empty screen".
// Rules: the tab clips exactly the rows tmux reports for its bar, and none when that is unknown; the scrolled-back history lies over
// the live screen; a terminal that does not open says why, and "Try again" works.
/** The terminal in the tab (or the middle): its rows, those wholly in view, whether one is cut, its text and cursor. */
const grid = (page, key = "termTab") => page.evaluate(key => {
	const v = termViews.get(key === "termTab" ? termTab : termShown), t = v.t, h = t.renderer.getMetrics().height, el = v.el.getBoundingClientRect(), st = v.el.parentNode.getBoundingClientRect(), c = v.el.querySelector("canvas").getBoundingClientRect();
	const cut = parseFloat(/inset\(\S+ \S+ ([\d.]+)px/.exec(getComputedStyle(v.el).clipPath)?.[1] ?? 0), top = Math.max(el.top, st.top), bottom = Math.min(el.bottom - cut, st.bottom);
	const text = t => { const b = t.buffer.active, from = b.length - t.rows - Math.round(t.getViewportY()); return Array.from({ length: t.rows }, (_, y) => b.getLine(from + y)?.translateToString(true) ?? ""); };
	const at = Array.from({ length: t.rows }, (_, y) => [c.top + y * h, c.top + (y + 1) * h]), whole = at.flatMap(([a, b], y) => a >= top - .6 && b <= bottom + .6 ? [y] : []);
	return { rows: t.rows, cols: t.cols, first: whole[0], last: whole.at(-1), cut: at.some(([a, b], y) => !whole.includes(y) && b > top + .6 && a < bottom - .6), live: text(t), cursor: t.buffer.active.cursorY, bottom, back: v.hist?.t ? Math.round(v.hist.t.getViewportY()) : 0, hist: v.hist?.t && v.hist.el ? text(v.hist.t) : null };
}, key);
const heights = name => [tmux("list-clients", "-t", `=${name}`, "-F", "#{client_height}").split("\n").map(Number), Number(tmux("display-message", "-p", "-t", `=${name}:`, "#{pane_height}"))];
/** A session with 200 lines behind it and its cursor on the last one. */
async function long(id) {
	if (live.has(id)) return;
	mkdirSync(join(dir, id)); tmux("new-session", "-d", "-s", id, `i=0; while [ $i -lt 200 ]; do i=$((i+1)); echo "line $i."; done; printf 'last line of ${id}'; exec cat`);
	live.set(id, [id, Number(tmux("list-panes", "-t", `=${id}:`, "-F", "#{pane_pid}"))]); await send(id, ...live.get(id));
}
const barCases = [["on", {}, 1], ["off", { status: "off" }, 0], ["2 rows", { status: "2" }, 2], ["at the top", { "status-position": "top" }, 1], ["not known", {}, 1]];
for (const [name, set, rows] of barCases) test(`tmux's bar, ${name}: only the bar is clipped, and the history lies over the live screen`, { skip }, async t => {
	const id = `bar-${name.replace(/\W/g, "")}`, top = "status-position" in set, hidden = name === "not known" ? 0 : rows;
	await long(id); for (const [k, v] of Object.entries(set)) tmux("set-option", "-t", `=${id}:`, k, v);
	tabs(TERM); const { page, errors } = await open(t, { width: 1180, height: 820 }, { phiRemoteSession: id, ...(name === "not known" ? { forgetBar: "1" } : {}) });
	await showTab(page); await has(page, `last line of ${id}`);
	await until(async () => { const g = await grid(page), [clients, pane] = heights(id); return clients.includes(g.rows) && pane === g.rows - rows && g.live[g.cursor].includes("last line"); }, "tmux has the page's size");
	const g = await grid(page), from = top ? rows : 0, to = g.rows - (top ? 0 : rows);
	assert.deepEqual([g.first, g.last, g.cut], [top ? hidden : 0, g.rows - 1 - (top ? 0 : hidden), false], "every real line is whole, the bar is not there");
	assert.ok(g.cursor >= g.first && g.cursor <= g.last && g.live[g.cursor].includes(`last line of ${id}`), "the last line and the cursor are in view");
	await page.locator(".term-tab canvas").first().hover(); await page.mouse.wheel(0, -110);
	await until(async () => (await grid(page)).back > 0, "scrolled back");
	const h = await grid(page); assert.ok(h.back < 12);
	assert.deepEqual(h.hist.slice(from + h.back, to), h.live.slice(from, to - h.back), `moved by exactly ${h.back} lines`);
	assert.deepEqual(await page.evaluate(() => { const v = termViews.get(termTab), s = e => [e.offsetTop, e.offsetHeight, getComputedStyle(e).clipPath]; return s(v.hist.el); }), await page.evaluate(() => { const e = termViews.get(termTab).el; return [e.offsetTop, e.offsetHeight, getComputedStyle(e).clipPath]; }), "the same box");
	assert.deepEqual(errors, []);
});

test("a terminal moves between the middle, with tmux's bar, and the tab, without it: each time it gets that place's size", { skip }, async t => {
	tabs(TERM); const { page } = await open(t, { width: 1920, height: 1080 }, { phiMiddle: "terminal" });
	const flip = () => page.evaluate(() => termRow().querySelector("[role=switch]").click());
	const fits = async (where, bar) => { await until(async () => { const g = await grid(page, where).catch(() => null); return g && g.cols === await page.evaluate(k => termViews.get(k === "termTab" ? termTab : termShown).fit.proposeDimensions()?.cols, where) && heights("alpha")[0].includes(g.rows) && g.last === g.rows - 1 - bar && !(bar && g.cut); }, `${where} has its size`); return grid(page, where); };
	await until(() => page.evaluate(() => !!termViews.get("A")?.up), "connected"); await showTab(page); await page.waitForFunction(() => insp.offsetWidth === 600);
	await new Promise(r => setTimeout(r, 300)); const middle = await fits("termShown", 0);
	await flip(); await page.waitForFunction(() => termTab === "A"); const tab = await fits("termTab", 1); assert.notEqual(tab.cols, middle.cols);
	await flip(); await page.waitForFunction(() => termShown === "A"); const again = await fits("termShown", 0);
	assert.deepEqual([again.rows, again.cols], [middle.rows, middle.cols]);
});

for (const pick of ["pi", "shell"]) test(`iPhone, keyboard open, ${pick}: the keys sit on the keyboard, the cursor's line is in view, and it grows back`, { skip }, async t => {
	await long("phone"); tabs(TERM);
	const { page, errors } = await open(t, { width: 402, height: 874 }, { phiRemoteSession: "phone", phiTermPick: pick }), K = 336;
	await showTab(page); await until(() => page.evaluate(() => !!termViews.get(termTab)?.up), "connected");
	if (pick === "shell") { await type(page, "i=0; while [ $i -lt 90 ]; do i=$((i+1)); echo row $i; done\n"); await has(page, "row 90"); } else await has(page, "last line of phone");
	await page.evaluate(() => document.activeElement.blur()); await new Promise(r => setTimeout(r, 300));
	const before = await grid(page), keys = async () => { const b = await page.locator(".term-tab .term-keys").boundingBox(); return Math.round(b.y + b.height); };
	const shot = async n => process.env.PHI_SHOTS && page.screenshot({ path: `${process.env.PHI_SHOTS}/402-${pick}-${n}.png` });
	await shot("keyboard-down");
	await page.locator(".term-tab .term-stage").tap();
	assert.ok(await page.evaluate(() => termTabStage.contains(document.activeElement)), "a tap gives the terminal's own input the focus");
	const keyboard = k => page.evaluate(k => { window.fakeKeyboard = k; visualViewport.dispatchEvent(new Event("resize")); let d = document.getElementById("fakeKb"); if (!d) { d = document.createElement("div"); d.id = "fakeKb"; d.textContent = "keyboard (drawn by the test)"; document.body.append(d); } d.style.cssText = `position:fixed;inset:auto 0 0;height:${k}px;z-index:99;background:#d3dae0;color:#555;display:${k ? "grid" : "none"};place-items:center`; }, k);
	await keyboard(K); await until(async () => (await grid(page)).rows < before.rows - 10, "fewer rows");
	if (pick === "pi") await until(() => heights("phone")[0].includes(before.rows) === false, "tmux has the smaller size");
	await page.locator('[data-term-key="ctrl"]').tap(); await page.locator('[data-term-key="ctrl"]').tap(); assert.ok(await page.evaluate(() => termTabStage.contains(document.activeElement)), "a key keeps the keyboard up");
	assert.equal(await keys(), 874 - K, "the key row's bottom is the keyboard's top");
	if (pick === "pi") await until(async () => { const g = await grid(page); return g.live[g.cursor].includes("last line of phone"); }, "redrawn");
	const up = await grid(page); assert.ok(up.cursor >= up.first && up.cursor <= up.last && !up.cut && up.bottom < 874 - K, `the cursor's row is whole: ${JSON.stringify({ ...up, live: 0 })}`);
	assert.equal(up.last, up.rows - 1 - (pick === "pi" ? 1 : 0));
	await page.keyboard.type("k"); await until(async () => { const g = await grid(page); return /k$/.test(g.live[g.cursor].trimEnd()); }, "what is typed shows on the cursor's row"); await shot("keyboard-up");
	await keyboard(0); await until(async () => (await grid(page)).rows === before.rows, "full height again");
	assert.ok(await keys() > 874 - 20); assert.deepEqual(errors, []);
});

const note = page => page.locator(".term-tab .term-note");
/** Open the tab while `block` holds something back; the reason must show, then `free` and Try again must open one terminal. */
async function stuck(t, reason, { block, free, store = {} }) {
	tabs(TERM); const { page, errors } = await open(t, { width: 402, height: 874 }, { quickLimit: "1500", ...store }), warned = [];
	page.on("console", m => m.type() === "warning" && warned.push(m.text()));
	await page.evaluate(() => { window.phiLink = (e, x) => (window.logged ||= []).push([e, x.m]); });
	await block(page); await showTab(page);
	await note(page).locator("[data-term-again]").waitFor({ timeout: 8000 });
	assert.match(await note(page).innerText(), reason);
	assert.ok(warned.some(w => /terminal/i.test(w)), `in the console: ${warned}`); assert.equal((await page.evaluate(() => window.logged))[0][0], "terminal", "in the phone's link log");
	await free(page); await note(page).locator("[data-term-again]").click(); await has(page, "screen of alpha");
	await note(page).waitFor({ state: "hidden" });
	return { page, errors };
}
const one = async page => { assert.deepEqual(await page.evaluate(() => [...termViews.keys()]), ["A"]); assert.equal(await page.locator(".term-tab .term-one").count(), 1); };
// tools 2026-12-26: Otty shows the same tmux session. The one used last sets the size, and Otty gets its own back when the phone leaves.
test("iPhone: Otty's window gets its size back when the tab closes, and when the page goes", { skip }, async t => {
	const { id } = await (await fetch(`${base}/api/term/open-session`, { method: "POST", headers, body: JSON.stringify({ id: "A", device: "otty" }) })).json();
	const otty = new WebSocket(`ws://127.0.0.1:${hub.port}/api/term/ws/${id}?token=${token}`); t.after(() => otty.close());
	await new Promise((ok, bad) => { otty.onopen = ok; otty.onerror = bad; }); otty.send(JSON.stringify({ t: "r", cols: 160, rows: 50 }));
	const width = () => Number(tmux("display-message", "-p", "-t", "=alpha:", "#{window_width}"));
	tabs(TERM); await until(() => width() === 160, "Otty's size");
	const { page, errors } = await open(t, { width: 402, height: 874 });
	await showTab(page); await has(page, "screen of alpha"); await type(page, "k"); await until(() => width() < 60, "the phone's size while it is used");
	await page.click("[data-term-close]"); await until(() => width() === 160, "Otty's size after the tab closed", 20000);
	await showTab(page); await has(page, "screen of alpha"); await type(page, "k"); await until(() => width() < 60, "the phone's size again");
	await page.close(); await until(() => width() === 160, "Otty's size after the page went", 20000);
	assert.deepEqual(errors, []);
});

test("does not open: the Mac never answers; its late answer leaves one terminal", { skip }, async t => {
	const { page, errors } = await stuck(t, /the Mac did not answer/, {
		block: p => p.evaluate(() => { const own = window.fetch; window.fetch = (u, o) => String(u).includes("/api/term/open-session") ? new Promise(ok => { window.late = () => own(u, o).then(ok); }) : own(u, o); window.fetchAgain = () => { window.fetch = own; }; }),
		free: p => p.evaluate(() => window.fetchAgain()),
	});
	const clients = () => heights("alpha")[0].length; await until(() => clients() === 1, "the closed pages of earlier tests are gone (after PHI_TERM_VIEW_MS)", 20000);
	await page.evaluate(() => window.late()); await new Promise(r => setTimeout(r, 1000));
	await one(page); assert.equal(clients(), 1, "no second client"); assert.deepEqual(errors, []);
});
test("does not open: the request fails", { skip }, async t => {
	const { page } = await stuck(t, /Failed to fetch/, {
		block: p => p.evaluate(() => { const own = window.fetch; window.fetch = (u, o) => String(u).includes("/api/term/open-session") ? Promise.reject(new TypeError("Failed to fetch")) : own(u, o); window.fetchAgain = () => { window.fetch = own; }; }),
		free: p => p.evaluate(() => window.fetchAgain()),
	}); await one(page);
});
for (const how of ["fails", "hangs"]) test(`does not open: loading the engine ${how}`, { skip }, async t => {
	const { page } = await stuck(t, /its files did not load/, {
		block: p => p.evaluate(how => { const own = document.head.append; document.head.append = function (...a) { if (!a[0]?.src?.includes("/term/ghostty.js")) return own.apply(this, a); if (how === "fails") setTimeout(() => a[0].onerror()); }; window.loadAgain = () => { delete document.head.append; }; }, how),
		free: p => p.evaluate(() => window.loadAgain()),
	}); await one(page);
});
for (const how of ["never connects", "is refused each time", "connects and Pi's screen never comes"]) test(`does not open: the socket ${how}`, { skip }, async t => {
	const { page } = await stuck(t, /it did not connect/, {
		block: p => p.evaluate(how => { const Own = window.WebSocket; window.WebSocket = function (u, ...a) { if (!String(u).includes("/api/term/ws/")) return new Own(u, ...a); const s = { readyState: 0, send() {}, close() {} };
			if (/refused/.test(how)) setTimeout(() => s.onclose?.({ code: 1006 }), 20); if (/screen/.test(how)) setTimeout(() => { s.readyState = 1; s.onopen(); s.onmessage({ data: '{"start":0,"reset":true,"seen":0}' }); }, 20); return s; }; window.socketAgain = () => { window.WebSocket = Own; }; }, how),
		free: p => p.evaluate(() => window.socketAgain()),
	}); await one(page);
});
test("no session yet: the tab says so, and the terminal opens once there is one", { skip }, async t => {
	tabs(TERM); const { page } = await open(t, { width: 402, height: 874 });
	await page.evaluate(() => { active = ""; }); await showTab(page);
	assert.match(await note(page).innerText(), /Open a session first/);
	await page.evaluate(() => { active = "A"; hooks.run("list"); }); await has(page, "screen of alpha");
});
// tools 2026-12-26 (v1 becomes the page at /): a plain click on a link opens the browser; http and https only. Selecting text
// over it does not, nor does a click the program in the terminal asked for. ⌘-click stays.
for (const [device, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }]]) test(`${device}: a click on a link opens the browser, a drag or a click of the program does not`, { skip }, async t => {
	tabs(TERM); const { page, errors } = await open(t, viewport); await showTab(page); await has(page, "screen of alpha");
	await page.evaluate(() => { window.opened = []; window.open = (u, ...a) => { window.opened.push([u, ...a]); return null; }; });
	const opened = () => page.evaluate(() => window.opened.splice(0)), put = s => page.evaluate(s => termViews.get(termTab).t.write(s), s);
	/** The middle of `s` on the screen, once the engine finds the link there. */
	const at = async s => { let p; await until(async () => p = await page.evaluate(async s => {
		const { t, el } = termViews.get(termTab), b = t.buffer.active; let y = b.length - 1; while (y >= 0 && !(b.getLine(y)?.translateToString(true) ?? "").includes(s)) y--; if (y < 0) return;
		const x = b.getLine(y).translateToString(true).indexOf(s) + 2; if (!await t.linkDetector.getLinkAt(x, y)) return;
		const c = el.querySelector("canvas").getBoundingClientRect(), r = t.renderer; return { x: c.left + (x + .5) * r.charWidth, y: c.top + (y - t.wasmTerm.getScrollbackLength() + .5) * r.charHeight, w: r.charWidth };
	}, s), `${s} is a link`); return p; };
	await put("\x1b[2J\x1b[Hsee https://ok.test/page now\r\n\x1b]8;;file:///etc/hosts\x1b\\local file\x1b]8;;\x1b\\\r\n");
	const url = await at("https://ok.test"), file = await at("local file");
	await page.mouse.click(url.x, url.y); await until(async () => page.evaluate(() => window.opened.length > 0), "the link opened");
	assert.deepEqual(await opened(), [["https://ok.test/page", "_blank", "noopener"]]);
	await page.mouse.click(file.x, file.y);
	await page.mouse.move(url.x, url.y); await page.mouse.down(); await page.mouse.move(url.x + 6 * url.w, url.y, { steps: 4 }); await page.mouse.up();
	await put("\x1b[?1000h\x1b[?1006h"); await page.mouse.click(url.x, url.y); await put("\x1b[?1000l\x1b[?1006l");
	await page.waitForTimeout(400); assert.deepEqual(await opened(), [], "a file link, a drag and a click in mouse mode open nothing");
	await page.evaluate(({ x, y }) => termViews.get(termTab).el.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, metaKey: true, bubbles: true })), url);
	await until(async () => page.evaluate(() => window.opened.length > 0), "⌘-click opened it"); assert.equal((await opened())[0][0], "https://ok.test/page");
	await page.mouse.click(url.x, url.y); await until(async () => page.evaluate(() => window.opened.length > 0), "a plain click works again");
	assert.deepEqual(errors, []);
});
// Found while looking for the failed open: over the relay a stream closed while the page still waited for the link was opened later
// all the same, and nobody closed it.
test("over the relay, a terminal closed before the link is up is not opened later", async () => {
	const { default: engine } = await import("../../../plugins/remote/web/core/js/33-term-engine.ts"), sent = [];
	let online; const ctx = { addEventListener() {}, location: { search: "" }, URLSearchParams, document: {}, window: {}, crypto, paired: true, relaySocket: { send: v => sent.push(v.kind) }, relaySeal: async v => v, relayWaitOnline: () => new Promise(ok => { online = ok; }) };
	runInNewContext(`${engine};window.termSocket=termSocket`, ctx);
	const go = async close => { sent.length = 0; let up = 0; const s = ctx.window.termSocket("1", -1, { open: () => up++, close() {} }); if (close) s.close(); online(true); await new Promise(r => setTimeout(r, 20)); return [up, sent.includes("term-open")]; };
	assert.deepEqual(await go(false), [1, true]); assert.deepEqual(await go(true), [0, false]);
});
