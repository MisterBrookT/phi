// @area ui-phone @speed commit
// @passes-on-base 2027-01-01: an existing check of phi's own code, taken over from the add-on's tests; the code did not change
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
