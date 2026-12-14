// @area ui-mac @speed pr
// @passes-on-base the test followed Pi 1.9 (Working spinner in the editor border) and the repo split (raw status, no strip plugin); no code changed
// brook 11-10 (Mac TUI jitter: the Pi terminal UI jumps and flickers): "it happens so many times, must be fixed, and
// everything deployed or changed should pass this kind of test."
// A real Pi TUI (InteractiveMode, tuiMode "regular" like brook's settings) with every listed phi plugin, a faux model,
// and 30 turns of history so the transcript scrolls. Every byte written to the terminal is replayed into a virtual
// screen. Per scenario: no full redraws (clear screen); no row that moves up or down while only text changed; no writes
// at all while nothing changes; a spinner tick repaints one row. Rows above the input may appear or go away (brook 11-05:
// no reserved blank rows), but at most twice per turn: once when the turn starts, once when it ends.
// Runs in `npm run check` and the deploy gate (scripts/deploy-gate.mjs, "tui jitter").
import assert from "node:assert/strict";
import test from "node:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { startRecordedPi, until, FULL_CLEAR } from "../helpers/tui-recorder.mjs";
import { shiftedRows } from "../helpers/virtual-screen.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("the Mac TUI does not jump: no full redraws, no shifted rows, no idle writes, one row per spinner tick (brook 11-10)", { timeout: 90_000 }, async (t) => {
	const r = await startRecordedPi({ history: 30 });
	t.after(() => r.stop());
	const { mode, probe, faux } = r;
	const session = r.runtime.session;
	session.agent.state.model = faux.getModel();
	await until(() => probe.ctx && r.writes.length > 0, 10_000, "first paint");
	await sleep(300); // startup repaints settle
	// Height of the rows between the chat and the input: Pi's Working loader plus the widgets above the input.
	// pi 1.9: the Working spinner can ride in the editor's top border (activeStatusIndicator); statusContainer may stay empty.
	const working = () => !!mode.activeStatusIndicator;
	const chrome = () => mode.statusContainer.render(120).length + mode.widgetContainerAbove.render(120).length;
	let prev = r.screen.screen(), prevRaw = r.screen.raw().join("\n"), prevChrome = chrome();
	let m;
	const reset = () => (m = { writes: 0, bytes: 0, full: 0, shifts: 0, same: 0, toggles: 0, maxRows: 0, frames: [] });
	reset();
	r.setOnWrite((d) => {
		const cur = r.screen.screen(), raw = r.screen.raw().join("\n"), h = chrome();
		const same = raw === prevRaw; prevRaw = raw;
		const changed = cur.filter((l, i) => l !== prev[i]).length;
		m.writes++; m.bytes += d.length; (m.raw ??= []).length < 4 && m.raw.push(JSON.stringify(d).slice(0, 300));
		if (FULL_CLEAR.test(d)) m.full++;
		// Pi follows each frame with a separate cursor move (IME position); only frames count as repaints.
		if (!d.includes("\x1b[?2026h")) { prev = cur; prevChrome = h; return; }
		const sh = shiftedRows(prev, cur);
		m.shifts += sh;
		if (same) m.same++;
		if (h !== prevChrome) m.toggles++;
		m.frames.push({ d: process.env.JIT_DEBUG || m.frames.length < 4 ? d.slice(0, 300) : undefined, chrome: h, changed, bytes: d.length, shifts: sh, toggled: h !== prevChrome });
		prev = cur; prevChrome = h;
	});
	const results = {};
	const scenario = (name) => { const out = m; reset(); results[name] = out; return out; };
	const ui = probe.ctx.ui;

	// Idle, nothing changing: not one byte for 5.5 s (the slowest phi status timer is 5 s).
	await sleep(5_500);
	const idle = scenario("idle 5s");

	// Busy: Pi's Working spinner ticks; each tick repaints one row.
	let release; const gate = new Promise((res) => (release = res)); t.after(() => release());
	faux.setResponses([async () => { await gate; return fauxAssistantMessage("done"); }]);
	const turn = session.prompt("hi");
	await until(working, 10_000, "Working loader");
	await sleep(300);
	reset();
	await until(() => m.frames.length >= 20, 10_000, "20 spinner frames");
	const busy = scenario("busy spinner");

	// A status change while busy (a chat wait): text only. brook 12-10 (repo split): the base has no strip plugin, so Pi shows
	// the raw status in its footer; phi-personal's strip turns it into "waiting on phi-bell" in the Working row.
	ui.setStatus("phi-chat-waits", "phi-bell");
	await until(() => r.screen.screen().some((l) => l.includes("phi-bell")), 5_000, "wait shown");
	reset();
	await until(() => m.frames.length >= 10, 10_000, "10 frames");
	const chatWait = scenario("chat wait in spinner row");
	ui.setStatus("phi-chat-waits", undefined);
	release(); await turn;
	await until(() => !working(), 5_000, "turn end");
	await sleep(300);
	reset();

	// The 4u strip: shown, then its text changes with the same row count.
	const strip = (rows) => () => ({ render: (w) => ["── 4u", ...rows].map((l) => l.slice(0, w)), invalidate() {} });
	ui.setWidget("foryou-live", strip(["1 first ask"]));
	await until(() => r.screen.screen().some((l) => l.includes("1 first ask")), 5_000, "strip");
	reset();
	ui.setWidget("foryou-live", strip(["1 first ask, updated"]));
	await until(() => r.screen.screen().some((l) => l.includes("updated")), 5_000, "strip update");
	await sleep(100);
	const stripUpdate = scenario("4u strip update");

	// Typing 40 characters.
	for (const ch of "hello brook, the screen holds still now.") { mode.ui.handleTerminalInput(ch); await sleep(5); }
	await until(() => r.screen.screen().some((l) => l.includes("holds still now.")), 5_000, "typed text");
	await sleep(100);
	const typing = scenario("typing 40 chars");

	// Footer refresh: health line and the jobs text change (the jobs row is already showing).
	// brook 12-03: the row is the phone strip (core/strip-line.ts); job counts come from the background plugin, so a wait drives it here.
	ui.setStatus("phi-chat-waits", "wait-a");
	await until(() => r.screen.screen().some((l) => l.includes("wait-a")), 5_000, "wait row");
	await sleep(100);
	reset();
	ui.setStatus("phi-health", "rest at 23:00");
	ui.setStatus("phi-chat-waits", "wait-b");
	await until(() => r.screen.screen().some((l) => l.includes("wait-b")) && r.screen.screen().some((l) => l.includes("rest at 23:00")), 5_000, "footer text");
	await sleep(100);
	const footer = scenario("footer refresh");

	// One realistic turn: a job runs, the turn starts, calls a tool, the job ends, a wait comes and goes, the agent ends,
	// and the wait flaps (ends and is back within a second). The rows above the input change height at most twice.
	let release2; const gate2 = new Promise((res) => (release2 = res)); t.after(() => release2());
	faux.setResponses([fauxAssistantMessage(fauxToolCall("nope", {}), { stopReason: "toolUse" }), async () => { await gate2; return fauxAssistantMessage("ok"); }]);
	reset();
	const turn2 = session.prompt("go");
	await until(() => faux.state.callCount >= 2, 10_000, "second model call");
	ui.setStatus("phi-background", undefined);
	await sleep(100);
	ui.setStatus("phi-chat-waits", "phi-bell");
	await sleep(100);
	ui.setStatus("phi-chat-waits", undefined);
	await sleep(100);
	ui.setStatus("phi-chat-waits", "phi-bell");
	await sleep(100);
	release2(); await turn2;
	await until(() => !working(), 5_000, "turn end");
	await sleep(200);
	ui.setStatus("phi-chat-waits", undefined);
	await sleep(300);
	ui.setStatus("phi-chat-waits", "phi-bell");
	await sleep(1_500);
	const realTurn = scenario("one realistic turn");

	const table = Object.entries(results).map(([k, v]) => `  ${k.padEnd(26)} writes ${String(v.writes).padStart(3)}  frames ${String(v.frames.length).padStart(3)}  bytes ${String(v.bytes).padStart(6)}  full ${v.full}  shifts ${v.shifts}  unchanged ${v.same}  height toggles ${v.toggles}  max rows/frame ${Math.max(0, ...v.frames.map((f) => f.changed))}`);
	console.log("tui-jitter:\n" + table.join("\n"));
	if (process.env.JIT_DEBUG) for (const k of ["typing 40 chars", "one realistic turn"]) for (const f of results[k].frames) if (!f.changed || f.toggled) console.log(k, f.chrome, f.changed, JSON.stringify(f.d).slice(0, 200));

	for (const [name, v] of Object.entries(results)) assert.equal(v.full, 0, `${name}: full redraws`);
	/* 11-09: failed once (2 writes) in check-7 only; not reproduced alone or under CPU load. Show what was written. */
	// 11-17: the one idle write in the full suite was a lone cursor move ("\x1b[1G"), nothing drawn; those do not count.
	const cursorOnly = w => /^(?:\x1b\[\d*[GHABCD])+$/.test(JSON.parse(w));
	const drawn = idle.writes - (idle.raw ?? []).filter(cursorOnly).length;
	assert.equal(drawn, 0, "idle: nothing changes, nothing is written: " + JSON.stringify(idle.raw ?? []) + " " + JSON.stringify(idle.frames.map(f => ({ bytes: f.bytes, changed: f.changed, toggled: f.toggled, chrome: f.chrome }))).slice(0, 1500));
	for (const [name, v] of Object.entries({ busy, chatWait, stripUpdate, typing, footer })) {
		assert.equal(v.shifts, 0, `${name}: rows moved while only text changed`);
		assert.equal(v.toggles, 0, `${name}: rows above the input changed height`);
		assert.equal(v.same, 0, `${name}: frames written whose screen equals the previous screen`);
	}
	for (const f of [...busy.frames, ...chatWait.frames]) {
		assert.ok(f.changed <= 1, `a spinner tick repaints only its row (${f.changed} rows)`);
		assert.ok(f.bytes <= 400, `a spinner tick writes one line (${f.bytes} bytes)`);
	}
	assert.ok(realTurn.toggles <= 2, `one turn changes the height above the input at most twice (start, end); saw ${realTurn.toggles}`);
});
