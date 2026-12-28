// @area ui-phone @speed commit
// brook 2026-12-27: "don't hard-code. they are just two styles, one is verbose, one is concise. Same content, just different showing style."
// Rule: the chat is one list of blocks (core/chat-blocks.ts) that knows no style; a style is one entry of core/chat-styles.ts, and
// no other file of the page names one.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chatBlocks, chatBlocksSource } from "../../../plugins/remote/web/core/chat-blocks.ts";
import { FIRST_STYLE, STYLES } from "../../../plugins/remote/web/core/chat-styles.ts";
import { configDefaults } from "../../../plugins/core/config.ts";
import { SCHEMA } from "../../../plugins/core/config-schema.ts";

const web = join(import.meta.dirname, "../../../plugins/remote/web");
const step = (id, name, label, more = {}) => ({ id, name, label, call: `${name} ${label}`, output: "o", ms: 1000, ...more });
const thinking = (id, text, more = {}) => ({ id, text, ...more });
const messages = [
	{ id: "u1", role: "user", text: "ask", timestamp: 1000 },
	{ id: "a1", role: "assistant", text: "a note", timestamp: 2000, thinking: thinking("h1", "first the tests"), tools: [step("t1", "bash", "npm test", { isError: true }), step("t2", "question", "Which?")] },
	{ id: "a2", role: "assistant", text: "", timestamp: 5000, thinking: thinking("h2", "once more"), tools: [step("t3", "bash", "npm test", { images: [{ id: "im" }] }), step("t4", "bash", "publish", { isError: true })] },
	{ id: "a3", role: "assistant", text: "answer", timestamp: 9000 },
	{ id: "c1", role: "system", text: "", html: '<div class="msgcard mc-chat">hi</div>' },
];
const kinds = (s, line) => chatBlocks(s, line).map(b => `${b.kind} ${b.key}`);
const run = (s, line) => chatBlocks(s, line).findLast(b => b.kind === "run");

test("a session is one list of blocks in reading order, each with a key of its own; thinking is a step, a question stands in its place", () => {
	const blocks = chatBlocks({ messages });
	assert.deepEqual(kinds({ messages }), ["message u1", "run ru1", "text a1", "run ra1", "question qt2", "run rt2", "failure ft2", "picture pt3", "text a3", "card c1"]);
	assert.equal(new Set(blocks.map(b => b.key)).size, blocks.length);
	assert.deepEqual(blocks.filter(b => b.kind === "run").map(b => b.steps.map(t => t.id)), [["h1"], ["t1"], ["h2", "t3", "t4"]]);
	assert.deepEqual([blocks[3].repaired, blocks[6].step.id, blocks[6].more], [1, "t4", 0], "npm test worked later in the turn, publish did not");
});

// brook 2026-12-27: "there shouldn't still be 'thinking..' when this style, thinking is just one step". A run is the same block from the
// turn's start, through thinking, a call and a wait, to its end.
test("the run of a turn has one key from before its first step to after its last, and says what it is at", () => {
	const user = messages[0], base = { busy: true, messages: [user] }, at = (more, m) => run({ ...base, ...more, messages: m ? [user, m] : base.messages });
	const answer = more => ({ id: "x", role: "assistant", text: "", timestamp: 2000, ...more });
	const states = [
		[at({}), true, undefined],
		[at({ wait: { text: "Rate limit. Retrying…", since: 5 } }), true, undefined],
		[at({}, answer({ thinking: thinking("h", "so", { live: true }) })), true, "h"],
		[at({}, answer({ thinking: thinking("h", "so"), tools: [step("t", "bash", "ls", { output: undefined })] })), true, "t"],
		[at({}, answer({ thinking: thinking("h", "so"), tools: [step("t", "bash", "ls")] })), true, "t"],
		[at({ busy: false }, answer({ thinking: thinking("h", "so"), tools: [step("t", "bash", "ls")] })), false, "t"],
	];
	for (const [b, going, now] of states) assert.deepEqual([b.key, b.going, b.now?.id], ["ru1", going, now]);
	assert.equal(states[1][0].cause.text, "Rate limit. Retrying…");
	assert.equal(at({ streaming: "ans" }, answer({ tools: [step("t", "bash", "ls")] })).going, false, "the text being written ends the run");
	assert.equal(run({ busy: true, messages: [user, answer({ text: "done" })] }), undefined, "an answer is no reason for a line under it");
});

test("what goes on now comes last: the text being written, then the calls written after it; a question; the wait", () => {
	const busy = { busy: true, messages: [messages[0], { id: "x", role: "assistant", text: "", tools: [{ id: "t", name: "bash", label: "ls", streaming: true }] }] };
	assert.deepEqual(kinds({ ...busy, streaming: "I look" }), ["message u1", "text live", "run rx"]);
	assert.deepEqual(kinds({ ...busy, question: { id: "q" } }).slice(-1), ["question ask"]);
	assert.deepEqual(kinds(busy, "Thinking...").slice(-1), ["wait wait"]);
	assert.equal(chatBlocks({ ...busy, wait: { text: "Compacting the context…", since: 1 } }, "Thinking...").at(-1).text, "Compacting the context…", "a wait's cause is a block too, so every style can say it");
});

// tools 2026-12-27: an idle session showed "Chat 1446m": a reload had cut the call, and a step without a result counted as running for ever.
// Rule: a step runs only while its session works and it is in the last run; else it was cut.
test("a step whose result never came is cut once its session is idle or something came after it", () => {
	const cut = [messages[0], { id: "x", role: "assistant", text: "", timestamp: 2000, tools: [step("t", "bash", "ls", { output: undefined })] }];
	assert.equal(run({ busy: true, messages: cut }).going, true);
	assert.deepEqual(chatBlocks({ busy: false, messages: cut }).slice(1).map(b => [b.kind, b.going, b.step?.id]), [["run", false, undefined], ["failure", undefined, "t"]]);
	const later = [...cut, { id: "u2", role: "user", text: "go on", timestamp: 9000 }];
	assert.deepEqual(chatBlocks({ busy: true, messages: later }).filter(b => b.kind === "run").map(b => [b.key, b.going]), [["ru1", false], ["ru2", true]]);
	assert.equal(run({ busy: true, question: { id: "q" }, messages: cut }).going, true, "a call beside an open question still runs");
});

// brook 2026-12-28: "when I press Esc to stop, the precise command style becomes verbose". The ends of jobs that waited for the turn came
// into the chat as cards. Rule: a job's end is a step of the run it falls in, before or after a stop; it never closes the run.
const job = (id, n, state = "completed") => ({ id, role: "system", text: `Job ${n}: ${state}`, timestamp: 6000, background: { id: String(n), state, command: `mls run ${n}`, output: `log of ${n}`, truncated: false } });
test("a job's end is a step: it joins the run, also after a stop, and a failed one is counted, not repaired", () => {
	const stopped = [messages[0], { id: "x", role: "assistant", text: "", timestamp: 2000, tools: [step("t", "bash", "ls")] }, job("j1", 20), job("j2", 19, "failed"), job("j3", 21)];
	assert.deepEqual(kinds({ messages: stopped }), ["message u1", "run ru1"]);
	const r = run({ messages: stopped }); assert.deepEqual([r.steps.map(t => t.id), r.going, r.jobsFailed, r.repaired], [["t", "j1", "j2", "j3"], false, 1, 0]);
	const went = [...stopped, { id: "u2", role: "user", text: "continue bro.", timestamp: 9000 }];
	assert.deepEqual(kinds({ busy: true, messages: went }), ["message u1", "run ru1", "message u2", "run ru2"]);
	const answered = [messages[0], messages[3], job("j1", 18), { id: "y", role: "assistant", text: "", timestamp: 7000, tools: [step("t2", "read", "a.md")] }, { id: "z", role: "assistant", text: "done", timestamp: 8000 }];
	assert.deepEqual(kinds({ messages: answered }), ["message u1", "text a3", "run ra3", "text z"], "it wakes Pi: its end and what Pi does then are one run");
	assert.equal(run({ busy: true, messages: answered.slice(0, 3) }).going, true, "and the line says so at once");
	const note = { id: "n1", role: "system", text: "Job 19 failed: update step 7", note: "job 19 failed, update step 7", block: { preview: "p", full: "f" } }; // comes with the end of a job a plan step waits for
	assert.deepEqual(run({ messages: [stopped[0], stopped[1], note, stopped[3]] }).steps.map(t => t.id), ["t", "n1", "j2"]);
	assert.deepEqual(kinds({ messages: [stopped[0], { ...note, note: undefined }] }), ["message u1", "card n1"], "any other message stays a card");
});

// tools 2026-12-28: "muted grey Stopped for a confirmed user stop, not red; keep real failures red even alongside a stop; if cause unknown, keep interrupted".
test("what brook's stop cut is said as stopped; a failure beside it and a cut nobody explains stay failures", () => {
	const at = tools => chatBlocks({ messages: [messages[0], { id: "x", role: "assistant", text: "", timestamp: 2000, tools }] }).slice(2).map(b => [b.kind, b.step.id, b.more]);
	const killed = step("k", "bash", "sleep 9", { isError: true, stopped: true }), half = step("h", "bash", "", { output: undefined, stopped: true }), failed = step("f", "bash", "publish", { isError: true });
	assert.deepEqual(at([killed, half]), [["stopped", "h", 1]]);
	assert.deepEqual(at([failed, killed]), [["failure", "f", 0], ["stopped", "k", 0]]);
	assert.deepEqual(at([step("u", "bash", "ls", { output: undefined })]), [["failure", "u", 0]]);
	const woken = run({ busy: true, messages: [messages[0], { id: "x", role: "assistant", text: "", timestamp: 2000, tools: [half] }, job("j1", 20)] });
	assert.deepEqual([woken.going, woken.now.id], [true, "j1"], "a job's end wakes Pi: the cut call does not run again");
});

test("the styles are the setting's values, with the same fields; no other file of the page names one", () => {
	assert.deepEqual(Object.keys(STYLES), SCHEMA.fields.density.values);
	assert.equal(FIRST_STYLE, configDefaults().density);
	const fields = Object.values(STYLES).map(s => Object.keys(s).join()); assert.equal(new Set(fields).size, 1);
	const files = readdirSync(web, { recursive: true }).filter(f => f.endsWith(".ts") && f !== join("core", "chat-styles.ts"));
	assert.ok(files.length > 50);
	const names = new RegExp(`(["'\`])(${Object.keys(STYLES).join("|")})\\1`);
	assert.deepEqual(files.filter(f => names.test(readFileSync(join(web, f), "utf8"))), [], "a style is read from STYLES, never compared by name");
	assert.doesNotMatch(chatBlocksSource, /density|STYLES/);
});

// brook 2026-12-27: "for style, one source of truth". Rule: the steps' css has no number and no colour of its own, only tokens.
test("the steps' css takes every size and colour from the tokens", () => {
	const css = readFileSync(join(web, "features", "steps", "css", "46-steps.ts"), "utf8").split("String.raw`")[1].replace(/@media\([^)]*\)/g, "");
	assert.deepEqual(css.match(/\d+px|#[0-9a-f]{3,8}\b|rgba?\(/gi), null);
});
