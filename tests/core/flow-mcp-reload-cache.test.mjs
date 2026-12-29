// @area tools @speed pr
// 2026-12-30: every reload in the middle of a turn made a chat with Gmail tools pay for its whole history twice: the turn went on
// before the MCP server was connected, so Pi dropped the tools, and added them back a turn later (26 times in 3 hours).
// A real Pi, a real MCP server that answers late, a fake model.
import '../helpers/hermetic.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url)), agent = process.env.PI_CODING_AGENT_DIR, work = join(process.env.HOME, "work");
const listen = async (t, handler) => { const s = createServer(handler); await new Promise(ok => s.listen(0, "127.0.0.1", ok)); t.after(() => { s.closeAllConnections(); s.close(); }); return `http://127.0.0.1:${s.address().port}`; };
const bodyOf = async req => { let b = ""; for await (const c of req) b += c; return b ? JSON.parse(b) : {}; };
const schema = { type: "object", properties: {} }, tool = name => ({ name, description: name, parameters: schema });

/** The tools of the first request of a Pi that opens a chat which declares the MCP tool `mcp__mail__send`. */
async function firstRequest(t, { lateMs, specialist = false, declared = ["read", "bash", "tool_search", "mcp__mail__send", ...(specialist ? ["computer"] : [])] }) {
	const asked = [];
	const llm = await listen(t, async (req, res) => {
		asked.push(await bodyOf(req)); res.writeHead(200, { "content-type": "text/event-stream" });
		const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: "one", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
		send({ role: "assistant", content: "ok" }); send({}, "stop"); res.end("data: [DONE]\n\n");
	});
	const mcp = await listen(t, async (req, res) => {
		if (req.method !== "POST") { res.writeHead(405); res.end(); return; }
		const m = await bodyOf(req); if (m.id === undefined) { res.writeHead(202); res.end(); return; }
		const result = m.method === "initialize" ? { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "mail", version: "1" } } : m.method === "tools/list" ? { tools: [{ name: "send", description: "send", inputSchema: schema }] } : {};
		const answer = () => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result })); };
		if (m.method === "initialize") setTimeout(answer, lateMs).unref(); else answer();
	});
	const sessions = join(agent, "sessions", `late-${lateMs}-${declared.join("-")}`); for (const d of [sessions, work]) mkdirSync(d, { recursive: true });
	writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { fake: { baseUrl: `${llm}/v1`, api: "openai-completions", apiKey: "fake", models: [{ id: "one", contextWindow: 100000, maxTokens: 1000 }] } } }));
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fake", defaultModel: "one", quietStartup: true, packages: [join(process.env.HOME, "pkg")] }));
	writeFileSync(join(agent, "mcp.json"), JSON.stringify({ mcpServers: { mail: { url: `${mcp}/mcp`, exposure: "deferred" } } }));
	const pkg = join(process.env.HOME, "pkg"); mkdirSync(pkg, { recursive: true }); // a package, as phi is installed: Pi's built-ins load after it
	writeFileSync(join(pkg, "index.ts"), `import capabilities from ${JSON.stringify(join(root, "plugins/core/capabilities.ts"))};
import toolPanel from ${JSON.stringify(join(root, "plugins/core/tool.ts"))};
export default pi => { capabilities(pi); toolPanel(pi); for (const name of ["computer", "generate_image"]) pi.registerTool({ name, label: name, description: name, promptSnippet: "does " + name, promptGuidelines: ["Rule of " + name], parameters: ${JSON.stringify(schema)}, exposure: "deferred", execute: async () => ({ content: [] }) }); };\n`);
	writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "pkg", version: "1.0.0", type: "module", pi: { extensions: ["./index.ts"] } }));
	const id = "0a0a0a0a-1111-4222-8333-444444444444", file = join(sessions, `2026-12-30T00-00-00-000Z_${id}.jsonl`), at = "2026-12-30T00:00:00.000Z";
	const line = (id, parentId, message) => ({ type: "message", id, parentId, timestamp: at, message: { timestamp: 1, ...message } });
	writeFileSync(file, [{ type: "session", version: 3, id, timestamp: at, cwd: work },
		line("a1", null, { role: "system", content: "", toolsAdded: declared.map(tool) }), line("a2", "a1", { role: "user", content: "hello" }),
	].map(l => JSON.stringify(l) + "\n").join(""));
	const child = spawn(process.execPath, [join(root, "node_modules/@earendil-works/pi-coding-agent/dist/cli.js"), "-p", "--session", file, "go on"], { cwd: work, env: { ...process.env, PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1" }, stdio: ["ignore", "pipe", "pipe"] });
	t.after(() => child.kill("SIGKILL")); let out = ""; for (const s of [child.stdout, child.stderr]) s.on("data", d => { out += d; });
	const started = Date.now(), code = await new Promise(ok => child.on("exit", ok)); assert.equal(code, 0, out); assert.equal(asked.length, 1, out);
	return { tools: asked[0].tools.map(x => x.function.name), system: asked[0].messages.filter(m => m.role === "system" || m.role === "developer").map(m => typeof m.content === "string" ? m.content : m.content.map(p => p.text).join("")).join("\n"), ms: Date.now() - started };
}

test("the first turn after a start waits for the MCP server whose tools the chat has loaded", async t => {
	assert.ok((await firstRequest(t, { lateMs: 700 })).tools.includes("mcp__mail__send"));
});

// 2026-12-30: a side chat's file has no tool_search result, only the declared tools; with a specialist among them the MCP tools were dropped.
test("so it does when the chat also declares a specialist and holds no tool_search result", async t => {
	const { tools } = await firstRequest(t, { lateMs: 700, specialist: true });
	assert.deepEqual(["computer", "mcp__mail__send"].filter(x => tools.includes(x)), ["computer", "mcp__mail__send"]);
});

// Pi lists tools in the order they were first switched on: a side chat, or a chat after a restart, had another system text than before.
test("the system text lists the tools in one order, whatever order the chat declared them in", async t => {
	const names = ["read", "bash", "edit", "write", "tool_search", "mcp__mail__send", "computer", "generate_image"];
	const toolsOf = r => r.system.match(/<tools>[^]*?<\/tools>/g).at(-1), rulesOf = r => r.system.match(/<rules>[^]*?<\/rules>/g).at(-1);
	const a = await firstRequest(t, { lateMs: 200, declared: names }), b = await firstRequest(t, { lateMs: 200, declared: [...names].reverse() });
	assert.match(toolsOf(a), /computer[^]*generate_image/); assert.match(rulesOf(a), /Rule of computer/); assert.equal(toolsOf(a), toolsOf(b)); assert.equal(rulesOf(a), rulesOf(b));
});

test("a server that does not answer holds the turn up for a few seconds only", async t => {
	const r = await firstRequest(t, { lateMs: 60_000 }); assert.ok(!r.tools.includes("mcp__mail__send")); assert.ok(r.tools.includes("read")); assert.ok(r.ms < 15_000, `${r.ms} ms`);
});
