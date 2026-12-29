// @area chat @speed commit
// brook 2026-12-29 ("see orca's /side, i want that"): the side chat's file "holds only what the model still sees (what follows the
// last compaction plus its summary, up to the last complete message: no tool call without its result, no half answer)".
import '../../helpers/hermetic.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { SessionManager, buildSessionContext } from "@earendil-works/pi-coding-agent";
import { getCurrentTools } from "@earendil-works/pi-ai";
import { sideHistory } from "../../../plugins/remote/session/side.ts";
import { sideTitle } from "../../../plugins/remote/api/side-chat.ts";

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
let at = 0;
const user = text => ({ role: "user", content: text, timestamp: ++at });
const say = (text, stopReason = "stop") => ({ role: "assistant", api: "x", provider: "p", model: "m", content: [{ type: "text", text }], stopReason, usage, timestamp: ++at });
const calls = (...ids) => ({ ...say("", "toolUse"), content: ids.map(id => ({ type: "toolCall", id, name: "bash", arguments: {} })) });
const result = (toolCallId, more = {}) => ({ role: "toolResult", toolCallId, toolName: "bash", content: [{ type: "text", text: `out ${toolCallId}` }], isError: false, timestamp: ++at, ...more });
const session = messages => { const sm = SessionManager.inMemory("/tmp"); for (const m of messages) sm.appendMessage(m); return sm; };
const text = m => m.summary ?? (typeof m.content === "string" ? m.content : m.content.map(p => p.text ?? p.id).join());
const seen = entries => buildSessionContext(entries).messages.map(m => `${m.role}:${text(m)}`);

test("up to the last complete message: an open tool call goes with the results it already has; so does a cut answer, wherever it is", () => {
	const sm = session([user("one"), say("half", "aborted"), user("two"), calls("a"), result("a"), calls("b", "c"), result("b")]);
	const out = sideHistory(sm.getBranch());
	assert.deepEqual(seen(out), ["user:one", "user:two", "assistant:a", "toolResult:out a"]);
	out.forEach((e, i) => assert.equal(e.parentId, out[i - 1]?.id ?? null, "one line, no gap"));
	assert.equal(sm.getBranch().length, 7, "the main chat's own entries are as they were");
});

test("after a compaction: its summary, what it kept and what came after; nothing older, and no state of the main session", () => {
	const sm = session([user("old"), say("old answer")]);
	sm.appendCompaction("first summary", sm.getLeafId(), 1);
	const cut = sm.appendMessage(say("half", "aborted")); sm.appendMessage(user("kept")); sm.appendMessage(say("kept answer"));
	sm.appendCompaction("the summary", cut, 10);
	sm.appendCustomEntry("phi-agent", { role: "desk" }); sm.appendSessionInfo("Main"); sm.appendMessage(user("new")); sm.appendMessage(say("new answer"));
	sm.appendCustomMessageEntry("phi-health", "only brook sees this", true); sm.appendCustomMessageEntry("note", "the model sees this", true);
	const out = sideHistory(sm.getBranch());
	assert.deepEqual(seen(out), ["compactionSummary:the summary", "user:kept", "assistant:kept answer", "user:new", "assistant:new answer", "custom:the model sees this"]);
	assert.doesNotMatch(JSON.stringify(out), /old|first summary|desk|only brook/);
});

// 2026-12-30, the first real side chat beside a compacted one had no read, bash, edit or write, and its question cost $1.10: Pi
// keeps the tools of before a compaction in the compaction's own entry, but on opening a file it only counts system messages.
test("after a compaction it has the main chat's tools and system text, so the model's cache of the main chat serves it too", () => {
	const tool = name => ({ name, description: name, parameters: { type: "object", properties: {} } });
	const system = more => ({ role: "system", content: "", timestamp: ++at, ...more });
	const sm = session([system({ content: "base", sections: { rules: "r1" }, toolsAdded: ["read", "bash", "mail"].map(tool) }), user("old"), say("old answer"), system({ sections: { rules: "r2" } })]);
	const kept = sm.appendMessage(user("kept")); sm.appendCompaction("the summary", kept, 10);
	sm.appendMessage(system({ toolsRemoved: [{ name: "mail" }] })); sm.appendMessage(user("new"));
	const out = sideHistory(sm.getBranch()), onOpening = out.flatMap(e => e.type === "message" && e.message.role === "system" ? [e.message] : []);
	assert.deepEqual(getCurrentTools(onOpening).map(t => t.name), ["read", "bash"], "what Pi restores when it opens the file");
	assert.deepEqual(buildSessionContext(out).messages, buildSessionContext(sm.getBranch()).messages, "the same request as the main chat's, from its first byte");
	assert.equal(new Set(out.map(e => e.id)).size, out.length);
});

test("the main chat's plan is not the side chat's: its text stays, its state does not", () => {
	const plan = { plan: [{ step: "ship it", status: "in_progress" }] };
	const out = sideHistory(session([user("go"), calls("p"), result("p", { toolName: "update_plan", details: plan })]).getBranch());
	assert.equal(out[2].message.details, undefined); assert.equal(seen(out)[2], "toolResult:out p");
});

test("the name is the question's first line, cut at a word", () => {
	assert.equal(sideTitle("  why is   it slow?\nmore"), "why is it slow?"); assert.equal(sideTitle(""), "Side chat");
	const long = sideTitle("what does the second function in this module do when the list is empty"); assert.equal(long, "what does the second function in this module do…");
});
