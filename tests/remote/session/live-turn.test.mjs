// @area relay/pins @speed commit
// brook 2026-12-27: "thinking is just one step"; a wait says its cause. Rules: thinking is a field of its own on the answer (never a tool);
// lists carry only its start, the whole of it is read when it is opened; a retry, a compaction, a provider's refusal set the session's
// `wait`, and whatever comes next clears it, a failed compaction too.
import test from "node:test";
import assert from "node:assert/strict";
import { trackTurn } from "../../../plugins/remote/session/live-turn.ts";
import { lightMessage, remoteMessages, shortenOldThoughts, streamingRow } from "../../../plugins/remote/session/remote-state.ts";

const long = "why ".repeat(200).trim();
const answer = { role: "assistant", timestamp: 7, content: [{ type: "thinking", thinking: long }, { type: "text", text: "yes" }, { type: "toolCall", id: "t", name: "bash", arguments: { command: "ls" } }] };
const wait = ms => new Promise(r => setTimeout(r, ms));
function pi() { const on = new Map(); return { on: (n, f) => on.set(n, [...(on.get(n) ?? []), f]), fire: (n, e = {}) => { for (const f of on.get(n) ?? []) f({ type: n, ...e }); } }; }

test("an answer's thinking is a field of its own, also when it is all there is; none is made up", () => {
	const [m] = remoteMessages([answer]);
	assert.equal(m.thinking.text, long); assert.deepEqual(m.tools.map(t => t.name), ["bash"]);
	const [only] = remoteMessages([{ ...answer, content: answer.content.slice(0, 1) }]);
	assert.equal(only.text, ""); assert.equal(only.thinking.text, long);
	assert.ok(!("thinking" in remoteMessages([{ ...answer, content: answer.content.slice(1) }])[0]));
});

test("lists carry the start of a thought; old thoughts are shortened before they cost old messages", () => {
	const [m] = remoteMessages([answer]), light = lightMessage(m, 240);
	assert.equal(light.thinking.text.length, 240); assert.equal(light.thinking.cut, true); assert.equal(m.thinking.text, long, "the hub keeps the whole");
	const list = [1, 2].map(i => remoteMessages([{ ...answer, timestamp: i }])[0]);
	shortenOldThoughts(list, long.length);
	assert.ok(list[0].thinking.text.length < 250); assert.equal(list[1].thinking.text, long, "the newest stays whole");
});

test("the answer being written has the id it will have, and is thinking only while that is its last part", () => {
	const part = n => streamingRow({ ...answer, content: answer.content.slice(0, n) }, [], 0);
	assert.equal(part(1).thinking.live, true); assert.equal(part(1).id, remoteMessages([answer])[0].id);
	assert.equal(part(3).thinking.live, undefined); assert.equal(part(3).tools[0].id, "t");
	assert.equal(part(1).thinking.cut, true, "only its start is sent");
	assert.ok(!("cut" in streamingRow({ ...answer, content: [{ type: "thinking", thinking: "all of it." }] }, [], 0).thinking));
	assert.equal(streamingRow(undefined, [], 0), undefined);
});

test("a wait names its cause and is cleared by what comes next", async () => {
	const p = pi(); let pushes = 0; const turn = trackTurn(p, () => pushes++, 5), text = () => turn.fields().wait?.text;
	const fail = m => p.fire("message_end", { message: { role: "assistant", content: [], stopReason: "error", errorMessage: m } });
	p.fire("agent_start"); fail("429 rate limit exceeded"); p.fire("agent_end"); assert.equal(text(), undefined, "Pi may settle first");
	await wait(20); assert.equal(text(), "Rate limit. Retrying…"); assert.ok(pushes > 0);
	p.fire("agent_start"); assert.equal(text(), undefined);
	fail("503 server error"); p.fire("agent_end"); p.fire("agent_settled"); await wait(20); assert.equal(text(), undefined, "it gave up: no wait");
	for (const end of ["session_compact", "session_compact_failed"]) { p.fire("session_before_compact"); assert.equal(text(), "Compacting the context…"); p.fire(end); assert.equal(text(), undefined, end); }
	p.fire("after_provider_response", { status: 529 }); await wait(20); assert.match(text(), /overloaded\. Waiting for the provider/);
	p.fire("after_provider_response", { status: 200 }); assert.equal(text(), undefined);
});
