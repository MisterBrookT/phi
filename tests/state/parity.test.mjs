// @area health @speed commit
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged
// Migration step 2: parity between each old store and its view of the log. Mismatches are real differences; subjects
// the log does not know yet are "untracked", never mismatches. Results become watchdog events (the 7-day gate).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const T = mkdtempSync(join(tmpdir(), "parity-")), R = join(T, "events");
process.env.STATE_EVENTS = R;
const S = await import("../../state/index.ts");
const P = await import("../../state/parity.ts");
const at = (ts, kind, subj, event, fields) => S.emit(kind, subj, event, { ts, root: R, fields });

test("loops: agree, differ, untracked; the seed makes old loops comparable, once", () => {
	const inbox = [{ id: "a", title: "A", status: "pending", line: "x" }, { id: "b", title: "B", status: "pending" }, { id: "b", status: "done" }, { id: "c", title: "C", status: "later", line: "phd" }].map(x => JSON.stringify(x)).join("\n");
	at(1, "loop", "a", "created", { status: "pending", line: "x", title: "A" });
	at(1, "loop", "b", "created", { status: "pending", title: "B" });
	at(2, "loop", "c", "note", {});
	const p = P.loopsParity(inbox, R);
	assert.equal(p.compared, 2); assert.equal(p.untracked, 1, "c has only a note: untracked, not a mismatch");
	assert.deepEqual(p.mismatches, [{ subject: "b", field: "status", file: "done", log: "pending" }]);
	assert.deepEqual(P.seedLoops(inbox, R), ["c"]); assert.deepEqual(P.seedLoops(inbox, R), [], "idempotent");
	const q = P.loopsParity(inbox, R); assert.equal(q.compared, 3); assert.equal(q.mismatches.length, 1);
});

test("session accounts, account usage and outcomes", () => {
	at(5, "session", "s1", "account", { provider: "claude", active: "apple", pin: null });
	at(5, "session", "s1", "account", { provider: "codex", active: "dmind", pin: null });
	assert.equal(P.sessionAccountsParity({ s1: { active: "apple" }, "codex:s1": { active: "dmind" } }, R).mismatches.length, 0);
	assert.deepEqual(P.sessionAccountsParity({ s1: { active: "own" } }, R).mismatches, [{ subject: "s1", field: "active", file: "own", log: "apple" }]);
	at(10, "account", "apple", "usage", { left: 70 });
	assert.equal(P.accountsParity({ apple: { left: 70, checkedAt: 10_000 }, _active: { id: "apple" } }, R).mismatches.length, 0);
	assert.equal(P.accountsParity({ apple: { left: 60, checkedAt: 10_000 } }, R).mismatches.length, 1);
	assert.equal(P.accountsParity({ apple: { left: 60, checkedAt: 99_000 } }, R).untracked, 1, "a newer file reading is pending, not a mismatch");
	at(10, "account", "apple", "outcome", { status: 200, reason: "ok" });
	assert.equal(P.outcomesParity({ apple: { status: 429, reason: "quota" } }, R).mismatches.length, 2);
});

test("turns: count and tokens per session since the mirror started", () => {
	at(100, "session", "id9", "turn", { total: 5 }); at(101, "session", "id9", "turn", { total: 7 });
	const file = [{ at: new Date(100_000).toISOString(), session: "phi", total: 5 }, { at: new Date(101_000).toISOString(), session: "phi", total: 7 }, { at: new Date(50_000).toISOString(), session: "phi", total: 99 }].map(x => JSON.stringify(x)).join("\n");
	assert.deepEqual(P.turnsParity(file, { phi: "id9" }, 100, R).mismatches, []);
	assert.equal(P.turnsParity(file + "\n" + JSON.stringify({ at: new Date(102_000).toISOString(), session: "phi", total: 1 }), { phi: "id9" }, 100, R).mismatches.length, 2);
});

test("partial history is untracked, not a mismatch: a loop made before the mirror (no line in the log), a session that began mirroring mid-window", () => {
	at(1, "loop", "old", "status", { status: "onit" });
	const inbox = JSON.stringify({ id: "old", title: "O", status: "onit", line: "kairos" });
	assert.deepEqual(P.loopsParity(inbox, R).mismatches.filter(m => m.subject === "old"), []);
	at(2, "loop", "old", "line", { line: "phd" });
	assert.equal(P.loopsParity(inbox, R).mismatches.filter(m => m.subject === "old").length, 1, "once the log knows the line, it is compared");
	at(200, "session", "mid", "turn", { total: 4 });
	const file = [{ at: new Date(150_000).toISOString(), session: "m", total: 50 }, { at: new Date(200_000).toISOString(), session: "m", total: 4 }].map(x => JSON.stringify(x)).join("\n");
	assert.deepEqual(P.turnsParity(file, { m: "mid" }, 100, R).mismatches, [], "turns before its first logged turn are not counted");
});
