// @area chat @speed commit
// @passes-on-base 12-11: only the 4u browser cases left (moved to phi-personal); the askPointers rule is unchanged
// brook 11-17: "one owner per fact, every screen shows it." The question belongs only to the asking session; the Mac
// picker, the phone/iPad card and 4u show that same one, and answering anywhere closes it everywhere. 4u shows a
// pointer, not a copy: one line "<session> asks: <question>"; tapping opens that session at the question; it goes
// away by itself once answered or cancelled, because it reads the hub's session state.
// brook 2026-12-11: the 4u pointer's browser test moved to phi-personal (tests/foryou/flow-ask-pointer.test.mjs) with the 4u plugin.
import test from "node:test";
import assert from "node:assert/strict";
import { askPointers } from "../../plugins/core/question-events.ts";

test("askPointers: one line per other session with an open question; none for 4u itself or a closed one", () => {
	assert.deepEqual(askPointers([{ id: "phi-foryou", name: "4u", asks: "x" }, { id: "s1", name: "phi", asks: "Ship it now?" }, { id: "s2", name: "news" }], "phi-foryou"), ["phi asks: Ship it now?"]);
});

