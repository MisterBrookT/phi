// @area ui-mac @speed commit
// @passes-on-base new property of current behaviour (group F); it fails when forget() stops clearing (a reload would hide statuses)
// brook 12-10 (the invariants report, group F, jitter): "a property test if a clear invariant exists, else skip with a
// reason." The clear one: Pi repaints on every ui.setStatus (core/status-once.ts), so for any sequence of set and forget
// (reload), statusOnce passes a value on exactly when it differs from what Pi shows, and Pi always shows the last value
// set. No call for an unchanged value = no idle write; no missed call = no stale row. The whole-screen rules (no shifted
// rows, no full redraws) need a real Pi TUI and stay the example test tests/core/flow-tui-jitter.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { check, fc } from "../helpers/props.mjs";
import { statusOnce } from "../../plugins/core/status-once.ts";

const op = fc.oneof(
	fc.record({ t: fc.constant("set"), key: fc.constantFrom("a", "b", "c"), text: fc.option(fc.constantFrom("x", "y", ""), { nil: undefined }) }),
	fc.record({ t: fc.constant("reload") }),
);

test("statusOnce: Pi is called exactly when the shown status would change, and shows the last value", () => {
	check(fc.property(fc.array(op, { maxLength: 40 }), ops => {
		const once = statusOnce(), shown = new Map(), calls = [];
		const ui = { setStatus: (k, v) => { calls.push(k); shown.set(k, v); } };
		
		for (const o of ops) {
			if (o.t === "reload") { once.forget(); shown.clear(); continue; } // Pi clears every extension status on reload
			const before = calls.length, differs = !shown.has(o.key) || shown.get(o.key) !== o.text;
			once.set(ui, o.key, o.text);
			assert.equal(calls.length - before, differs ? 1 : 0, differs ? "a change reaches Pi" : "an unchanged value writes nothing");
			assert.equal(shown.get(o.key), o.text, "Pi shows the last value set");
		}
	}));
});
