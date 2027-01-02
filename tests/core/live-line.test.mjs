// @area ui-phone @speed commit
// @passes-on-base 2027-01-02 taken over from phi's add-on, which tested phi's own code; the code did not change
import test from "node:test";
import assert from "node:assert/strict";
import { liveActivity, screenKey } from "../../plugins/core/live-line.ts";
import { currentLiveSession } from "../../plugins/core/live-session.ts";
import { setScreenPart, statusPart, workingPart } from "../../plugins/core/screen-state.ts";

// brook 11-14 "the filter in iPhone or iPad is not consistent with what is shown in Mac": his phone kept a plan line
// the Mac had already updated. Only the live line was watched for a quick push; every screen row and the footer
// count now, so a plan, 4u or status change reaches the phone at once.
test("the phone push key changes with any screen row or the footer, not only the live line", () => {
	const base = { busy: false, screen: [{ kind: "todo", todo: { done: 3, total: 6, now: "v5 whole plan to brook" } }], footer: { right: "opus" } };
	const plan = { ...base, screen: [{ kind: "todo", todo: { done: 1, total: 3, now: "news-infra: first-seen" } }] };
	const strip = { ...base, screen: [...base.screen, { kind: "foryou", foryou: { count: 13, folded: false, rows: [] } }] };
	assert.notEqual(screenKey(base), screenKey(plan), "plan line");
	assert.notEqual(screenKey(base), screenKey(strip), "4u strip");
	assert.notEqual(screenKey(base), screenKey({ ...base, footer: { right: "auto" } }), "footer");
	assert.equal(screenKey(base), screenKey(structuredClone(base)), "same screen, same key");
});

// brook 11-10 "consistency part, agreed": what a plugin puts in the one screen store is what the phone gets, with no paint on the Mac first.
test("the phone payload carries the store's status row, helpers and footer as soon as they are set, and drops them when cleared", t => {
	const pi = { events: { emit() {} } }, row = (s, kind) => s.screen.find(r => r.kind === kind), now = busy => currentLiveSession(pi, busy);
	t.after(() => { for (const k of ["status", "subagents", "footer"]) setScreenPart(k, undefined); });
	setScreenPart("status", statusPart("1 background job running")); setScreenPart("subagents", [{ agent: "worker", task: "x", running: true }]);
	setScreenPart("footer", { path: "/tmp (main)", metrics: "CH 75.0%", right: "opus-x high" });
	assert.equal(row(now(false), "status")?.status.text, "1 background job running");
	assert.equal(row(now(false), "subagents")?.subagents.length, 1); assert.equal(now(false).subagents.length, 1);
	assert.equal(now(false).footer.right, "opus-x high");
	setScreenPart("footer", { path: "/tmp (main)", right: "sonnet-y high" }); assert.equal(now(false).footer.right, "sonnet-y high");
	setScreenPart("status", undefined); setScreenPart("subagents", undefined);
	assert.equal(row(now(false), "status"), undefined); assert.equal(row(now(false), "subagents"), undefined);
});

// brook 12-03: "the working spinner keeps Pi's original style: only Pi's own working text".
test("the working row is only Pi's working text, never a wait or a helper count; idle it is empty", () => {
	const screen = [{ kind: "status", status: { text: "Waiting on tools, check 14:36", kind: "wait" } }, { kind: "subagents", subagents: [{ running: true }] }];
	assert.equal(workingPart({ busy: true, screen }).text, "Working"); assert.equal(workingPart({ busy: false, screen }).text, "");
});

// brook 11-10: one source. A wait or a helper outside the screen rows is not shown in the session list.
test("the session list's line reads the screen rows only", () => {
	assert.equal(liveActivity({ footer: { status: "Waiting on x" } }), ""); assert.equal(liveActivity({ peerWait: "Waiting on y" }), "");
	assert.equal(liveActivity({ subagents: [{ running: true }] }), "");
	assert.equal(liveActivity({ screen: [{ kind: "status", status: { text: "Waiting on z", kind: "wait" } }] }), "Waiting on z");
});
