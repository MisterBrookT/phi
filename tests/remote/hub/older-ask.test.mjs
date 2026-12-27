// @area relay/pins @speed commit
// tools 2026-12-28: messages older than the hub's newest 200 are asked of the session's own Pi. Rules: the question goes out with the poll that
// waits or the next one, once; an answer counts for its own session only; no Pi, one from before this, one that left or one that is silent
// gives "nobody there" and never hangs a read.
import assert from "node:assert/strict";
import test from "node:test";
import { olderAsks } from "../../../plugins/remote/hub/older-ask.ts";
import { olderReader } from "../../../plugins/remote/session/older-read.ts";

test("a question goes out once and only its own session answers it", async () => {
	const woken = [], can = new Set(), asks = olderAsks(id => { if (can.has(id)) woken.push(id); return can.has(id); }, { askMs: 60 });
	assert.equal(await asks.ask("a", { before: "1-1" }), undefined, "no Pi, or one that cannot answer"); assert.equal(asks.has("a"), false);
	can.add("a"); const answer = asks.ask("a", { before: "1-1" });
	assert.deepEqual([woken, asks.has("a"), asks.has("b")], [["a"], true, false]);
	const { asks: [q] } = asks.take("a"); assert.equal(q.before, "1-1"); assert.deepEqual(asks.take("a"), {});
	const put = (id, text) => asks.answered(`/agent/${id}/asked/${q.n}`, async () => ({ answer: text }));
	assert.equal(await put("b", "wrong"), true); assert.equal(await put("a", "right"), true); assert.equal(await answer, "right");
	assert.equal(await asks.answered("/agent/a/next", () => assert.fail("not an answer")), false);
	assert.equal(await asks.ask("a", { whole: "x" }), undefined, "a silent Pi"); assert.equal(asks.has("a"), false, "and the question is not left over");
	const left = asks.ask("a", { whole: "x" }); asks.drop("a"); assert.equal(await left, undefined, "a Pi that left");
});

const text = (role, i, more = {}) => ({ role, timestamp: 1000 + i, content: [{ type: "text", text: `${role} ${i}` }], ...more });
async function ask(branch, question) { let out; await olderReader({ branch: () => branch, files: () => ({ cwd: "/tmp" }), addTimes() {}, tell: async (_n, a) => { out = a; } })({ n: 1, ...question }); return out; }

test("a turn of a thousand steps comes in parts, no call without its result; hidden notes are walked over", async () => {
	const turn = [text("user", 0)];
	for (let i = 1; i < 1000; i += 2) turn.push({ role: "assistant", timestamp: 1000 + i, content: [{ type: "toolCall", id: `c${i}`, name: "bash", arguments: { command: "ls" } }] }, { ...text("toolResult", i + 1), toolCallId: `c${i}` });
	const branch = [...turn, ...Array.from({ length: 300 }, (_, i) => ({ role: "custom", display: false, timestamp: 5000 + i })), text("user", 1301)];
	const seen = []; let id = `${1000 + 1301}-${branch.length - 1}`, parts = 0;
	for (let more = true; more; parts++) { const p = await ask(branch, { before: id }); more = p.more; if (p.messages.length) { seen.unshift(...p.messages); id = p.messages[0].id; } }
	assert.deepEqual([seen.length, new Set(seen.map(m => m.id)).size, seen[0].text], [501, 501, "user 0"]); assert.ok(parts > 5, `${parts} parts`);
	assert.equal(seen.flatMap(m => m.tools ?? []).filter(x => x.output == null).length, 0);
	assert.deepEqual(await ask(branch, { before: "999-4" }), { messages: [], more: false, gone: true }, "the session went back meanwhile");
});
