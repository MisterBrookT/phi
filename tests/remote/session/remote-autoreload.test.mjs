// User request (2026-02-14): restartProcess sets PHI_RESTARTING immediately before shutdown and fresh processes do not inherit it.
// @area relay/pins @speed commit
// @passes-on-base config PR 2a: fixture moved from the old accounts.json/knobs form to config.json (strict schema), behavior unchanged
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createAutoReload, loadedVersion, phiCodeVersion, RELOAD_ASKED, restartProcess } from "../../../plugins/remote/session/remote-autoreload.ts";
import { setKnobs, tempKnobsHome } from "../../helpers/knobs-file.mjs";
tempKnobsHome();
import { BACKGROUND_STATE_QUERY, backgroundState } from "../../../plugins/core/background-state.ts";

test("phiCodeVersion changes when plugins/ files change, not other files", async t => {
  const root = await mkdtemp(join(tmpdir(), "phi-version-"));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  await mkdir(join(root, "plugins"), { recursive: true });
  await mkdir(join(root, "plugins", "nested"), { recursive: true });
  await writeFile(join(root, "plugins", "a.ts"), "a");
  await writeFile(join(root, "plugins", "nested", "b.ts"), "b");
  const first = phiCodeVersion(root);
  await writeFile(join(root, "README.md"), "docs");
  assert.equal(phiCodeVersion(root), first, "files outside plugins/ are ignored");
  await writeFile(join(root, "plugins", "nested", "b.ts"), "bigger");
  assert.notEqual(phiCodeVersion(root), first);
  const second = phiCodeVersion(root);
  await writeFile(join(root, "plugins", "c.ts"), "c");
  assert.notEqual(phiCodeVersion(root), second, "a new file changes the version");
});

const harness = (overrides = {}) => {
  delete globalThis[RELOAD_ASKED]; delete process.env.PHI_RELOAD_TRIED; // each case is its own Pi process
  const state = { version: "v1", ready: true, reloads: 0, logs: [], reads: 0 };
  const auto = createAutoReload({
    version: () => { state.reads++; return state.version; }, ready: () => state.ready,
    reload: () => state.reloads++, log: line => state.logs.push(line), checkMs: 30_000, stableMs: 10_000, ...overrides,
  });
  return { state, auto };
};

// Rule (brook, AGENTS.md before 11-09): don't ask brook before reloading; commit and let remote-autoreload pick it up:
// each session reloads by itself once plugin files are stable (default 2 min) and it is idle with no jobs or questions.
test("auto-reload waits until a code change is stable, then reloads once and logs it", () => {
  const { state, auto } = harness();
  auto.tick(0);
  assert.equal(state.reloads, 0, "unchanged code never reloads");
  state.version = "v2";
  auto.tick(10_000);
  assert.equal(state.reads, 2, "checks at most every 30s");
  auto.tick(30_000); // sees v2
  state.version = "v3"; auto.tick(38_000); // still changing: restart debounce
  auto.tick(46_000);
  assert.equal(state.reloads, 0, "not stable for 10s yet");
  auto.tick(48_000);
  assert.equal(state.reloads, 1);
  assert.match(state.logs[0], /autoreload/);
  auto.tick(200_000);
  assert.equal(state.reloads, 1, "reloads only once");
});

test("auto-reload never fires while busy and retries when ready", () => {
  const { state, auto } = harness();
  state.version = "v2"; state.ready = false;
  auto.tick(30_000); auto.tick(50_000); auto.tick(60_000);
  assert.equal(state.reloads, 0);
  state.ready = true; auto.tick(61_000); // e.g. agent_settled
  assert.equal(state.reloads, 1);
});

test("auto-reload is not fired when a change reverts", () => {
  const { state, auto } = harness();
  state.version = "v2"; auto.tick(30_000);
  state.version = "v1"; auto.tick(40_000); auto.tick(80_000);
  assert.equal(state.reloads, 0);
});

// 2026-12-25 (phi and pi-x separate, agreed with phi-personal): both follow their own link, and one restart loads both. Whoever asks
// first leaves the time under Symbol.for("pi.reload-asked"); the other does not ask while that is under 2 min old.
test("a reload pi-x asked for less than 2 min ago is not asked for again; if it never happened, phi asks", () => {
  const { state, auto } = harness();
  assert.equal(RELOAD_ASKED, Symbol.for("pi.reload-asked"), "the name pi-x uses");
  state.version = "v2"; auto.tick(30_000); globalThis[RELOAD_ASKED] = 35_000;
  auto.tick(45_000); auto.tick(154_000);
  assert.equal(state.reloads, 0);
  auto.tick(155_000);
  assert.equal(state.reloads, 1); assert.equal(globalThis[RELOAD_ASKED], 155_000, "phi leaves its own note");
});

test("phi notes the time before it reloads, so pi-x sees it at once", () => {
  let seen; const { state, auto } = harness({ reload: () => { seen = globalThis[RELOAD_ASKED]; } });
  state.version = "v2"; auto.tick(30_000); auto.tick(40_000);
  assert.equal(seen, 40_000);
});

test("a release that went live while this Pi was starting is not missed", () => {
  const { state, auto } = harness({ loaded: "v0" });
  auto.tick(30_000); auto.tick(40_000);
  assert.equal(state.reloads, 1, "loaded v0, the link already says v1");
});

test("a Pi whose restart brings back the same folder (pinned to a release) does not restart forever", () => {
  const first = harness({ loaded: "pinned" });
  first.auto.tick(30_000); first.auto.tick(40_000); assert.equal(first.state.reloads, 1);
  let version = "v1", reloads = 0; delete globalThis[RELOAD_ASKED];
  const next = createAutoReload({ loaded: "pinned", version: () => version, ready: () => true, reload: () => reloads++, log() {}, checkMs: 30_000, stableMs: 10_000 });
  next.tick(30_000); next.tick(40_000); next.tick(400_000);
  assert.equal(reloads, 0, "same folder, same target: tried once");
  version = "v2"; next.tick(430_000); next.tick(440_000);
  assert.equal(reloads, 1, "a newer release is tried again");
});

// brook 12-25 ("every merge live at once"; more reloads are fine): a release is finished when the link moves, so sessions take it
// 15 s later. A dev checkout is still being written to and keeps the 2 min.
test("a release reaches a session within 25 s of the flip, a dev checkout after 2 min", async () => {
  const { reloadTiming } = await import("../../../plugins/remote/session/remote-autoreload.ts");
  const reloadedAt = (root, flip) => {
    const { state, auto } = harness(reloadTiming(root));
    for (let t = 0; t < 400_000; t += 8_000) { if (t >= flip) state.version = "v2"; auto.tick(t); if (state.reloads) return t - flip; }
  };
  for (const flip of [8_001, 12_000, 16_000]) {
    const took = reloadedAt("/h/.phi/releases/abc", flip);
    assert.ok(took >= 15_000 && took <= 25_000, `release: ${took} ms`);
  }
  assert.ok(reloadedAt("/h/workspace/phi", 8_001) >= 120_000, "a checkout waits until its files are quiet");
});

test("a rollback reaches a session that already runs the bad release", () => {
  const first = harness({ loaded: "good" }); first.state.version = "bad";
  first.auto.tick(30_000); first.auto.tick(40_000); assert.equal(first.state.reloads, 1);
  // The restarted process: a fresh memory, the same environment.
  delete globalThis[RELOAD_ASKED]; let reloads = 0;
  const next = createAutoReload({ loaded: "bad", version: () => "good", ready: () => true, reload: () => reloads++, log() {}, checkMs: 0, stableMs: 15_000 });
  next.tick(50_000); next.tick(66_000);
  assert.equal(reloads, 1);
});

test("an answer cut by two releases in a row is taken up again both times", async () => {
  const { runReload } = await import("../../../plugins/remote/session/remote-autoreload.ts");
  const { TURN_RESUME_TEXT } = await import("../../../plugins/core/turn-resume.ts");
  const argv = process.argv, prompts = []; let aborted = 0;
  try {
    for (let i = 0; i < 2; i++) {
      let idle = false;
      const ctx = { sessionManager: { getSessionId: () => "s", getSessionFile: () => "/s.jsonl" }, isIdle: () => idle, abort() { aborted++; idle = true; }, waitForIdle: async () => {}, reload: async () => assert.fail("a new release restarts"), ui: { notify() {} } };
      await runReload(ctx, true, { restart: args => { prompts.push(args.at(-1)); process.argv = ["/bin/node", ...args]; } });
    }
  } finally { process.argv = argv; }
  assert.equal(aborted, 2);
  assert.deepEqual(prompts, [TURN_RESUME_TEXT, TURN_RESUME_TEXT]);
});

test("loadedVersion: a release is the folder the code runs from, a checkout its files", async t => {
  const root = await mkdtemp(join(tmpdir(), "phi-loaded-")); t.after(() => rm(root, { recursive: true, force: true }));
  const release = join(root, "releases", "abc"); await mkdir(join(release, "plugins"), { recursive: true });
  assert.equal(loadedVersion(release), await realpath(release));
  assert.equal(loadedVersion(root), phiCodeVersion(root));
});

test("brook 11-09: config.json knobs.reload.afterDeploy, words not numbers: idle waits for the turn to end, now reloads mid-turn, off never", () => {
  for (const [mode, ready, want] of [["idle", false, 0], ["idle", true, 1], ["now", false, 1], ["off", true, 0]]) {
    setKnobs({ reload: { afterDeploy: mode } });
    const { state, auto } = harness(); state.ready = ready;
    auto.tick(0); state.version = "v2"; auto.tick(40_000); auto.tick(60_000); auto.tick(90_000);
    assert.equal(state.reloads, want, `${mode}, ${ready ? "idle" : "mid-turn"}`);
  }
  setKnobs(undefined);
});

test("background jobs are visible to the idle gate through Pi's event bus", () => {
  const handlers = new Map();
  const events = { on: (name, fn) => handlers.set(name, fn), emit: (name, data) => handlers.get(name)?.(data) };
  events.on(BACKGROUND_STATE_QUERY, state => { state.running = 2; });
  assert.equal(backgroundState({ events }).running, 2);
});

test("auto-reload waits while this session has async subagent runs (a reload kills their workflow tracker)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../../plugins/remote/index.ts", import.meta.url), "utf8");
  assert.match(src.match(/ready: \(\) =>[^\n]*/)[0], /runningHelpers\(/);
});

test("auto-reload waits while brook has an unsent draft in the Mac input box (a reload wiped it)", async () => {
  const { hasDraft } = await import("../../../plugins/remote/index.ts");
  const ui = text => ({ hasUI: true, ui: { getEditorText: () => text } });
  assert.equal(hasDraft(ui("half a message")), true);
  assert.equal(hasDraft(ui("  \n")), false, "whitespace is not a draft");
  assert.equal(hasDraft(ui("")), false);
  assert.equal(hasDraft({ hasUI: false, ui: { getEditorText: () => "x" } }), false, "no TUI (print/RPC): nothing to lose");
  assert.equal(hasDraft({ hasUI: true, ui: { getEditorText: () => { throw new Error("gone"); } } }), false);
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../../plugins/remote/index.ts", import.meta.url), "utf8");
  assert.match(src.match(/ready: \(\) =>[^\n]*/)[0], /!hasDraft\(ctx\)/);
});

// brook 11-09 (4u 8e483362): with reload.afterDeploy "now", the busy 4u session kept old code. Autoreload sent "/rc reload",
// and the /rc handler refused while Pi was working. "now" must reach a busy session: stop the turn, wait for idle, reload.
test("a 'now' reload reaches a busy session: it stops the turn, waits for idle, then reloads", async () => {
	const { runReload } = await import("../../../plugins/remote/session/remote-autoreload.ts");
	const log = []; let idle = false;
	const ctx = { isIdle: () => idle, abort: () => log.push("abort"), waitForIdle: async () => { idle = true; log.push("idle"); }, reload: async () => log.push("reload"), ui: { notify: (m) => log.push("notify " + m) } };
	await runReload(ctx, true);
	assert.deepEqual(log, ["abort", "idle", "reload"]);
	idle = false; log.length = 0;
	await runReload(ctx, false);
	assert.match(log.join(), /notify .*working/, "a hand /rc reload still asks to wait");
	assert.ok(!log.includes("reload"));
});

// brook 12-06 "diagnose and fix the pi out-of-memory crashes": the 4u pi held 46 copies of every module (one per
// ~/.phi/releases/<sha> it had reloaded into; Node never frees an ESM module) = 2.5 GB heap, GC thrash, OOM.
// A reload onto a new release must start a fresh process (execve, same pid and terminal), not import a new copy.
test("a reload onto a new release restarts the process; the same code reloads in place", async () => {
	const { runReload, restartArgs } = await import("../../../plugins/remote/session/remote-autoreload.ts");
	const log = [];
	const ctx = { sessionManager: { getSessionId: () => "s1", getSessionFile: () => "/x/s1.jsonl" }, isIdle: () => true, abort() {}, waitForIdle: async () => {}, reload: async () => log.push("reload"), shutdown: () => log.push("shutdown"), ui: { notify() {} } };
	await runReload(ctx, false, { restart: (args) => log.push(["restart", args]) });
	assert.equal(log[0][0], "restart");
	assert.deepEqual(log[0][1].slice(-2), ["--session", "/x/s1.jsonl"]);
	assert.ok(!log.includes("reload"), "no in-process reload: it would load one more module copy");
	log.length = 0;
	await runReload(ctx, false);
	assert.deepEqual(log, ["reload"]);
	// Only the session carries over (model, name live in it); a launch prompt must not be sent twice.
	assert.deepEqual(restartArgs(["/bin/node", "/bin/pi", "--session", "/old.jsonl", "first prompt"], "/new.jsonl", "go on"), ["/bin/pi", "--session", "/new.jsonl", "go on"]);
});

// phi-perf 12-20: the heap limits a Pi was started with (launch.ts PI_NODE_FLAGS) must survive the execve restart, or every
// Pi went back to Node's default sizing (~780 MB idle on a long session) after its first reload onto a new release.
test("restart marks shutdown immediately, but execve gets a fresh env without the marker", () => {
  const previous = process.env.PHI_RESTARTING;
  const originalExecve = process.execve;
  const originalListeners = process.listeners("exit");
  const calls = [];
  try {
    process.env.PHI_RESTARTING = "old";
    process.execve = (...args) => calls.push(args);
    let shutDownMarker;
    restartProcess({ shutdown: () => { shutDownMarker = process.env.PHI_RESTARTING; } }, ["/bin/pi"]);
    assert.equal(shutDownMarker, "1", "shutdown sees the restart marker immediately");
    const listener = process.listeners("exit").find(fn => !originalListeners.includes(fn));
    assert.ok(listener, "restart installs an execve exit handler");
    listener();
    assert.equal(calls.length, 1);
    assert.equal(calls[0][2].PHI_RESTARTING, undefined, "fresh process does not inherit the marker");
  } finally {
    process.execve = originalExecve;
    for (const listener of process.listeners("exit")) if (!originalListeners.includes(listener)) process.removeListener("exit", listener);
    if (previous === undefined) delete process.env.PHI_RESTARTING;
    else process.env.PHI_RESTARTING = previous;
  }
});

// 12-25 (real-session check of the phi/pi-x switch): a subagent finished just before its session restarted onto a new release.
// pi-subagents gives a result only to the owner id of the process that started it; the restart kept the pid but made a new id,
// so the old owner looked alive and the result was never delivered. The id must survive the restart, for the same pid only.
// 12-26 (real restarts): phi read the id first and removed it, so the subagents plugin did not know of the restart and the parent
// never went on. phi only passes it.
test("a restart passes the owner id of the session's subagent results, and phi leaves it for the subagents plugin", () => {
	const KEY = Symbol.for("pi-subagents.completion-owner-id"), before = globalThis[KEY], execve = process.execve, marker = process.env.PHI_RESTARTING;
	const listeners = process.listeners("exit"), calls = [];
	try {
		globalThis[KEY] = "owner-1";
		process.execve = (...args) => calls.push(args);
		restartProcess({ shutdown() {} }, ["/bin/pi"]);
		process.listeners("exit").find(fn => !listeners.includes(fn))();
		const passed = calls[0][2].PI_SUBAGENT_OWNER;
		assert.equal(passed, `${process.pid}:owner-1`);
		const url = new URL("../../../plugins/remote/session/remote-autoreload.ts", import.meta.url).href;
		const left = execFileSync(process.execPath, ["--input-type=module", "-e", `process.env.PI_SUBAGENT_OWNER = process.pid + ":owner-1"; await import(${JSON.stringify(url)}); process.stdout.write(String(process.env.PI_SUBAGENT_OWNER === process.pid + ":owner-1"))`], { encoding: "utf8" });
		assert.equal(left, "true");
	} finally {
		process.execve = execve;
		for (const fn of process.listeners("exit")) if (!listeners.includes(fn)) process.removeListener("exit", fn);
		if (before === undefined) delete globalThis[KEY]; else globalThis[KEY] = before;
		if (marker === undefined) delete process.env.PHI_RESTARTING; else process.env.PHI_RESTARTING = marker;
	}
});

// tools 12-25: the live loss was seen once and not reproduced; a next one must show in the log. pi-subagents refuses silently.
test("a saved subagent result this Pi may not take, because its owner id is another one, is named", async t => {
	const { refusedResults } = await import("../../../plugins/remote/session/remote-helpers.ts");
	const dir = await mkdtemp(join(tmpdir(), "phi-refused-")); t.after(() => rm(dir, { recursive: true, force: true }));
	const put = (id, o) => writeFile(join(dir, `${id}.json`), JSON.stringify({ id, sessionId: "/s.jsonl", completionOwnerId: "old", completionOwnerProcess: { pid: 7 }, ...o }));
	await put("lost", {}); await put("mine", { completionOwnerId: "new" }); await put("other-session", { sessionId: "/t.jsonl" });
	await put("dead-owner", { completionOwnerProcess: { pid: 8 } }); await put("workflow-child", { parentWorkflowRunId: "w" }); await writeFile(join(dir, "half.json"), "{");
	assert.deepEqual(refusedResults("/s.jsonl", "new", { dir, pid: 7 }), ["lost"]);
	assert.deepEqual(refusedResults("/s.jsonl", undefined, { dir, pid: 7 }), [], "no pi-subagents here");
	assert.deepEqual(refusedResults("/s.jsonl", "new", { dir: join(dir, "none"), pid: 7 }), []);
});

test("a restart keeps node's own flags and adds Phi's heap limits a Pi lacks", async () => {
	const { restartArgv } = await import("../../../plugins/remote/session/remote-autoreload.ts");
	const { PI_NODE_FLAGS } = await import("../../../plugins/core/launch.ts");
	assert.deepEqual(restartArgv(["/bin/pi", "--session", "/s.jsonl"], "/bin/node", PI_NODE_FLAGS), ["/bin/node", ...PI_NODE_FLAGS, "/bin/pi", "--session", "/s.jsonl"]);
	// A Pi started before the limits (plain `pi`) gets them at its next restart; one with its own limit keeps it.
	assert.deepEqual(restartArgv(["/bin/pi"], "/bin/node", []), ["/bin/node", ...PI_NODE_FLAGS, "/bin/pi"]);
	assert.deepEqual(restartArgv(["/bin/pi"], "/bin/node", ["--max-old-space-size=4096"]), ["/bin/node", "--max-old-space-size=4096", ...PI_NODE_FLAGS.filter(f => !f.startsWith("--max-old-space-size")), "/bin/pi"]);
});

// brook 2026-12-28 (light history is a preload, a file of a release, and old releases are removed): a restart must not carry an
// old path, which would stop node before Pi starts.
test("a restart keeps light history on a Pi that has it, by the path of the code that runs", async () => {
	const { restartArgv } = await import("../../../plugins/remote/session/remote-autoreload.ts");
	const { PI_NODE_FLAGS, piNodeFlags } = await import("../../../plugins/core/launch.ts");
	const now = `--import=${new URL("../../../plugins/core/light-history.ts", import.meta.url)}`;
	assert.deepEqual(piNodeFlags(true), [...PI_NODE_FLAGS, now]); assert.deepEqual(piNodeFlags(), PI_NODE_FLAGS, "off by default");
	assert.deepEqual(restartArgv(["/bin/pi"], "/bin/node", ["--import=file:///x/.phi/releases/gone/plugins/core/light-history.ts", "--import=/mine.mjs"]), ["/bin/node", "--import=/mine.mjs", ...PI_NODE_FLAGS, now, "/bin/pi"]);
});

// brook 12-09 ("after updating, there is auto-reload, but the text on the input box is lost"): with reload.afterDeploy
// "now" a reload runs even with a draft in the Mac input box. The draft must come back after the reload.
test("a reload keeps the unsent draft in the Mac input box", async () => {
	const { runReload, restoreDraft } = await import("../../../plugins/remote/session/remote-autoreload.ts");
	let box = "half a message";
	const ui = { notify() {}, getEditorText: () => box, setEditorText: t => { box = t; } };
	const ctx = { isIdle: () => true, abort() {}, waitForIdle: async () => {}, reload: async () => { box = ""; }, ui };
	await runReload(ctx, true);
	assert.equal(box, "", "the reload cleared the box");
	restoreDraft(ui);
	assert.equal(box, "half a message");
	box = ""; restoreDraft(ui);
	assert.equal(box, "", "restored once, not on every later start");
	const src = (await import("node:fs")).readFileSync(new URL("../../../plugins/remote/index.ts", import.meta.url), "utf8");
	assert.match(src, /session_start", async \(event, next\) => \{ if \(next\.hasUI\) setTimeout\(quietly\(\(\) => restoreDraft\(next\.ui\)/);
});
