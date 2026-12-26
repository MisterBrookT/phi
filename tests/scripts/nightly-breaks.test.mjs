// @area tools @speed commit
// @passes-on-base 2026-12-26 only the cases of the removed hand-out, lastPass and package runs went; sortRed is unchanged
// tools 2026-12-25 (nightly owners): "Only new breaks make the night red. A quarantined file that fails every rerun alone
// counts as a new break."
import test from "node:test";
import assert from "node:assert/strict";
import { sortRed } from "../../scripts/nightly-breaks.mjs";

const f = n => `tests/${n}.test.mjs`;

test("sortRed: a quarantined file is known flaky only when it passes a rerun alone", async () => {
	const r = await sortRed([f("new"), f("flaky"), f("hidden")], [{ file: f("flaky"), at: "2026-12-17" }, { file: f("hidden"), at: "2026-12-18" }], file => file === f("hidden"));
	assert.deepEqual(r, { breaks: [f("new"), f("hidden")], known: [{ file: f("flaky"), at: "2026-12-17" }] });
});
