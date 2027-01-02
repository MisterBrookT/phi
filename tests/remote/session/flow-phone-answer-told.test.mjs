// @area chat @speed pr
// 2026-01-02: the add-on notes when brook last wrote, from what phi says on the session's bus. Two things he does on the phone were never
// said there: an answer to an open question (it goes through the question's own function) and a "/command" from the page's command route.
// He then counts as offline, and his next question could be answered by itself. Rule: each answer, tapped or typed, and each command is
// said once, and still takes effect once.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BROOK_INPUT } from "../../../plugins/core/brook-input.ts";
import { addonName } from "../../../plugins/core/both-names.ts";
import { QUESTION_ANSWER, QUESTION_OPEN, trackQuestion } from "../../../plugins/core/question-events.ts";
import registerRemote from "../../../plugins/remote/index.ts";
import { piSession, say } from "../../helpers/pi-session.mjs";
import { sessionHub } from "../../helpers/session-hub.mjs";

test("a phone's answer and command take effect once and are said once to the add-on", async t => {
	const dir = await mkdtemp(join(tmpdir(), "phi-told-"));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	const tokenPath = join(dir, "token"), { port } = await sessionHub(t, tokenPath), said = [], got = [], ran = [];
	let bus;
	const addon = pi => {
		bus = pi.events;
		bus.on(addonName(QUESTION_ANSWER), d => said.push([d.id, d.answer])); bus.on(addonName(BROOK_INPUT), d => said.push(["input", d.text]));
		pi.registerCommand("mark", { description: "a command of the add-on", handler: async args => { ran.push(args); } });
	};
	const h = await piSession(t, () => say("ok"), { tools: [], extensions: [addon, pi => registerRemote(pi, { port, tokenPath, transports: [] })] });
	await h.session.prompt("/rc");
	const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" }, id = h.session.sessionManager.getSessionId();
	// The hub takes a tap or a command once it has heard of the question or the command.
	const post = async (path, body) => { await t.waitFor(async () => assert.ok((await fetch(`http://127.0.0.1:${port}/api/sessions/${id}/${path}`, { method: "POST", headers, body: JSON.stringify(body) })).ok, `${path} is taken`), { timeout: 5000 }); };
	const ask = async (q, path, body) => {
		const off = trackQuestion({ id: q, session: id, question: "Which?", options: [{ label: "A" }], answer: a => { got.push([q, a]); off(); }, cancel() {} });
		bus.emit(QUESTION_OPEN, { id: q, question: "Which?", options: [{ label: "A" }] });
		await post(path, body); await t.waitFor(() => assert.ok(said.some(s => s[0] === q), `${q} is said`), { timeout: 5000 });
	};
	await ask("tapped", "action", { action: "answer", value: "A" });
	await ask("typed", "prompt", { cid: "cid-ansaaaaa", text: "my own" });
	assert.deepEqual(got, [["tapped", "A"], ["typed", "my own"]]); assert.deepEqual(said, got);
	said.length = 0; await post("command", { text: "/mark now" }); await t.waitFor(() => assert.ok(ran.length && said.length, `ran ${ran.length}, said ${said.length}`), { timeout: 5000 });
	assert.deepEqual(ran, ["now"]); assert.deepEqual(said, [["input", "/mark now"]]);
});
