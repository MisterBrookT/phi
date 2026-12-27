// @area ui-phone @speed commit
// tools 2026-12-26 (chat stream, "the main page is very fast"): "the session side of a page update rereads the whole session each
// time ... it blocks that Pi. Read only what is new since the last update"; phi-personal measured 14 to 17 ms per call on an 83 MB session.
// Rules: an update reads the text of new messages only; what the page gets equals a full reread after a compaction, a tree
// move, a fork and a reload; a snapshot over the size limit is cut at the same message as before, in one pass.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { fitRemoteSnapshot } from "../../../plugins/remote/session/fit-snapshot.ts";
import { sessionOutputs } from "../../../plugins/remote/session/outputs.ts";
import { branchMessages } from "../../../plugins/remote/session/remote-state.ts";

const pr = n => `https://github.com/o/r/pull/${n}`;
const outputs = sm => sessionOutputs(branchMessages(sm.getBranch()), "/w");
// Copies of the messages are new to any memory, so this reads everything again.
const reread = sm => sessionOutputs(structuredClone(branchMessages(sm.getBranch())), "/w");
let at = 0;
function turn(sm, n, path = `src/f${n}.ts`) {
	const id = sm.appendMessage({ role: "user", content: `turn ${n}`, timestamp: ++at });
	sm.appendMessage({ role: "assistant", content: [{ type: "text", text: `Writing, see ${pr(n)}.` }, { type: "toolCall", id: `c${at}`, name: "write", arguments: { path, content: "x" } }], timestamp: ++at, stopReason: "toolUse", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: {} } });
	sm.appendMessage({ role: "toolResult", toolCallId: `c${at}`, toolName: "write", content: [{ type: "text", text: `ok ${pr(100 + n)}` }], isError: false, timestamp: ++at });
	return id;
}
function session(t) {
	const dir = mkdtempSync(join(tmpdir(), "phi-update-")), sm = SessionManager.create(dir, dir);
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const ids = Array.from({ length: 6 }, (_, i) => turn(sm, i));
	assert.equal(outputs(sm).length, 18);
	return { sm, ids, dir };
}
const same = (sm, n) => { const got = outputs(sm); assert.deepEqual(got, reread(sm)); assert.equal(got.length, n); return got; };

// tools 2026-12-26: a link cut out of a text keeps that whole text alive, and joining a message's parts makes a second copy of it.
test("what is remembered of a message is small: not its text, and a repeated link once", () => {
	setFlagsFromString("--expose-gc"); const gc = runInNewContext("gc"), heap = () => { for (let i = 0; i < 4; i++) gc(); return process.memoryUsage().heapUsed / 1e6; };
	const text = i => `${`some words ${i} ${pr(100000 + i % 20)}\n`.repeat(400)}`;
	const rows = JSON.parse(JSON.stringify(Array.from({ length: 1000 }, (_, i) => ({ role: "toolResult", timestamp: i, content: [{ type: "text", text: text(i) }, { type: "text", text: text(i) }] }))));
	const size = JSON.stringify(rows).length / 1e6, before = heap();
	assert.equal(sessionOutputs(rows, "/w").length, 20);
	const grew = heap() - before;
	assert.ok(size > 30 && grew < 3, `${size.toFixed(0)} MB of messages, ${grew.toFixed(1)} MB kept`);
	assert.equal(rows.length, 1000);
});

test("an update reads the text of new messages only", () => {
	let reads = 0;
	const row = i => ({ role: "toolResult", timestamp: i, content: [{ type: "text", get text() { reads++; return `made ${pr(i)}`; } }] });
	const rows = Array.from({ length: 30 }, (_, i) => row(i));
	sessionOutputs(rows, "/w");
	reads = 0; sessionOutputs(rows, "/w");
	assert.equal(reads, 0, "nothing new: no text is read");
	rows.push(row(30));
	assert.equal(sessionOutputs(rows, "/w")[0].url, pr(30));
	assert.equal(reads, 1, "one new message: only its text is read");
});

test("a message whose content was replaced is read again, and another folder resolves its paths again", () => {
	const m = { role: "assistant", timestamp: 1, content: [{ type: "toolCall", id: "a", name: "write", arguments: { path: "a.ts" } }] };
	assert.equal(sessionOutputs([m], "/one")[0].path, "/one/a.ts");
	assert.equal(sessionOutputs([m], "/two")[0].path, "/two/a.ts");
	m.content = [{ type: "text", text: pr(5) }];
	assert.deepEqual(sessionOutputs([m], "/two").map(o => o.url), [pr(5)]);
});

test("equal to a full reread after a compaction", t => {
	const { sm, ids } = session(t);
	sm.appendCompaction("summary", ids[4], 1000);
	turn(sm, 7);
	same(sm, 21);
});

test("equal to a full reread after a tree move: the branch left behind is gone, and back when brook returns", t => {
	const { sm, ids } = session(t), end = sm.getLeafId();
	sm.branch(ids[3]);
	assert.ok(!same(sm, 9).some(o => o.url === pr(5)));
	turn(sm, 8, "src/f0.ts");
	assert.equal(same(sm, 11).find(o => o.path)?.path, "/w/src/f0.ts", "written again: latest first");
	sm.branch(end);
	same(sm, 18);
});

test("equal to a full reread after a fork and after a reload", t => {
	const { sm, dir } = session(t), leaf = sm.getLeafId(), before = outputs(sm);
	const again = SessionManager.open(sm.getSessionFile(), dir);
	assert.deepEqual(same(again, 18), before, "reload");
	const fork = SessionManager.open(sm.createBranchedSession(leaf), dir);
	turn(fork, 9);
	same(fork, 21);
	turn(sm, 10);
	assert.ok(!same(sm, 21).some(o => o.url === pr(9)), "the fork's work is not the first session's");
});

// The cut before 2026-12-26: measure the whole snapshot again for every guess.
function slowFit(s, max) {
	const size = x => Buffer.byteLength(JSON.stringify(x));
	if (size(s) <= max) return s;
	let from = 0;
	const cut = () => ({ ...s, messages: s.messages.slice(from), cut: true });
	while (from < s.messages.length && size(cut()) > max) from++;
	return cut();
}
test("a snapshot over the limit is cut at the same message as before, at every limit", () => {
	const s = { id: "s", name: "日本 \"q\"", messages: Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, role: "user", text: "é\n".repeat(i * 3 % 7), gone: undefined })) };
	const full = Buffer.byteLength(JSON.stringify(s));
	for (let max = 0; max <= full + 2; max++) assert.deepEqual(fitRemoteSnapshot(s, max), slowFit(s, max), `limit ${max}`);
});
test("a snapshot over the limit writes each message out at most twice", () => {
	let n = 0;
	const messages = Array.from({ length: 64 }, (_, i) => ({ id: `m${i}`, toJSON() { n++; return { i, text: "x".repeat(100) }; } }));
	assert.ok(fitRemoteSnapshot({ id: "s", messages }, 3000).messages.length < 64);
	assert.ok(n <= 128, `${n} for 64 messages`);
});
