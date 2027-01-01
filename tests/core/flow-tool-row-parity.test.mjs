// @area ui-phone @speed pr
// @passes-on-base 2027-01-02 taken over from phi's add-on, which tested phi's own code; the code did not change
// brook 11-09: "on iPad, web_search shows no detail, only 'web search', but on the Mac it shows it. Fix such inconsistency", then "ensure
// consistency at every status". The page's tool head is the Mac's call line, word for word, in every state: being written, running, done,
// failed, aborted. The calls are from a real session (fixtures/tool-parity); tide_chart is a made-up plugin's tool with its own call line.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { CustomMessageComponent, createBashToolDefinition, createEditToolDefinition, createReadToolDefinition, createWriteToolDefinition, initTheme } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { recordMessageBox, recordToolRenderers } from "../../plugins/core/shown-renderers.ts";
import { toolSummary, toolSummaryRenderer } from "../../plugins/core/tool-summary.ts";
import { startRemoteHub } from "../../plugins/remote/hub/remote-hub.ts";
import registerRemote from "../../plugins/remote/index.ts";
import { remoteMessages } from "../../plugins/remote/session/remote-state.ts";
import { newPage, useBrowser } from "../helpers/browser.mjs";
import { piSession, say } from "../helpers/pi-session.mjs";
import { sessionHub } from "../helpers/session-hub.mjs";
import { flat } from "../helpers/session-read.mjs";
import { tempDir } from "../helpers/temp-dir.mjs";

initTheme("dark"); recordMessageBox(CustomMessageComponent);
const calls = [...JSON.parse(readFileSync(new URL("../fixtures/tool-parity/calls.json", import.meta.url), "utf8")),
	{ name: "tide_chart", args: { port: "Brest", day: "today" }, result: { text: "high 12:04" } }];
const tide = { renderCall: (a, theme) => new Text(`${theme.bold("tide_chart")} ${a.port ?? "..."} for ${a.day ?? "..."}`, 0, 0) };
const own = new Map([["tide_chart", tide], ...[createBashToolDefinition, createReadToolDefinition, createEditToolDefinition, createWriteToolDefinition].map(f => f("/tmp")).map(d => [d.name, d])]);
// As in a session: phi's summary renderer wraps the tool's own, and the remote plugin records what the Mac draws.
const renderer = name => toolSummaryRenderer(name, () => own.get(name));
for (const { name } of calls) recordToolRenderers(name, () => renderer(name));

const plain = s => s.replace(/\x1b\]8;;[^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;]*m/g, ""), norm = s => plain(s).replace(/\s+/g, " ").trim();
const theme = { fg: (_c, s) => s, bg: (_c, s) => s, bold: s => s };
const ctx = (args, more = {}) => ({ args, state: {}, lastComponent: undefined, invalidate() {}, toolCallId: "x", cwd: "/tmp", executionStarted: true, argsComplete: true, isPartial: false, expanded: false, showImages: false, isError: false, ...more });
/** Outside a terminal Pi has no key names, so its "ctrl+o to expand" has lost the key. */
const keyed = s => s.replace(/, to expand\)$/, ", ctrl+o to expand)");
/** The Mac's call line. A tool without one of its own is Pi's raw JSON there; its page head is the name and phi's summary. */
const macLine = (name, args) => { const r = renderer(name); return keyed(norm(r?.renderCall ? r.renderCall(args, theme, ctx(args)).render(400).join("\n") : `${name} ${toolSummary(name, args).detail}`)); };

test("the one-line summary of a call, in exact words; the Mac draws it for subagent, loops, codemode and MCP calls, never raw JSON", () => {
	for (const [name, args, line] of [
		["subagent", { action: "start", tasks: [{ agent: "worker", task: "fix the footer" }] }, "start worker fix the footer"],
		["subagent", { action: "start", tasks: [{ agent: "worker", task: "a" }, { agent: "scout", task: "b" }] }, "start worker scout"],
		["web_search", { queries: ["pi tui"] }, "pi tui"], ["fetch_content", { url: "https://x.dev" }, "https://x.dev"],
		["codemode", { code: "// why\nreturn 1" }, "return 1"], ["computer", { script: "const s = await cua.look({}); await s.act([])" }, "look → act"],
	]) assert.equal(toolSummary(name, args).detail, line, name);
	for (const name of ["subagent", "loops", "codemode", "mcp__gmail__search_emails"]) {
		const { args } = calls.find(c => c.name === name), line = norm(renderer(name).renderCall(args, theme, ctx(args)).render(400).join("\n"));
		assert.equal(line, `${name} ${toolSummary(name, args).detail}`); assert.doesNotMatch(line, /"\w+":/, name);
	}
});

test("an aborted result is a muted 'aborted' on the Mac, not an error", () => {
	const colours = [], seen = { ...theme, fg: (c, s) => (colours.push(c), s) };
	const line = norm(renderer("tide_chart").renderResult({ content: [{ type: "text", text: "Operation aborted" }] }, { expanded: false, isPartial: false }, seen, ctx({}, { isError: true })).render(80).join("\n"));
	assert.equal(line, "aborted"); assert.deepEqual(colours, ["muted"]);
});

test("a call the model is still writing reaches the page with the words it has so far (real Pi session)", async t => {
	const home = tempDir("phi-parity-"), tokenPath = join(home, "token"), { port } = await sessionHub(t, tokenPath, { transports: [], phiHome: home });
	const h = await piSession(t, () => say("ok"), { extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [], home })] });
	await h.session.prompt("/rc");
	const partial = { role: "assistant", timestamp: Date.now(), content: [{ type: "toolCall", id: "half", name: "web_search", arguments: { queries: ["tide tab"] } }] };
	await h.session.extensionRunner.emit({ type: "message_update", message: partial, assistantMessageEvent: { type: "toolcall_delta", contentIndex: 0, delta: "", partial } });
	const headers = { authorization: `Bearer ${readFileSync(tokenPath, "utf8").trim()}` }, url = `http://127.0.0.1:${port}/api/sessions/${h.session.sessionManager.getSessionId()}?after=0&all=1`;
	const half = async () => flat(await (await fetch(url, { headers })).json()).messages?.flatMap(m => m.tools ?? []).find(x => x.id === "half");
	await t.waitFor(async () => assert.ok(await half()), { timeout: 6000, interval: 30 });
	const tool = await half(); assert.equal(tool.label, "tide tab"); assert.equal(tool.output, undefined);
});

const STATES = { write: "run", run: "run", done: "ok", error: "err", aborted: "aborted" };
const RESULT = { done: c => ({ text: c.result.text }), error: () => ({ text: "error: boom", isError: true }), aborted: () => ({ text: "Operation aborted", isError: true }) };
/** Half-written: the model has sent only the first argument so far. */
const argsIn = (state, args) => state === "write" ? Object.fromEntries(Object.entries(args).slice(0, 1)) : args;
const messages = remoteMessages(calls.flatMap((c, i) => Object.keys(STATES).flatMap(state => {
	const id = `${state}${i}`, r = RESULT[state]?.(c);
	return [{ role: "assistant", timestamp: i, content: [{ type: "toolCall", id, name: c.name, arguments: argsIn(state, c.args) }] }, ...r ? [{ role: "toolResult", toolCallId: id, timestamp: i, isError: !!r.isError, content: [{ type: "text", text: r.text }] }] : []];
})));

useBrowser();
for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) for (const expanded of [false, true]) test(`page on ${layout}, ${expanded ? "expanded" : "collapsed"}: each call's head is the Mac's line in every state`, async t => {
	const token = "p".repeat(32), hub = await startRemoteHub({ token, port: 0 }); t.after(() => hub.close());
	const base = `http://127.0.0.1:${hub.port}`;
	await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "parity", named: true, cwd: "/tmp", busy: true, messages }) });
	const page = await newPage(t, { viewport, hasTouch: layout !== "monitor" });
	await page.addInitScript(e => { localStorage.phiRemoteSession = "s1"; localStorage.phiExpandAll = e ? "1" : "0"; }, expanded);
	await page.goto(`${base}/#token=${token}`); await page.locator(`details.tool[data-tool="aborted${calls.length - 1}"]`).waitFor();
	const cards = Object.fromEntries(await page.locator("details.tool").evaluateAll(l => l.map(e => [e.dataset.tool, { head: e.querySelector(".label").innerText, summary: e.querySelector("summary").innerText, text: e.innerText, classes: [...e.classList] }])));
	for (const [i, c] of calls.entries()) for (const [state, tint] of Object.entries(STATES)) {
		const card = cards[`${state}${i}`], what = `${c.name} ${state}`;
		assert.ok(card, what); assert.equal(norm(card.head), macLine(c.name, argsIn(state, c.args)), what);
		assert.deepEqual(card.classes.filter(x => Object.values(STATES).includes(x)), [tint], what);
		if (state === "error") assert.match(card.text, /boom/, `${what}: the error shows`);
		if (state === "aborted") assert.doesNotMatch(card.summary, /✗/, what);
	}
});
