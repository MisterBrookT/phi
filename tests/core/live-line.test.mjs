// @area ui-phone @speed commit
// @passes-on-base 2027-01-01: an existing check of phi's own code, taken over from the add-on's tests; the code did not change
import test from "node:test";
import assert from "node:assert/strict";
import { screenKey } from "../../plugins/core/live-line.ts";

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
