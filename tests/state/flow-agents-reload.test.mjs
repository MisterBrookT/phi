// @area health @speed commit
// brook 2026-12-24: a /reload or a release restart keeps the process and writes `reload` without `ended` (pi-x plugins/state).
// Rule: that is a clean stop, not a crash, and the gap until `started` is no one's time. A session that comes back with
// neither `reload` nor `ended` before it did crash.
import test from "node:test";
import assert from "node:assert/strict";
import { report } from "../../state/agents.ts";

const run = (...evs) => report("s", evs.map(([ts, event, more]) => ({ v: 1, ts, event, ...more })), 0, 100);

test("a reload without ended is a clean stop; its gap is not counted", () => {
	const r = run([0, "started"], [10, "busy"], [20, "idle"], [20, "reload", { midTurn: true }], [50, "started"], [60, "ended"]);
	assert.deepEqual([r.interruptions.crashes, r.interruptions.reloads, r.interruptions.midTurn], [0, 1, 1]);
	assert.deepEqual([r.active, r.idle], [10, 20]);
});

test("a session that dies with neither reload nor ended still counts as a crash, also after an earlier reload", () => {
	assert.equal(run([0, "started"], [10, "busy"], [50, "started"]).interruptions.crashes, 1);
	assert.equal(run([0, "started"], [10, "reload"], [20, "started"], [30, "busy"], [50, "started"]).interruptions.crashes, 1);
});
