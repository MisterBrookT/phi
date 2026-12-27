// @area ui-phone @speed commit
// brook 2026-12-27: "don't hard-code. they are just two styles, one is verbose, one is concise. Same content, just different showing style."
// Rule: the chat is one list of blocks (core/chat-blocks.ts) that knows no style; a style is one entry of core/chat-styles.ts, and
// no other file of the page names one.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chatBlocks } from "../../../plugins/remote/web/core/chat-blocks.ts";
import { FIRST_STYLE, STYLES } from "../../../plugins/remote/web/core/chat-styles.ts";
import { configDefaults } from "../../../plugins/core/config.ts";
import { SCHEMA } from "../../../plugins/core/config-schema.ts";

const web = join(import.meta.dirname, "../../../plugins/remote/web");
const step = (id, name, label, more = {}) => ({ id, name, label, call: `${name} ${label}`, output: "o", ms: 1000, ...more });
const messages = [
	{ id: "u1", role: "user", text: "ask", timestamp: 1000 },
	{ id: "a1", role: "assistant", text: "a note", timestamp: 2000, tools: [step("t1", "bash", "npm test", { isError: true }), step("t2", "question", "Which?")] },
	{ id: "a2", role: "assistant", text: "", timestamp: 5000, tools: [step("t3", "bash", "npm test", { images: [{ id: "im" }] }), step("t4", "bash", "publish", { isError: true })] },
	{ id: "a3", role: "assistant", text: "answer", timestamp: 9000 },
	{ id: "c1", role: "system", text: "", html: '<div class="msgcard mc-chat">hi</div>' },
];
const kinds = s => chatBlocks(s).map(b => `${b.kind} ${b.key}`);

test("a session is one list of blocks in reading order, each with a key of its own", () => {
	const blocks = chatBlocks({ messages });
	assert.deepEqual(blocks.map(b => `${b.kind} ${b.key}`), ["message u1", "text a1", "run t1", "failure ft1", "question qt2", "picture pt3", "text a3", "card c1"]);
	const run = blocks[2];
	assert.deepEqual([run.steps.length, run.work.length, run.repaired, run.going, run.ms], [4, 3, 1, false, 7000], "one npm test was repaired; from the first answer to the next text");
	assert.deepEqual([blocks[3].step.id, blocks[3].more], ["t4", 0]);
});

test("what goes on now is a block too, and a key stays when the turn goes on", () => {
	const busy = { busy: true, messages: messages.slice(0, 3) };
	const now = chatBlocks(busy, "Thinking...");
	assert.deepEqual(now.map(b => b.key), ["u1", "a1", "t1", "qt2", "pt3", "wait"]);
	assert.equal(now[2].going, true); assert.equal(now[2].now.id, "t4");
	assert.deepEqual(kinds({ ...busy, streaming: "ans" }).slice(-1), ["text live"]);
	assert.equal(chatBlocks({ ...busy, streaming: "ans" })[2].going, false, "the text being written ends the run");
	assert.deepEqual(kinds({ ...busy, question: { id: "q" } }).slice(-1), ["question ask"]);
});

test("the styles are the setting's values, with the same fields; no other file of the page names one", () => {
	assert.deepEqual(Object.keys(STYLES), SCHEMA.fields.density.values);
	assert.equal(FIRST_STYLE, configDefaults().density);
	const fields = Object.values(STYLES).map(s => Object.keys(s).join()); assert.equal(new Set(fields).size, 1);
	const files = readdirSync(web, { recursive: true }).filter(f => f.endsWith(".ts") && f !== join("core", "chat-styles.ts"));
	assert.ok(files.length > 50);
	const names = new RegExp(`(["'\`])(${Object.keys(STYLES).join("|")})\\1`);
	assert.deepEqual(files.filter(f => names.test(readFileSync(join(web, f), "utf8"))), [], "a style is read from STYLES, never compared by name");
	assert.doesNotMatch(chatBlocks.toString(), /density|STYLES/);
});
