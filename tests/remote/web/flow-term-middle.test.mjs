// @area relay/pins @speed pr
// brook 2026-12-24 (v2 = v1 with a terminal in the middle): "v2 behaves the same as v1 everywhere. Only the middle changes: Pi's
// real terminal instead of chat bubbles." Mac and iPad; iPhone keeps chat. Rule: the same behavior cases pass in chat mode and in
// terminal mode (localStorage phiMiddle=terminal): click, switch, new, close, menu, no duplicate rows, reopen to the last session,
// never an empty page. One terminal per session, reused; a session outside tmux never gets a second Pi.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { newPage, step, useBrowser } from "../../helpers/browser.mjs";
import { ensureServerArgs } from "../../../plugins/core/launch.ts";
import { testTmux } from "../../helpers/tmux-socket.mjs";

const hasTmux = (() => { try { execFileSync("tmux", ["-V"], { stdio: "ignore" }); return true; } catch { return false; } })();
const skip = !hasTmux && "no tmux";
const dir = mkdtempSync(join(tmpdir(), "m-"));
delete process.env.TMUX;
process.env.STATE_EVENTS = join(dir, "events"); // stays empty: the view needs no state log
process.env.PHI_TERM_VIEW_MS = "5000"; // not 10 min: a closed page's tmux clients piled up to 39 in one run (12-25; a job is killed at 64 processes)
const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");

const { tmux, stop: stopTmux } = testTmux(null, "phi-hub"); // the server the terminal host this process starts looks at
const token = "m".repeat(32), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
useBrowser(process.env.PHI_TEST_BROWSER); // "webkit": the engine of Phi.app and the iPad
let hub, base, outside, beat;
// The hub drops a session that stops reporting, so every stand-in reports again each few seconds.
const live = new Map();
const put = (id, name, pid) => (live.set(id, [name, pid]), send(id, name, pid));
const send = (id, name, pid) => fetch(`${base}/agent/${id}`, { method: "PUT", headers, body: JSON.stringify({ name, pid, named: true, cwd: dir, busy: false, messages: [{ id: "1", role: "user", text: `chat of ${name}` }] }) });
// A stand-in Pi: prints its name, then echoes what is typed.
const add = async (id, name) => {
	tmux("new-session", "-d", "-s", name, `echo screen of ${name}; exec cat`);
	await put(id, name, Number(tmux("list-panes", "-t", `=${name}:`, "-F", "#{pane_pid}")));
};
const clients = name => tmux("list-clients", "-t", `=${name}`, "-F", "#{client_pid}").split("\n").filter(Boolean).length;
const until = async (f, what, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 100))) if (await f()) return; assert.fail(`timed out: ${what}`); };

test.before(async () => {
	if (skip) return;
	hub = await step("the hub starts", startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: join(dir, "p"), termSocket: join(dir, "t.sock") })); base = `http://127.0.0.1:${hub.port}`;
	execFileSync("tmux", ensureServerArgs()); // the options the live server has
	await step("two sessions start", (async () => { await add("A", "alpha"); await add("B", "beta"); })());
	outside = spawn("sleep", ["900"], { stdio: "ignore" });
	await put("O", "loose", outside.pid);
	beat = setInterval(() => { for (const [id, [name, pid]] of live) void send(id, name, pid).catch(() => {}); }, 3000);
});
test.after(async () => {
	if (skip) return;
	clearInterval(beat); outside?.kill();
	await fetch(`${base}/api/term/quit`, { method: "POST", headers }).catch(() => {});
	stopTmux();
	await hub?.close();
});

const VIEW = { iphone: { width: 402, height: 874 }, ipad: { width: 1180, height: 820 }, mac: { width: 1440, height: 900 } };
async function open(t, device, mode, session = "A") {
	// Playwright's WebKit stops answering about a second after today's page loads with its service worker (12-24; the same on
	// main without the terminal view, cause not known), so the worker is off there. Chromium runs with it.
	const page = await newPage(t, { viewport: VIEW[device], hasTouch: device !== "mac", ...(process.env.PHI_TEST_BROWSER === "webkit" ? { serviceWorkers: "block" } : {}) }), errors = [];
	page.setDefaultTimeout(10000);
	page.on("pageerror", e => errors.push(e.message));
	await page.addInitScript(([mode, session]) => { if (localStorage.phiRemoteSession) return; localStorage.phiRemoteSession = session; if (mode === "terminal") localStorage.phiMiddle = "terminal"; }, [mode, session]);
	await page.goto(`${base}/v1/#token=${token}`);
	await page.locator('#sessions [data-id="B"]').waitFor({ state: "attached" });
	return { page, errors };
}
const middle = (page, mode) => page.evaluate(mode => mode === "terminal" ? window.__termView?.text() ?? "" : document.getElementById("chat").innerText, mode);
const shows = (page, mode, name) => until(async () => (await middle(page, mode)).includes(`${mode === "terminal" ? "screen" : "chat"} of ${name}`), `${mode} of ${name}`);
const click = (page, id) => page.locator(`#sessions .row[data-id="${id}"]`).click();
const rowIds = page => page.$$eval("#sessions .row[data-id]", r => r.map(x => x.dataset.id));

for (const device of ["ipad", "mac"]) for (const mode of ["chat", "terminal"]) {
	const name = s => `${device}, ${mode}: ${s}`;
	test(name("click and switch show that session; no duplicate rows"), { skip }, async t => {
		const { page, errors } = await open(t, device, mode);
		await shows(page, mode, "alpha");
		for (const [id, who] of [["B", "beta"], ["A", "alpha"], ["B", "beta"]]) { await click(page, id); await shows(page, mode, who); }
		assert.equal(await page.locator("#title").innerText(), "beta");
		assert.equal(await page.locator("#sessions .row.on").getAttribute("data-id"), "B");
		const ids = await rowIds(page);
		assert.deepEqual(ids, [...new Set(ids)], "one row per session");
		assert.equal(await page.locator("#chat").isVisible(), mode === "chat");
		assert.equal(await page.locator("#form").isVisible(), mode === "chat");
		assert.deepEqual(errors, []);
	});
	test(name("a reload comes back to the last session"), { skip }, async t => {
		const { page, errors } = await open(t, device, mode);
		await click(page, "B"); await shows(page, mode, "beta");
		await page.reload(); await shows(page, mode, "beta");
		assert.deepEqual(errors, []);
	});
	test(name("new session shows the new-chat page, a click leaves it"), { skip }, async t => {
		const { page, errors } = await open(t, device, mode);
		await shows(page, mode, "alpha");
		await page.click("#newSession");
		await page.waitForFunction(() => document.getElementById("title").textContent === "New chat");
		assert.ok(await page.locator("#input").isVisible(), "the first message is typed in the input box");
		await click(page, "A"); await shows(page, mode, "alpha");
		assert.deepEqual(errors, []);
	});
	test(name("the row menu opens; a closed session's row goes and the shown one stays"), { skip }, async t => {
		const { page, errors } = await open(t, device, mode);
		await shows(page, mode, "alpha");
		const id = `C-${device}-${mode}`; await add(id, id);
		await page.locator(`#sessions [data-id="${id}"]`).waitFor();
		// Held: a row that is not open has no menu button (12-27, flow-wide-one-look).
		await page.locator(`#sessions [data-id="${id}"]`).dispatchEvent("touchstart");
		await page.locator(`#sheetBody [data-close="${id}"]`).waitFor();
		await page.evaluate(() => sheet(""));
		live.delete(id); await fetch(`${base}/agent/${id}`, { method: "DELETE", headers }); tmux("kill-session", "-t", `=${id}`);
		await page.locator(`#sessions [data-id="${id}"]`).waitFor({ state: "detached" });
		await shows(page, mode, "alpha");
		assert.deepEqual(errors, []);
	});
}

for (const device of ["ipad", "mac"]) {
	test(`${device}: typing goes to that session's Pi; one terminal per session across clicks and a reload`, { skip }, async t => {
		const { page } = await open(t, device, "terminal");
		await shows(page, "terminal", "alpha");
		// Earlier cases' closed pages leave clients that go after PHI_TERM_VIEW_MS: count only once they are gone (nightly 12-25).
		await until(() => clients("alpha") === 1, "only this page's terminal is left");
		const before = clientPids("alpha");
		await page.evaluate(() => window.__termView.focus());
		await page.keyboard.type(`typed-${device}\n`);
		await until(() => tmux("capture-pane", "-p", "-t", "=alpha:").includes(`typed-${device}`), "the typed text in alpha");
		assert.ok(!tmux("capture-pane", "-p", "-t", "=beta:").includes(`typed-${device}`), "only in alpha");
		for (let i = 0; i < 3; i++) { await click(page, "B"); await shows(page, "terminal", "beta"); await click(page, "A"); await shows(page, "terminal", "alpha"); }
		await page.reload(); await shows(page, "terminal", "alpha");
		assert.equal(clientPids("alpha"), before, "clicks and a reload reuse the terminal");
	});
	test(`${device}: a session outside tmux says so and offers chat; no second Pi`, { skip }, async t => {
		const { page } = await open(t, device, "terminal");
		await shows(page, "terminal", "alpha");
		const tabs = async () => (await (await fetch(`${base}/api/term/tabs`, { headers })).json()).length, before = await tabs();
		await click(page, "O");
		await page.locator("#termView [data-term-chat]").click();
		await shows(page, "chat", "loose");
		assert.equal(await tabs(), before, "no shell with a resume line was opened");
		await click(page, "B"); await shows(page, "terminal", "beta");
	});
}
for (const device of ["ipad", "mac"]) {
	test(`${device}: what an action puts in the message box shows under the terminal, sends, and the box goes away`, { skip }, async t => {
		const { page, errors } = await open(t, device, "terminal");
		await shows(page, "terminal", "alpha");
		// As snip, voice, 4u and a restored draft do: set the text, tell the page.
		await page.evaluate(() => { const i = document.getElementById("input"); i.value = "from an action"; i.dispatchEvent(new Event("input", { bubbles: true })); i.focus(); });
		assert.ok(await page.locator("#input").isVisible()); assert.ok(await page.locator("#termView").isVisible(), "the terminal stays");
		assert.equal(await page.evaluate(() => document.activeElement.id), "input");
		const sent = page.waitForRequest(r => r.method() === "POST" && /\/api\/sessions\/A\/prompt/.test(r.url()));
		await page.evaluate(() => document.getElementById("form").requestSubmit());
		assert.match((await sent).postData(), /from an action/);
		await page.locator("#input").waitFor({ state: "hidden" });
		assert.deepEqual(errors, []);
	});
	test(`${device}: a terminal that opens late does not take the focus from a field`, { skip }, async t => {
		const { page } = await open(t, device, "terminal");
		await shows(page, "terminal", "alpha");
		await page.route("**/api/term/open-session", async r => { await new Promise(ok => setTimeout(ok, 800)); await r.continue(); });
		await click(page, "B");
		await page.evaluate(() => { sheet("Rename", '<input id="late">'); document.getElementById("late").focus(); });
		await shows(page, "terminal", "beta"); await page.waitForTimeout(200);
		assert.equal(await page.evaluate(() => document.activeElement.id), "late");
	});
	test(`${device}: a session opened as chat has a way back to its terminal`, { skip }, async t => {
		const { page } = await open(t, device, "terminal");
		// Refused in the page, not with page.route: that sometimes missed the request, so the terminal opened (#283).
		await page.evaluate(() => { const own = window.fetch; window.fetch = (url, o) => String(url).includes("/api/term/open-session") ? Promise.reject(new TypeError("Failed to fetch")) : own(url, o); window.__allowOpen = () => { window.fetch = own; }; });
		await click(page, "B"); await page.locator("#termView [data-term-chat]").click(); await shows(page, "chat", "beta");
		await page.evaluate(() => window.__allowOpen());
		await page.locator("#termBack").click(); await shows(page, "terminal", "beta");
		assert.equal(await page.locator("#termBack").isVisible(), false);
	});
	test(`${device}: Settings, This device turns it on and off; off loads no terminal at all`, { skip }, async t => {
		const { page, errors } = await open(t, device, "chat"), asked = [];
		page.on("request", r => { if (/\/(api\/)?term\//.test(r.url())) asked.push(r.url()); }); page.on("websocket", w => { if (/\/term\//.test(w.url())) asked.push(w.url()); });
		await page.reload(); await shows(page, "chat", "alpha"); await click(page, "B"); await shows(page, "chat", "beta"); await page.waitForTimeout(500);
		assert.deepEqual(asked, [], "off: no engine, no terminal call, no socket");
		const flip = async on => { await page.evaluate(() => { const r = termRow(); r.id = "probeRowBox"; document.body.append(r); }); assert.equal(await page.locator("#probeRowBox [role=switch]").getAttribute("aria-checked"), String(!on)); await page.evaluate(() => { document.querySelector("#probeRowBox [role=switch]").click(); document.getElementById("probeRowBox").remove(); }); };
		await flip(true); await shows(page, "terminal", "beta");
		await flip(false); await shows(page, "chat", "beta");
		assert.equal(await page.locator("#termView").isVisible(), false);
		assert.deepEqual(errors, []);
	});
}

// A stand-in Pi that asks for modified keys as Pi does, prints numbered lines and coloured text, and writes down every byte it gets.
const keysFile = join(dir, "keys"), keysPi = join(dir, "keys.cjs");
writeFileSync(keysPi, `const fs = require("node:fs"); process.stdin.setRawMode(true); process.stdout.write("\\x1b[>4;2m\\x1b[?2004h");
for (let i = 1; i <= 300; i++) console.log("line " + i + "."); process.stdout.write("\\x1b[31mred \\x1b[38;2;10;200;30mgreen\\x1b[0m screen of keys");
process.stdin.on("data", d => fs.appendFileSync(${JSON.stringify(keysFile)}, d));`);
const got = () => existsSync(keysFile) ? readFileSync(keysFile, "utf8") : "";
async function openKeys(t) {
	if (!live.has("K")) { tmux("new-session", "-d", "-s", "keys", "-x", "100", "-y", "30", `exec '${process.execPath}' '${keysPi}'`); await until(() => tmux("capture-pane", "-p", "-t", "=keys:").includes("screen of keys"), "the stand-in runs"); await put("K", "keys", Number(tmux("list-panes", "-t", "=keys:", "-F", "#{pane_pid}"))); }
	const { page, errors } = await open(t, "mac", "terminal", "K");
	await shows(page, "terminal", "keys"); await page.evaluate(() => window.__termView.focus());
	return { page, errors };
}
/** A second client on the same session, as Otty is: raw bytes in, no page. */
async function otherClient(t) {
	const { id } = await (await fetch(`${base}/api/term/open-session`, { method: "POST", headers, body: JSON.stringify({ id: "K", device: "otty" }) })).json();
	const ws = new WebSocket(`ws://127.0.0.1:${hub.port}/api/term/ws/${id}?token=${token}`); let seen = ""; ws.onmessage = e => { seen += e.data; };
	await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; }); t.after(() => ws.close());
	await until(() => seen.includes("screen of keys"), "the second client is attached");
	return { send: d => ws.send(JSON.stringify({ t: "i", d })), size: (cols, rows) => ws.send(JSON.stringify({ t: "r", cols, rows })), seen: () => seen };
}
// Four events, not one per 400 px: each waits for a frame, and a browser without a GPU takes 100 to 300 ms for one (12-26).
const wheel = async (page, dy) => { for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, dy / 4); await page.waitForTimeout(30); } };
const typed = async (press, want, what) => { const from = got().length; await press(); await until(() => got().length >= from + want.length, `${what}: got ${JSON.stringify(got().slice(from))}`, 5000); assert.equal(got().slice(from), want, what); };
test("mac: letters, Enter, Shift+Enter, Esc, Ctrl+C and Chinese reach Pi as they do from Otty", { skip }, async t => {
	const { page, errors } = await openKeys(t), press = k => () => page.keyboard.press(k);
	await typed(() => page.keyboard.type("hello"), "hello", "letters");
	await typed(press("Enter"), "\r", "Enter");
	await typed(press("Shift+Enter"), "\x1b[13;2u", "Shift+Enter");
	await typed(press("Escape"), "\x1b", "Esc");
	// tmux turns a plain client's \x03 into this for a program that asked for modified keys: the same bytes as from Otty.
	const plain = got().length; const other = await otherClient(t); other.send("\x03"); await until(() => got().length > plain, "Ctrl+C from the other client");
	assert.equal(got().slice(plain), "\x1b[99;5u");
	await typed(press("Control+c"), "\x1b[99;5u", "Ctrl+C");
	await typed(press("ArrowUp"), "\x1b[A", "Up");
	await typed(async () => {
		if (process.env.PHI_TEST_BROWSER === "webkit") return page.evaluate(() => {
			const el = document.activeElement, ev = (n, data) => el.dispatchEvent(new CompositionEvent(n, { data, bubbles: true }));
			ev("compositionstart", ""); ev("compositionupdate", "ni"); ev("compositionend", "你好");
		});
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
		await cdp.send("Input.insertText", { text: "你好" });
	}, "你好", "Chinese, once, without the half-typed letters");
	assert.deepEqual(errors, []);
});
const onScreen = page => page.evaluate(() => window.__termView.screen());
test("mac: the wheel scrolls back through the session's history and sends Pi nothing; typing returns to the end", { skip }, async t => {
	const { page } = await openKeys(t), from = got().length;
	await page.locator(".term-one:not([hidden]) canvas").hover();
	await wheel(page, -4000);
	await until(async () => /line 1\d\d\./.test(await onScreen(page)) && !(await onScreen(page)).includes("screen of keys"), "older lines show", 5000);
	assert.equal(got().slice(from), "", "no key was sent to Pi");
	await typed(() => page.keyboard.type("x"), "x", "the first key typed reaches Pi");
	await until(async () => (await onScreen(page)).includes("screen of keys"), "back at the end", 5000);
});
// tools 12-24: the wheel put tmux in copy mode, which every client of the session shares, so keys typed in Otty were lost.
// The page may keep the focus (another device types) or never have it (macOS scrolls a window under the pointer).
for (const focused of [true, false]) test(`mac: after a wheel scroll in the page (${focused ? "focused" : "not focused"}), every key typed in another client reaches Pi`, { skip }, async t => {
	const { page } = await openKeys(t), other = await otherClient(t);
	if (!focused) await page.evaluate(() => document.activeElement.blur());
	const drawn = other.seen().length;
	await page.locator(".term-one:not([hidden]) canvas").hover();
	await wheel(page, -4000);
	await until(async () => /line 1\d\d\./.test(await onScreen(page)), "older lines show", 5000);
	assert.equal(tmux("display-message", "-p", "-t", "=keys:", "#{pane_in_mode}"), "0", "the session itself is not scrolled");
	assert.doesNotMatch(other.seen().slice(drawn), /line 1\d\d\./, "the other client's screen does not move");
	await typed(async () => { for (const c of "quick") other.send(c); }, "quick", "keys from the other client");
	const place = await onScreen(page);
	writeFileSync(tmux("display-message", "-p", "-t", "=keys:", "#{pane_tty}"), `\r\nnew output ${focused}`);
	await until(() => page.evaluate(w => window.__termView.text().includes(w), `new output ${focused}`), "the live terminal has the new output");
	assert.equal(await onScreen(page), place, "the page keeps its place");
	const box = await page.locator(".term-hist canvas").boundingBox();
	await page.evaluate(() => { window.__copied = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async s => { window.__copied.push(s); }, write: async i => { window.__copied.push(await (await i[0].getType("text/plain")).text()); } } }); });
	await page.mouse.move(box.x + 3, box.y + 40); await page.mouse.down(); await page.mouse.move(box.x + 200, box.y + 40, { steps: 8 }); await page.mouse.up();
	await until(() => page.evaluate(() => /line 1\d\d/.test(window.__copied.at(-1) || "")), "text from the history is copied", 5000);
	await wheel(page, 10000);
	await until(async () => (await onScreen(page)).includes(`new output ${focused}`), "the end of the history is the live screen", 5000);
	assert.equal(await page.locator(".term-hist").count(), 0);
	await typed(() => page.keyboard.type("z"), "z", "typing in the page goes to Pi again");
});
// tools 12-24: the history is a second terminal that never got Pi's modes, so a paste of two lines there could submit the first.
test("mac: a paste and an arrow key in the history reach Pi as from the live terminal", { skip }, async t => {
	const { page } = await openKeys(t), tty = tmux("display-message", "-p", "-t", "=keys:", "#{pane_tty}");
	const inHistory = async () => {
		await page.locator(".term-one:not([hidden]) canvas").last().hover();
		await wheel(page, -4000);
		await page.locator(".term-hist canvas").waitFor();
		const box = await page.locator(".term-hist canvas").boundingBox();
		await page.mouse.move(box.x + 3, box.y + 40); await page.mouse.down(); await page.mouse.move(box.x + 200, box.y + 40, { steps: 8 }); await page.mouse.up();
		assert.ok(await page.evaluate(() => !!document.activeElement.closest(".term-hist")), "the history has the focus");
	};
	const live = async what => { await until(async () => await page.locator(".term-hist").count() === 0, `${what} goes back to the live screen`); assert.ok(await page.evaluate(() => !!document.activeElement.closest("#termView")), "and the terminal keeps the focus"); };
	await inHistory();
	await typed(() => page.evaluate(() => { const d = new DataTransfer(); d.setData("text/plain", "one\ntwo"); document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }), "\x1b[200~one\ntwo\x1b[201~", "one bracketed paste");
	await live("a paste");
	writeFileSync(tty, "\x1b[?1h"); t.after(() => writeFileSync(tty, "\x1b[?1l")); // application cursor keys on
	await page.waitForTimeout(300);
	const from = got().length; await page.keyboard.press("ArrowUp"); await until(() => got().length >= from + 3, "an arrow key in the live terminal"); const want = got().slice(from);
	assert.equal(want, "\x1bOA");
	await inHistory();
	await typed(() => page.keyboard.press("Shift+Enter"), "\x1b[13;2u", "Shift+Enter from the history");
	await live("Shift+Enter"); await inHistory();
	await typed(() => page.keyboard.press("ArrowUp"), want, "the same arrow key from the history");
	await live("a key");
	// Ctrl+V is the browser's own paste off the Mac: the engine leaves it alone, so the history must not cancel it either.
	await inHistory();
	const before = got().length;
	assert.equal(await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "v", code: "KeyV", ctrlKey: true, bubbles: true, cancelable: true }))), true, "Ctrl+V stays the browser's");
	await live("Ctrl+V"); assert.equal(got().length, before, "and sends no key");
});
// tools 12-25, seen with a real Pi: tmux asks each terminal what it is; a terminal opened again replayed the old questions, and the
// page's new answers were typed into Pi (">1;0;0c>|libghostty8;31;73t").
test("mac: a terminal opened again answers no old question: a reload and a dropped stream type nothing into Pi", { skip }, async t => {
	const { page } = await openKeys(t); await page.waitForTimeout(1000);
	const before = got();
	for (let i = 0; i < 2; i++) { await page.reload(); await shows(page, "terminal", "keys"); await page.waitForTimeout(1000); }
	assert.equal(got().slice(before.length), "", "a reload types nothing");
	await page.evaluate(() => window.__termView.focus()); await typed(() => page.keyboard.type("ok"), "ok", "keys still reach Pi");
});
test("mac: two windows on one session scroll apart; typing in one leaves the other where it is", { skip }, async t => {
	const one = (await openKeys(t)).page, two = (await openKeys(t)).page;
	await one.locator(".term-one:not([hidden]) canvas").hover();
	await wheel(one, -4000);
	await until(async () => /line 1\d\d\./.test(await onScreen(one)), "the first window scrolled back", 5000);
	// The wheel goes on for a few frames: the place counts once it stands still (12-27: 2 of 12 runs were one line off).
	let place; await until(async () => { const was = place; place = await onScreen(one); await new Promise(r => setTimeout(r, 150)); return place === was && place === await onScreen(one); }, "the wheel stands still", 5000);
	assert.doesNotMatch(await onScreen(two), /line 1\d\d\./, "the second window did not scroll");
	await two.evaluate(() => window.__termView.focus());
	await typed(() => two.keyboard.type("two"), "two", "keys from the second window");
	assert.equal(await onScreen(one), place, "the first window keeps its place");
});
test("mac: selected text is copied", { skip }, async t => {
	const { page } = await openKeys(t);
	await page.evaluate(() => { window.__copied = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async s => { window.__copied.push(s); }, write: async () => {} } }); });
	const box = await page.locator(".term-one:not([hidden]) canvas").boundingBox();
	await page.mouse.move(box.x + 3, box.y + 40); await page.mouse.down(); await page.mouse.move(box.x + 200, box.y + 40, { steps: 8 }); await page.mouse.up();
	await until(() => page.evaluate(() => /line 2\d\d/.test(window.__copied.at(-1) || "")), "the line is on the clipboard", 5000);
});
test("mac: with a second client attached, the size follows the one used last and its colours stay", { skip }, async t => {
	const { page } = await openKeys(t), size = () => tmux("display-message", "-p", "-t", "=keys:", "#{window_width}x#{window_height}");
	const colours = () => tmux("capture-pane", "-e", "-p", "-t", "=keys:").split("\n").find(l => l.includes("screen of keys"));
	const before = colours(), options = tmux("show-options", "-g");
	assert.match(before, /\x1b\[31m/); assert.match(before, /38;2;10;200;30/);
	const other = await otherClient(t); other.size(90, 25); other.send("o");
	await until(() => /^90x2\d$/.test(size()), `the other client's size: ${size()}`);
	await until(() => /31m/.test(other.seen()) && /38;2;10;200;30/.test(other.seen()), "the other client gets both colours");
	await page.keyboard.type("p");
	await until(() => !size().startsWith("90x"), `back to the page's size: ${size()}`);
	assert.equal(colours(), before); assert.equal(tmux("show-options", "-g"), options, "the page changes no tmux option");
});
test("mac: closing the page leaves the Pi running", { skip }, async t => {
	const { page } = await openKeys(t), pid = tmux("list-panes", "-t", "=keys:", "-F", "#{pane_pid}");
	await page.close();
	await new Promise(r => setTimeout(r, 500));
	assert.equal(tmux("list-panes", "-t", "=keys:", "-F", "#{pane_pid}"), pid); process.kill(Number(pid), 0);
});
test("two windows of one browser each keep their own terminal", { skip }, async t => {
	const one = (await open(t, "mac", "terminal")).page; await shows(one, "terminal", "alpha");
	const two = await one.context().newPage(); await two.goto(`${base}/v1/#token=${token}`); await shows(two, "terminal", "alpha");
	const id = p => p.evaluate(() => sessionStorage.phiTermDevice);
	assert.notEqual(await id(one), await id(two));
});
// tools 12-25 (v2 milestone 4): today's split (Cmd+D) with a terminal in each pane.
const paneText = (page, side) => page.evaluate(side => { const v = termViews.get(side ? termSide : termShown), b = v?.t?.buffer.active, out = []; if (b && v.el.parentNode === (side ? termSideStage : termStage) && v.el.offsetHeight) for (let y = 0; y < b.length; y++) out.push(b.getLine(y)?.translateToString(true) ?? ""); return out.join("\n"); }, side);
const both = (page, focused, other) => until(async () => (await paneText(page, false)).includes(`screen of ${focused}`) && (await paneText(page, true)).includes(`screen of ${other}`), `${focused} focused, ${other} beside it`);
const clientPids = name => tmux("list-clients", "-t", `=${name}`, "-F", "#{client_pid}");
const pane = name => tmux("capture-pane", "-p", "-t", `=${name}:`);
async function split(t, device) {
	// The host keeps a closed page's terminal for a while: those of earlier tests go first, so every client counted is this page's.
	for (const name of ["alpha", "beta"]) { if (clients(name)) tmux("detach-client", "-s", `=${name}`); await until(() => clients(name) === 0, `no earlier terminal on ${name}`); }
	const { page, errors } = await open(t, device, "terminal"); await shows(page, "terminal", "alpha");
	await page.keyboard.press("Meta+D");
	await page.locator(".term-side .term-note", { hasText: "Pick a session for this pane" }).waitFor();
	assert.equal(clients("alpha"), 1, "the same session is shown once");
	await click(page, "B"); await both(page, "beta", "alpha");
	return { page, errors };
}
for (const device of ["ipad", "mac"]) {
	test(`${device}: a split shows two terminals; a focus switch opens none, and keys go only to the focused one`, { skip }, async t => {
		const { page, errors } = await split(t, device), a = clientPids("alpha"), b = clientPids("beta"), mark = `${device}${Date.now() % 1e5}`;
		await page.evaluate(() => window.__termView.focus()); await page.keyboard.type(`${mark}b`);
		await until(() => pane("beta").includes(`${mark}b`), "typed into beta"); assert.ok(!pane("alpha").includes(mark), "alpha got nothing");
		await page.keyboard.press("Meta+BracketLeft"); await both(page, "alpha", "beta");
		await page.evaluate(() => window.__termView.focus()); await page.keyboard.type(`${mark}a`);
		await until(() => pane("alpha").includes(`${mark}a`), "typed into alpha"); assert.ok(!pane("beta").includes(`${mark}a`), "beta got nothing");
		await page.locator(".term-side canvas").first().click(); await both(page, "beta", "alpha");
		assert.deepEqual([clientPids("alpha"), clientPids("beta")], [a, b], "no terminal was opened again");
		assert.deepEqual(errors, []);
	});
	test(`${device}: each split terminal has its pane's size; closing a pane leaves the other connected; a reload keeps both`, { skip }, async t => {
		const { page } = await split(t, device);
		const fits = () => until(async () => { const s = await page.evaluate(() => [termShown, termSide].map(id => { const t = termViews.get(id)?.t; return `${t?.cols}x${t?.rows}`; })); return ["beta", "alpha"].every((n, i) => tmux("list-clients", "-t", `=${n}`, "-F", "#{client_width}x#{client_height}").trim() === s[i]); }, "each tmux client has its pane's size");
		await fits();
		if (device === "ipad") { // half a page is narrower than the key row: it scrolls to its last key
			await page.locator('[data-term-key="photo"]').scrollIntoViewIfNeeded();
			assert.ok(await page.evaluate(() => { const k = document.querySelector('[data-term-key="photo"]').getBoundingClientRect(), p = termBox.getBoundingClientRect(); return k.right <= p.right + 1 && k.left >= p.left; }), "the Photo key can be reached");
		}
		const cols = () => page.evaluate(() => termNow().t.cols), half = await cols();
		await page.setViewportSize({ width: VIEW[device].width - 160, height: 760 }); await until(async () => await cols() < half, "the pane is narrower"); await fits();
		await page.setViewportSize(VIEW[device]); await until(async () => await cols() === half, "the first size again");
		await page.reload(); await both(page, "beta", "alpha");
		const a = clientPids("alpha"); await page.evaluate(() => wsClosePane());
		await shows(page, "terminal", "alpha"); await until(async () => await cols() > half, "one pane at full width");
		assert.equal(clientPids("alpha"), a, "still the same terminal"); tmux("has-session", "-t", "=beta");
	});
}
// The gate of #295 (12-25) once left a pane at half width after its neighbour closed: ghostty-web's fit() skips every call in the
// 50 ms after a resize, and nothing asked again. Two size changes in a row must end at the last size.
test("a terminal whose pane changes size twice in a row ends at the last size", { skip }, async t => {
	const { page } = await open(t, "mac", "terminal"); await shows(page, "terminal", "alpha"); await page.waitForTimeout(300);
	const [full, half, end] = await page.evaluate(async () => {
		const cols = () => termNow().t.cols, frames = async () => { for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame); }, full = cols();
		termStage.style.width = "50%"; while (cols() === full) await frames();
		const half = cols(); termStage.style.width = ""; await new Promise(r => setTimeout(r, 1000));
		return [full, half, cols()];
	});
	assert.ok(half < full, `${half} of ${full} columns in half the width`); assert.equal(end, full, "back at the full width");
});
test("iphone keeps chat even when the switch is on", { skip }, async t => {
	const { page } = await open(t, "iphone", "terminal");
	await shows(page, "chat", "alpha");
	assert.equal(await page.locator("#chat").isVisible(), true);
});
