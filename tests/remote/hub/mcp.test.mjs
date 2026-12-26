// @area relay/pins @speed pr
// @passes-on-base the Otty sync is gone (2026-12-26): only its off switch left this test
// brook 12-15 (phi-mcp): a read-only MCP server so ChatGPT/Claude can ask "what are my sessions doing". Rules:
// - three tools only (list_sessions, session_tail, needs), all read-only; nothing can send, steer, start, stop or open files.
// - its own token (file, 0600), Bearer or ?token=; without it 401; rotating = a new file, picked up on the next request.
// - its own loopback port answering only /mcp, so the edge tunnel to it reaches nothing else of the hub.
// - tails: last n <= 50 messages, tool output cut to ~500 chars.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startHubService } from "../../../plugins/remote/hub/hub-service.ts";
import { messageText } from "../../../plugins/remote/hub/mcp.ts";

const hubToken = "h".repeat(40), mcpToken = "pm_" + "m".repeat(40);
const quiet = { transports: [], reopen: false, cover: false, watchCode: false, jobs: false, eventCap: false };
const big = "x".repeat(5000);

async function hub(t) {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "phi-mcp-")));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	await writeFile(join(dir, "token"), hubToken);
	await writeFile(join(dir, "mcp-token"), mcpToken, { mode: 0o600 });
	const { groupsHub } = await import("../../../plugins/remote/hub/groups.ts");
	const svc = await startHubService({ ...quiet, port: 0, mcpPort: 0, tokenPath: join(dir, "token"), plugins: [{ name: "groups", load: async () => ({ hub: groupsHub({ runsDir: join(dir, "runs"), phiHome: dir, tickMs: 60_000 }) }) }] });
	t.after(() => svc.close());
	const put = (id, body) => fetch(`http://127.0.0.1:${svc.port}/agent/${id}`, { method: "PUT", headers: { authorization: `Bearer ${hubToken}` }, body: JSON.stringify(body) });
	const msgs = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? "assistant" : "user", text: `message ${i}`, timestamp: 1797300000000 + i }));
	msgs.push({ id: "t", role: "assistant", text: "ran it", timestamp: 1797300001000, tools: [{ id: "x", name: "bash", call: "bash ls", output: big }] });
	const r1 = await put("k1", { name: "kairos", cwd: "/w/kairos", busy: true, messages: msgs, todos: [{ id: "1", text: "a", status: "done" }, { id: "2", text: "b", status: "active" }],
		question: { id: "q1", question: "Deploy now?", options: [{ label: "yes" }, { label: "no" }] } });
	assert.equal(r1.status, 200, await r1.text());
	assert.equal((await put("p1", { name: "phi", cwd: "/w/phi", busy: false, messages: [{ id: "a", role: "assistant", text: "done", timestamp: 1 }] })).status, 200);
	return { svc, url: `http://127.0.0.1:${svc.mcpPort}/mcp`, dir };
}
async function client(t, url, headers = { authorization: `Bearer ${mcpToken}` }) {
	const c = new Client({ name: "test", version: "1" });
	await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }));
	t.after(() => c.close());
	return c;
}
const text = r => r.content.map(c => c.text).join("\n");

test("an MCP client lists exactly the three read-only tools and reads sessions, a tail and the needs", async t => {
	const { url } = await hub(t);
	const c = await client(t, url);
	const tools = (await c.listTools()).tools;
	assert.deepEqual(tools.map(x => x.name).sort(), ["list_sessions", "needs", "session_tail"]);
	assert.ok(tools.every(x => x.annotations?.readOnlyHint === true));

	const list = text(await c.callTool({ name: "list_sessions", arguments: {} }));
	assert.match(list, /## kairos/); assert.match(list, /## phi/);
	assert.match(list, /state: working/); assert.match(list, /todo: 1\/2 done, now: b/); assert.match(list, /asks brook: Deploy now\?/);

	const tail = text(await c.callTool({ name: "session_tail", arguments: { name: "kairos", n: 3 } }));
	assert.match(tail, /last 3 of 61 messages/);
	assert.match(tail, /message 59/); assert.doesNotMatch(tail, /message 57\b/);
	assert.ok(!tail.includes("x".repeat(600)), "tool output is cut to ~500 chars");
	assert.match(tail, /cut, 5000 chars/);

	assert.match(text(await c.callTool({ name: "session_tail", arguments: { name: "nope" } })), /No live session named "nope"/);
	await assert.rejects(c.callTool({ name: "session_tail", arguments: { name: "kairos", n: 51 } }).then(r => { if (r.isError) throw new Error(text(r)); }), /50|too_big|less than/i);
	assert.match(text(await c.callTool({ name: "needs", arguments: {} })), /kairos: Deploy now\?/);
	const r = await c.callTool({ name: "send_prompt", arguments: { name: "kairos", text: "hi" } }).catch(e => ({ isError: true, content: [{ text: e.message }] }));
	assert.equal(r.isError, true, "an unknown tool is refused");
});

test("no token, a wrong token or the hub's token is 401; ?token= works; a new token file is picked up at once", async t => {
	const { url, dir } = await hub(t);
	const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "c", version: "1" } } };
	const post = (u, auth) => fetch(u, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify(init) });
	assert.equal((await post(url)).status, 401);
	assert.equal((await post(url, "pm_wrong")).status, 401);
	assert.equal((await post(url, hubToken)).status, 401, "the hub token is not the MCP token");
	assert.equal((await post(url, mcpToken)).status, 200);
	assert.equal((await post(`${url}?token=${mcpToken}`)).status, 200);
	await writeFile(join(dir, "mcp-token"), "pm_" + "n".repeat(40));
	assert.equal((await post(url, mcpToken)).status, 401, "rotated: the old token stops at once");
});

test("the MCP port answers only /mcp: the hub's API is not reachable through it, even with either token", async t => {
	const { svc } = await hub(t);
	for (const auth of [mcpToken, hubToken]) for (const p of ["/api/sessions", "/api/groups", "/agent/k1", "/", "/mcp/../api/sessions"]) {
		const r = await fetch(`http://127.0.0.1:${svc.mcpPort}${p}`, { headers: { authorization: `Bearer ${auth}` } });
		assert.ok(r.status === 404 || r.status === 401, `${p}: ${r.status}`);
	}
});

test("without a token file the MCP listener does not start", async t => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "phi-mcp-")));
	t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
	await writeFile(join(dir, "token"), hubToken);
	const svc = await startHubService({ ...quiet, port: 0, mcpPort: 0, tokenPath: join(dir, "token"), plugins: [] });
	t.after(() => svc.close());
	assert.equal(svc.mcpPort, undefined);
});

test("a message as text: blocks and background jobs cut like tools", () => {
	assert.ok(messageText({ role: "system", block: { preview: big, full: big }, timestamp: 0 }).length < 700);
	assert.ok(messageText({ role: "system", background: { id: "j", state: "completed", command: "x", output: big }, timestamp: 0 }).length < 900);
});
