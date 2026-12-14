// @area tools @speed commit
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// brook 2026-11-18: "remove idle auto-close of sessions entirely, from the root. Sessions only close when brook closes them."
// Rule: nothing closes an idle session: the remote heartbeat never quits it,
// and there is no session.closeIdleHours knob or Settings row.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const src = f => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

test("the remote heartbeat never closes or quits an idle session", () => {
	const s = src("plugins/remote/index.ts");
	assert.doesNotMatch(s, /autoClose|auto-close|keepOpen|closeIdleHours/);
	const beat = s.split("\n").find(l => l.includes('singleInterval("remote-heartbeat"'));
	assert.ok(beat, "heartbeat found");
	assert.doesNotMatch(beat, /close|shutdown|quit/i, "the heartbeat only pushes and checks reload");
	assert.equal(s.match(/ctx\.shutdown\(\)/g)?.length, 1, "the only quit is brook's own close action");
	assert.equal(existsSync(new URL("../../plugins/core/auto-close.ts", import.meta.url)), false);
});