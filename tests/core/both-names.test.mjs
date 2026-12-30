// @area tools @speed commit
// 2026-12-30: phi and its add-on update apart, and the add-on's session events get names of their own. Rule: every shared event
// goes out as one object under both names, the add-on's first, and is handled once, whichever side is old or new.
import test from "node:test";
import assert from "node:assert/strict";
import { createEventBus } from "@earendil-works/pi-coding-agent";
import { addonName, emitBoth, onBoth } from "../../plugins/core/both-names.ts";
import { askBusy, onBusy } from "../../plugins/core/busy.ts";
import { backgroundState } from "../../plugins/core/background-state.ts";
import { capabilityActions, registerCapabilityAction } from "../../plugins/core/capability-actions.ts";

const tick = () => new Promise(r => setImmediate(r));
test("one object, both names, the add-on's first; a listener handles it once and can stop", async () => {
	const events = createEventBus(), names = [], got = [];
	for (const n of ["pix:x", "phi:x"]) events.on(n, d => { names.push([n, d]); });
	const off = onBoth(events, "phi:x", d => { got.push(d); });
	const data = {}; emitBoth(events, "phi:x", data); await tick();
	assert.deepEqual(names.map(n => n[0]), ["pix:x", "phi:x"]); assert.ok(names.every(n => n[1] === data));
	assert.equal(got.length, 1);
	emitBoth(events, "phi:x", {}); await tick(); assert.equal(got.length, 2, "another object is another event");
	off(); emitBoth(events, "phi:x", {}); await tick(); assert.equal(got.length, 2);
	assert.equal(addonName("phi:busy:query"), "pix:busy:query");
});

test("old and new sides in any mix: heard once, answered once", async () => {
	const events = createEventBus(), pi = { events }, got = [];
	onBoth(events, "phi:x", d => { got.push(d); });
	events.emit("phi:x", {}); events.emit("pix:x", {}); await tick();
	assert.equal(got.length, 2, "a side that knows one name only");
	registerCapabilityAction(pi, "cap", { verb: "go", description: "", run() {} });
	const query = { capabilityId: "cap", actions: [] }; emitBoth(events, "phi:capability-actions:query", query);
	assert.equal(query.actions.length, 1); assert.equal(capabilityActions(pi, "cap").length, 1);
	// An add-on that answers the new names only, or the old ones only.
	events.on("pix:background-state:query", s => { s.running = 3; }); assert.equal(backgroundState(pi).running, 3);
	for (const [i, n] of ["jobs", "subagents"].entries()) events.on(i ? "pix:busy:query" : "phi:busy:query", b => { b[n] = {}; });
	onBusy(pi, "questions", () => ({ busy: "a question is open" }));
	assert.equal(askBusy(pi).busy, "a question is open");
});
