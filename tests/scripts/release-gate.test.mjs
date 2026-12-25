// @area relay/pins @speed commit
// @passes-on-base 12-25: the cases of the removed waits were dropped; the ones left are unchanged
// brook 2026-12-14: 6 releases in ~3 h, two rolled back on a hub timeout at load 30-36 on 10 cores. Rule: nothing flips while
// the 1-min load is over release.loadPerCpu (2) x the CPUs (retried next tick). brook 2026-12-25: every merge goes live at
// once, so there is no other wait: no quiet minute, no pause while brook is active, no night window.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inWindow, lastActivity, overloaded } from "../../scripts/release-gate.mjs";

const at = (h, m = 0) => new Date(2026, 11, 14, h, m).getTime();

test("over 2x the CPUs in 1-min load nothing flips", () => {
	assert.equal(overloaded({ load: 21, cpus: 10, perCpu: 2 }), "load 21.0 over 2 x 10 CPUs");
	assert.equal(overloaded({ load: 19.9, cpus: 10, perCpu: 2 }), "");
});

test("the late window may cross midnight", () => {
	const d = (h, m) => new Date(2026, 11, 14, h, m), late = { from: "23:00", until: "07:00" };
	assert.equal(inWindow(d(23, 30), late), true); assert.equal(inWindow(d(6, 59), late), true); assert.equal(inWindow(d(12, 0), late), false);
	assert.equal(inWindow(d(2, 0), { from: "02:00", until: "08:00" }), true); assert.equal(inWindow(d(8, 0), { from: "02:00", until: "08:00" }), false);
});

test("brook's activity is the newest Pi session file write", () => {
	const dir = mkdtempSync(join(tmpdir(), "phi-gate-sessions-"));
	try {
		mkdirSync(join(dir, "--a--")); mkdirSync(join(dir, "--b--"));
		writeFileSync(join(dir, "--a--", "1.jsonl"), ""); writeFileSync(join(dir, "--b--", "2.jsonl"), ""); writeFileSync(join(dir, "--b--", "x.md"), "");
		utimesSync(join(dir, "--a--", "1.jsonl"), new Date(at(10)), new Date(at(10)));
		utimesSync(join(dir, "--b--", "2.jsonl"), new Date(at(12)), new Date(at(12)));
		utimesSync(join(dir, "--b--", "x.md"), new Date(at(13)), new Date(at(13)));
		assert.equal(lastActivity(dir), at(12));
		assert.equal(lastActivity(join(dir, "missing")), 0);
	} finally { rmSync(dir, { recursive: true, force: true }); }
});
