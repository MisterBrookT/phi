// @area ui-phone @speed commit
// brook 2026-12-27 (chat detail as in Roam, level 3 "With thinking"). Rule: Pi's thinking goes to the page only while the setting
// is 3, cut at 2,000 characters, never the redacted kind or a signature, and it goes first when a snapshot is too big. At 1, 2
// and 4 the snapshot is byte for byte what it was.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const H = process.env.PHI_HOME = mkdtempSync(join(tmpdir(), "phi-think-"));
const { remoteMessages, sendsThinking } = await import("../../../plugins/remote/session/remote-state.ts");
const { fitRemoteSnapshot } = await import("../../../plugins/remote/session/fit-snapshot.ts");
const think = (thinking, more = {}) => ({ type: "thinking", thinking, thinkingSignature: "SECRET-SIGNATURE", ...more });
const say = (timestamp, ...content) => ({ role: "assistant", timestamp, content });
const chat = [
	{ role: "user", timestamp: 1, content: "go" },
	say(2, think("first idea"), think("second"), { type: "toolCall", id: "c1", name: "read", arguments: { path: "a.ts" } }),
	{ role: "toolResult", toolCallId: "c1", content: [{ type: "text", text: "ok" }] },
	say(3, think("only thinking")),
	say(4, think("hidden", { redacted: true }), { type: "text", text: "done" }),
	say(5, think("x".repeat(5000)), { type: "text", text: "end" }),
];
const without = chat.map(m => m.role === "assistant" ? { ...m, content: m.content.filter(p => p.type !== "thinking") } : m);

test("the setting decides: 3 sends it, 1, 2 and 4 send what was sent before", () => {
	mkdirSync(join(H, "config"));
	const at = detail => { writeFileSync(join(H, "config", "settings.json"), JSON.stringify({ chat: { detail } })); return sendsThinking(); };
	assert.deepEqual([1, 2, 3, 4].map(at), [false, false, true, false]);
	const plain = JSON.stringify(remoteMessages(chat, undefined, 0, "", false));
	assert.equal(plain, JSON.stringify(remoteMessages(without)), "the rows of a chat without any thinking");
	assert.equal(plain, JSON.stringify(remoteMessages(chat)));
	writeFileSync(join(H, "config", "settings.json"), "{ oops"); assert.equal(typeof sendsThinking(), "boolean", "a broken file stops no session");
});

test("only the readable text, cut, on the message it belongs to", () => {
	const rows = remoteMessages(chat, undefined, 0, "", true), by = t => rows.find(m => m.timestamp === t);
	assert.equal(by(2).thinking, "first idea\n\nsecond");
	assert.equal(by(3).thinking, "only thinking"); assert.equal(by(3).text, "");
	assert.equal(by(4).thinking, undefined);
	assert.ok(by(5).thinking.startsWith("x".repeat(2000)) && by(5).thinking.length < 2020);
	assert.doesNotMatch(JSON.stringify(rows), /SECRET|hidden/);
});

test("a snapshot that is too big loses its thinking before any message", () => {
	const messages = remoteMessages(chat, undefined, 0, "", true), bare = remoteMessages(without), size = Buffer.byteLength(JSON.stringify({ messages }));
	assert.equal(fitRemoteSnapshot({ messages }, size).messages[1].thinking, "first idea\n\nsecond", "it fits: nothing goes");
	const fit = fitRemoteSnapshot({ messages }, size - 1).messages;
	assert.equal(JSON.stringify(fit), JSON.stringify(bare));
	assert.equal(messages[1].thinking, "first idea\n\nsecond", "the given snapshot is not changed");
});
