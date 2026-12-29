// @area chat @speed pr
// brook 2026-12-29 ("see orca's /side, i want that ... that's insane, i need that"). The whole way with nothing faked but the
// model: a real Pi in its own tmux server, a real hub that starts the side chat's Pi, and the page. Rules: /side while the main
// turn runs starts a session that knows this chat up to its last complete message; the main turn, chat and file are not touched;
// the side chat has the same folder, model and thinking level, is listed under its parent, is asked once, and comes back.
import '../helpers/hermetic.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { chmodSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { groupsHub } from "../../plugins/remote/hub/groups.ts";
import { launchPi, markHubProcess } from "../../plugins/core/launch.ts";
import { sessionHub } from "../helpers/session-hub.mjs";
import { testTmux } from "../helpers/tmux-socket.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url)), hasTmux = spawnSync("tmux", ["-V"]).status === 0;
const until = async (what, ok, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) { const v = await ok(); if (v) return v; } assert.fail(`never: ${what}`); };
const textOf = m => typeof m.content === "string" ? m.content : (m.content ?? []).map(p => p.text ?? "").join("");

/** The model: "main job" runs one command, then its answer waits for release(). Everything else is answered with its question. */
async function model(t) {
	const asked = []; let release; const held = new Promise(ok => { release = ok; });
	const server = createServer(async (req, res) => {
		let body = ""; for await (const c of req) body += c;
		const input = JSON.parse(body), msgs = input.messages, last = msgs.at(-1); asked.push(input);
		res.writeHead(200, { "content-type": "text/event-stream" });
		const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: "fake", choices: [{ index: 0, delta, finish_reason: finish }], ...(finish ? { usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } } : {}) })}\n\n`);
		if (last.role === "user" && textOf(last) === "main job") {
			send({ role: "assistant", content: "", tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "bash", arguments: JSON.stringify({ command: "echo forty-two" }) } }] }); send({}, "tool_calls");
		} else if (last.role === "tool") { send({ role: "assistant", content: "half of the main answer" }); await held; send({ content: ", and the rest" }); send({}, "stop"); }
		else { send({ role: "assistant", content: `answer to: ${textOf(last)}` }); send({}, "stop"); }
		res.end("data: [DONE]\n\n");
	});
	await new Promise(ok => server.listen(0, "127.0.0.1", ok));
	t.after(() => { release(); server.closeAllConnections(); server.close(); });
	return { asked, release, url: `http://127.0.0.1:${server.address().port}/v1` };
}

test("a side question beside a running turn, from the page and from the terminal", { skip: !hasTmux && "tmux is not installed" }, async t => {
	const agent = process.env.PI_CODING_AGENT_DIR, home = realpathSync(process.env.HOME), work = join(home, "work"), bin = join(home, "bin"), sessionsDir = join(agent, "sessions");
	for (const d of [work, bin, sessionsDir]) mkdirSync(d, { recursive: true });
	const llm = await model(t), { socket, tmux } = testTmux(t), tokenPath = join(process.env.PHI_HOME, "hub-token");
	writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { fake: { baseUrl: llm.url, api: "openai-completions", apiKey: "fake", models: [{ id: "one", contextWindow: 100000, maxTokens: 1000 }, { id: "two", reasoning: true, contextWindow: 100000, maxTokens: 1000 }] } } }));
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fake", defaultModel: "one", defaultThinkingLevel: "low", quietStartup: true }));
	// The hub runs `node <flags> "$(command -v pi)"`: this pi is Pi's own command with this checkout's remote plugin.
	const ext = join(bin, "remote.ts");
	writeFileSync(ext, `import remote from ${JSON.stringify(join(root, "plugins/remote/index.ts"))};\nexport default pi => remote(pi, { port: Number(process.env.SIDE_PORT), tokenPath: ${JSON.stringify(tokenPath)}, transports: [] });\n`);
	writeFileSync(join(bin, "pi"), `#!/usr/bin/env node\nprocess.argv.push("--no-extensions", "-e", ${JSON.stringify(ext)});\nimport(${JSON.stringify(join(root, "node_modules/@earendil-works/pi-coding-agent/dist/cli.js"))});\n`); chmodSync(join(bin, "pi"), 0o755);
	markHubProcess(); process.env.PATH = `${bin}:${process.env.PATH}`; // tmux gives a new session the PATH of whoever makes it
	let port; const starts = [];
	const env = () => ({ ...Object.fromEntries(["HOME", "TMPDIR", "PHI_HOME", "PI_CODING_AGENT_DIR", "PHI_HERMETIC", "PHI_TMUX_SOCKET"].flatMap(k => process.env[k] ? [[k, process.env[k]]] : [])), SIDE_PORT: String(port), PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1" });
	const launch = (cwd, session, first) => { starts.push(session); return launchPi(cwd, { session, ...first, socket, env: { ...env(), ...first?.env } }); };
	const hub = await sessionHub(t, tokenPath, { home, sessionsDir, launch, plugins: [groupsHub({ tickMs: 200 })], phiHome: process.env.PHI_HOME, stopped: { running: () => new Set() } }); port = hub.port;
	const token = readFileSync(tokenPath, "utf8").trim(), base = `http://127.0.0.1:${port}`, headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
	const list = async () => (await fetch(`${base}/api/sessions`, { headers })).json();
	const files = () => readdirSync(sessionsDir, { recursive: true }).filter(f => f.endsWith(".jsonl")).map(f => join(sessionsDir, f));
	const entries = f => readFileSync(f, "utf8").trim().split("\n").map(l => JSON.parse(l));
	const fileOf = id => files().find(f => f.includes(id));

	const mainId = "0a0a0a0a-1111-4222-8333-444444444444";
	await launch(work, undefined, { sessionId: mainId, name: "Main", model: "fake/two:high", prompt: "main job" });
	const pane = () => tmux("capture-pane", "-p", "-t", "=Main:"), type = async text => { tmux("send-keys", "-t", "=Main:", "-l", text); await until(`${text} in the box`, () => pane().includes(text)); tmux("send-keys", "-t", "=Main:", "Enter"); };
	try { await until("the main turn is on its last answer", async () => (await list()).some(s => s.id === mainId && s.busy) && pane().includes("half of the main answer")); } catch (e) { t.diagnostic(tmux("list-sessions")); t.diagnostic(pane()); throw e; }
	const mainFile = fileOf(mainId), before = readFileSync(mainFile);

	const browser = await chromium.launch(); t.after(() => browser.close());
	const page = await browser.newPage({ viewport: { width: 1180, height: 820 } }), errors = []; page.on("pageerror", e => errors.push(e.message)); page.setDefaultTimeout(30_000);
	await page.goto(`${base}/#token=${token}`); await page.locator("#messages").getByText("half of the main answer").waitFor();
	await page.locator("#input").pressSequentially("/si"); await page.locator("#mentionList").getByText("side", { exact: false }).first().waitFor();
	assert.match(await page.locator("#mentionList").textContent(), /beside this chat/);
	await page.locator("#input").fill("/side what is the number?"); await page.locator("#input").press("Meta+Enter");
	// At once: before its Pi is up, the question stands in the other half and the cursor is there.
	const first = await page.evaluate(() => ({ focus: document.activeElement.id, split: document.body.classList.contains("ws-split-b"), pending: document.querySelector("#messages .msg.pending .bubble")?.textContent, id: active, up: sessions.some(s => s.id === active) }));
	assert.deepEqual({ ...first, id: undefined }, { focus: "input", split: true, pending: "what is the number?", id: undefined, up: false });
	const sideId = first.id;
	await page.locator("#messages").getByText("answer to: what is the number?").waitFor();
	await page.waitForFunction(() => !document.querySelector("#messages .msg.pending"));
	assert.equal(await page.locator("#messages .msg.user").getByText("what is the number?").count(), 1, "the question once");
	assert.equal(await page.getByText("knows the chat above; the main chat goes on with its work").count(), 1, "the note phi added is a box he can open");
	await page.screenshot({ path: "/tmp/phi-scratch/side-real-ipad.png" });

	const row = (await list()).find(s => s.id === sideId), full = await (await fetch(`${base}/api/sessions/${sideId}?after=0`, { headers })).json();
	assert.deepEqual([row.parent, row.name, row.cwd], [mainId, "what is the number?", work]);
	assert.deepEqual([full.meta.selectedModel, full.meta.thinking], ["fake/two", "high"], "the main chat's model and level, not the defaults");
	const ask = llm.asked.find(q => textOf(q.messages.at(-1)) === "what is the number?"), roles = ask.messages.map(m => m.role).filter(r => r !== "system" && r !== "developer");
	assert.deepEqual(roles, ["user", "assistant", "tool", "user", "user"], "the chat, the instruction, the question; not the half answer");
	assert.match(JSON.stringify(ask.messages), /forty-two/); assert.doesNotMatch(JSON.stringify(ask.messages), /half of the main answer/);
	assert.match(textOf(ask.messages.at(-2)), /^This is a side chat[^]*main agent goes on/); assert.ok(ask.tools.some(x => x.function.name === "bash"), "it has tools");
	assert.equal(entries(fileOf(sideId))[0].parentSession, mainFile);
	// The main chat: the same bytes, the same turn, still running.
	assert.ok(before.equals(readFileSync(mainFile)), "the main file is byte-identical"); assert.ok((await list()).find(s => s.id === mainId).busy, "its turn still runs");
	assert.doesNotMatch(await (await fetch(`${base}/api/sessions/${mainId}?after=0`, { headers })).text(), /what is the number/);

	// The terminal: the same command there, no page involved; a bare one is named from what is asked first.
	await type("/btw why bash?");
	const second = await until("a second side chat", async () => (await list()).find(s => s.name === "why bash?")); assert.equal(second.parent, mainId);
	await until("the terminal says its name", () => pane().includes("Side chat started: why bash?"));
	await until("its answer", () => llm.asked.some(q => textOf(q.messages.at(-1)) === "why bash?"));
	await page.evaluate(() => wsClosePane()); await page.waitForFunction(id => active === id, mainId);
	await page.locator("#input").fill("/side"); await page.locator("#input").press("Meta+Enter");
	const bareId = await page.evaluate(() => active); assert.notEqual(bareId, mainId);
	await page.keyboard.type("typed at once"); await page.keyboard.press("Meta+Enter"); // its Pi may not be up yet: the message waits for it
	await page.locator("#messages").getByText("answer to: typed at once").waitFor();
	await until("its name", async () => (await list()).find(s => s.id === bareId)?.name === "typed at once");

	// The main turn ends as if nothing had been asked.
	assert.ok(before.equals(readFileSync(mainFile)));
	llm.release(); await until("the main turn ends", async () => !(await list()).find(s => s.id === mainId).busy);
	const users = entries(mainFile).filter(e => e.type === "message" && e.message.role === "user").map(e => textOf(e.message)); assert.deepEqual(users, ["main job"]);
	assert.equal(entries(mainFile).filter(e => e.message?.role === "assistant").at(-1).message.content.at(-1).text, "half of the main answer, and the rest");
	assert.doesNotMatch(readFileSync(mainFile, "utf8"), /what is the number|why bash|typed at once|side chat/i);

	// Closed from its menu: the main chat is alone again. Started again: under its parent, and its question is not asked twice.
	page.on("dialog", d => d.accept());
	await until("the side chat is idle", async () => !(await list()).find(s => s.id === bareId).busy);
	await page.evaluate(id => closeSession(id, false), bareId);
	await page.waitForFunction(id => active === id && !document.body.classList.contains("ws-split"), mainId);
	await page.evaluate(id => sessionApi("action", [id], "", { body: JSON.stringify({ action: "close" }) }), sideId);
	await until("it is closed", async () => !(await list()).some(s => s.id === sideId));
	const n = llm.asked.length;
	const back = await until("it may start again", async () => { const r = await fetch(`${base}/api/resume`, { method: "POST", headers, body: JSON.stringify({ path: fileOf(sideId), parent: mainId }) }); return r.ok; }); assert.ok(back);
	const again = await until("it is back", async () => (await list()).find(s => s.id === sideId)); assert.deepEqual([again.parent, again.name], [mainId, "what is the number?"]);
	await fetch(`${base}/api/sessions/${sideId}/prompt`, { method: "POST", headers, body: JSON.stringify({ cid: "after", text: "still there?" }) });
	await until("it answers", () => llm.asked.some(q => textOf(q.messages.at(-1)) === "still there?"));
	assert.equal(llm.asked.length, n + 1, "one request since it came back"); assert.deepEqual(errors, []);
});
