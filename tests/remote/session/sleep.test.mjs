// @area relay/pins @speed pr
// brook 2026-12-29: "a session idle for 30 minutes ends its agent process but stays in the list, and wakes when needed."
// The Pi's half (session/sleep.ts, core/busy.ts): only the process knows whether it is busy, and any doubt means it is.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { onBusy, SOURCES } from "../../../plugins/core/busy.ts";
import { sleepSide } from "../../../plugins/remote/session/sleep.ts";

const MIN = 60_000;
function setup({ sources = SOURCES, ...over } = {}) {
	const bus = new EventEmitter(), on = {}, state = { now: 100 * MIN, idle: true, draft: "", file: "/s/x.jsonl", entries: [], attached: false, open: undefined, answers: {}, shut: 0, queued: false };
	const pi = { events: { on: (k, f) => { bus.on(k, f); }, emit: (k, v) => bus.emit(k, v) }, on: (k, f) => { on[k] = f; } };
	for (const n of sources) onBusy(pi, n, () => state.answers[n] ?? {});
	const ctx = { mode: "tui", hasUI: true, isIdle: () => state.idle, hasPendingMessages: () => state.queued, shutdown: () => { state.shut++; }, ui: { getEditorText: () => state.draft, onTerminalInput: f => { on.key = f; } }, sessionManager: { getSessionFile: () => state.file, getEntries: () => state.entries, getBranch: () => state.entries, getSessionId: () => "x", getLeafId: () => state.entries.length }, ...over };
	const side = sleepSide(pi, { ctx: () => ctx, open: () => state.open, helper: () => !!over.helper, attached: () => state.attached, now: () => state.now, fileExists: () => true });
	state.now += 31 * MIN;
	return { state, on, side, ctx, leave: () => side.leave(30 * MIN) };
}
test.afterEach(() => { delete process.env.PHI_SLEEPING; });

test("idle for the limit: it leaves, once, and says it sleeps", () => {
	const s = setup();
	assert.equal(s.side.state().busy, undefined); assert.equal(s.leave(), true); assert.equal(s.state.shut, 1);
	assert.equal(process.env.PHI_SLEEPING, "1"); assert.equal(s.side.leaving(), true);
	assert.equal(s.side.signOff(), "asleep=1");
	assert.equal(s.leave(), false, "not a second time");
});

// Rule 1, each one alone keeps it awake.
const awake = {
	"a turn, tool or compaction runs": s => { s.state.idle = false; },
	"a message is queued": s => { s.state.queued = true; },
	"the editor has text": s => { s.state.draft = "half a tho"; },
	"a question or dialog is open": s => { s.state.open = "a question is open"; },
	"a job runs": s => { s.state.answers.jobs = { busy: "a job runs" }; },
	"a subagent runs": s => { s.state.answers.subagents = { busy: "a subagent runs" }; },
	"a key was pressed": s => { s.on.session_start({}, s.ctx); s.on.key("a"); s.state.now += 29 * MIN; },
	"a phone action came": s => { s.side.used(); s.state.now += 29 * MIN; },
	"a turn ended": s => { s.on.agent_settled({}, s.ctx); s.state.now += 29 * MIN; },
	"a ! command runs": s => { s.on.user_bash({}, s.ctx); s.state.now += 31 * MIN; },
	"its chat has no saved file": s => { s.state.file = undefined; },
	"a terminal shows it": s => { s.state.attached = true; },
	"tmux does not answer": s => { s.state.attached = undefined; },
	"a check is due within the limit": s => { s.state.answers.jobs = { due: s.state.now + 5 * MIN }; },
};
for (const [what, make] of Object.entries(awake)) test(`stays awake: ${what}`, () => { const s = setup(); make(s); assert.equal(s.leave(), false); assert.equal(s.state.shut, 0); assert.equal(process.env.PHI_SLEEPING, undefined); });
test("stays awake: a run's helper, or no terminal UI", () => { assert.equal(setup({ helper: true }).leave(), false); assert.equal(setup({ mode: "print" }).leave(), false); });

// The installed personal package may be older: a source that does not register is unknown, not idle.
test("stays awake when a plugin has not registered, or its answer throws", () => {
	for (const missing of SOURCES) { const s = setup({ sources: SOURCES.filter(n => n !== missing) }); assert.match(s.side.state().busy, new RegExp(missing)); assert.equal(s.leave(), false); }
	const s = setup(); Object.defineProperty(s.state.answers, "jobs", { get() { throw new Error("broken"); } });
	assert.equal(s.leave(), false);
});

test("a ! command that ended no longer keeps it awake; a later check's time goes with the sign-off", () => {
	const s = setup(); s.on.user_bash({}, s.ctx); s.state.entries.push({ type: "message", id: "1", message: { role: "bashExecution" } }); s.state.now += 31 * MIN;
	const due = s.state.now + 90 * MIN; s.state.answers.jobs = { due };
	assert.equal(s.leave(), true); assert.equal(s.side.signOff(), `asleep=1&due=${due}`);
});
