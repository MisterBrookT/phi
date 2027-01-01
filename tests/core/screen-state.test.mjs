// @area ui-phone @speed commit
// @passes-on-base 2027-01-02 cases taken over from phi's add-on, which tested phi's page; the page itself did not change
import test from "node:test";
import assert from "node:assert/strict";
import { onScreenChange, phoneFooter, setScreenPart, todoPart } from "../../plugins/core/screen-state.ts";

test("the phone's footer has the exact metrics and model text of the Mac's footer part", () => {
	setScreenPart("footer", { path: "~", links: [], metrics: "CH 75.0%", right: "opus high" });
	try { assert.deepEqual(phoneFooter(), { path: "~", metrics: "CH 75.0%", right: "opus high" }); } finally { setScreenPart("footer", undefined); }
});

// brook 11-14: "check every 30 seconds ... seems a bit like hard code": a change is told, not polled for.
test("a screen part change tells its watcher at once; an unchanged part does not", () => {
	const seen = [], plan = todoPart([{ id: 1, text: "v5 whole plan to brook", status: "done" }, { id: 2, text: "Ship it", status: "active" }]);
	onScreenChange("test", k => seen.push(k));
	try {
		setScreenPart("todo", plan);
		setScreenPart("todo", structuredClone(plan));
		setScreenPart("todo", todoPart([{ id: 1, text: "new plan", status: "active" }]));
		setScreenPart("todo", undefined);
		assert.deepEqual(seen, ["todo", "todo", "todo"], "three real changes, one same value skipped");
	} finally { onScreenChange("test", undefined); }
});

// brook 11-10: a todo row names what it still waits for, and only that: finished prerequisites and finished rows say nothing.
test("todoPart: '(after 1, 2)' lists the unfinished prerequisites only", () => {
	const rows = (...status) => todoPart(status.map((s, i) => ({ id: i + 1, text: `t${i + 1}`, status: s, ...(i === 2 ? { dependsOn: [1, 2] } : {}) }))).items.map(i => i.after);
	assert.deepEqual(rows("active", "pending", "pending"), [undefined, undefined, " (after 1, 2)"]);
	assert.deepEqual(rows("done", "active", "pending"), [undefined, undefined, " (after 2)"]);
	assert.deepEqual(rows("done", "done", "pending"), [undefined, undefined, undefined]);
	assert.deepEqual(rows("active", "active", "done"), [undefined, undefined, undefined]);
});
