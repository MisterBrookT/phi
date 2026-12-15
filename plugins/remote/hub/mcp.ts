// brook 12-15 (phi-mcp): a read-only MCP server, so ChatGPT/Claude (web, iPhone) can ask "what are my sessions doing".
// Layers: MCP protocol + auth (this listener) -> logic (the three tools below) -> data (the hub's own API on loopback).
// It listens on its own loopback port (default 8790) and answers only /mcp: the Cloudflare Worker (transports/cloudflare/mcp/)
// reaches exactly this host:port through a Workers VPC tunnel, so nothing else of the hub is reachable from outside.
// Its token is its own (~/.pi/agent/phi-remote/mcp-token, 0600), read on every request, so rotating it needs no restart.
import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join, dirname } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { remoteHost, remoteTokenPath } from "../../core/hub-paths.ts";
import { quietly, quietlyVoid } from "../../core/stale.ts";

export const mcpDefaultPort = 8790;
const mcpTokenPath = join(dirname(remoteTokenPath), "mcp-token");
/** Longest message text in a tail, and longest tool output / block (brook: "no tool outputs over ~500 chars"). */
const TEXT_MAX = 1500, TOOL_MAX = 500, TAIL_MAX = 50;

/** The data layer: GET a hub API path on loopback with the hub token. */
export type HubGet = (path: string) => Promise<unknown>;
export const hubGetter = (base: string, token: string): HubGet => async path => {
	const r = await fetch(base + path, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
	if (!r.ok) throw new Error(`hub ${path}: ${r.status}`);
	return r.json();
};

const cut = (s: unknown, n: number) => { const t = String(s ?? "").trim(); return t.length > n ? `${t.slice(0, n)}… [cut, ${t.length} chars]` : t; };
const one = (s: unknown, n: number) => cut(String(s ?? "").replace(/\s+/g, " "), n);

interface Tool { call?: string; name?: string; label?: string; preview?: string; output?: string; isError?: boolean }
interface Msg { role?: string; text?: string; timestamp?: number; onlyYou?: boolean; tools?: Tool[]; block?: { preview?: string }; background?: { id?: string; state?: string; command?: string; output?: string } }
interface Read { meta?: { todos?: { status?: string }[] }; changed?: [number, Msg][] }
interface Row { id: string; name: string; busy: boolean; waiting?: number; live?: string; todo?: string; asks?: string; preview?: string; unregistered?: boolean; updatedAt?: number }
interface Board { sessions: { id: string; name: string; parent?: string; role?: string; kind?: string; run?: string }[]; needs: { session?: string; run?: string; text: string }[]; runs?: { id: string; label: string }[] }

/** list_sessions: one block per live session. */
async function listSessions(get: HubGet): Promise<string> {
	const [rows, board] = await Promise.all([get("/api/sessions") as Promise<Row[]>, get("/api/groups") as Promise<Board>]);
	const live = rows.filter(r => !r.unregistered);
	const byId = new Map(board.sessions.map(s => [s.id, s])), nameOf = (id?: string) => id ? live.find(r => r.id === id)?.name ?? byId.get(id)?.name ?? id.slice(0, 8) : undefined;
	const todos = await Promise.all(live.map(r => todoCount(get, r.id)));
	const out = live.map((r, i) => {
		const b = byId.get(r.id), parent = nameOf(b?.parent), t = todos[i];
		return [
			`## ${r.name}${b?.role ? ` (${b.role})` : ""}${b?.kind === "subagent" ? " (subagent)" : ""}`,
			`- state: ${r.busy ? "working" : "idle"}${r.live ? `: ${one(r.live, 160)}` : ""}`,
			parent ? `- group: under ${parent}` : "",
			t ? `- todo: ${t.done}/${t.total} done${r.todo ? `, now: ${one(r.todo, 160)}` : ""}` : r.todo ? `- todo now: ${one(r.todo, 160)}` : "",
			r.asks ? `- asks brook: ${one(r.asks, 300)}` : "",
			r.preview ? `- last message: ${one(r.preview, 200)}` : "",
		].filter(Boolean).join("\n");
	});
	return out.length ? `${out.length} live sessions\n\n${out.join("\n\n")}` : "No live sessions.";
}

async function todoCount(get: HubGet, id: string): Promise<{ done: number; total: number } | undefined> {
	try {
		const todos = (await get(`/api/sessions/${encodeURIComponent(id)}?after=0`) as Read)?.meta?.todos;
		if (!Array.isArray(todos) || !todos.length) return undefined;
		return { done: todos.filter(t => t?.status === "done").length, total: todos.length };
	} catch { return undefined; }
}

const stamp = (m: Msg) => typeof m?.timestamp === "number" && Number.isFinite(m.timestamp) ? new Date(m.timestamp).toISOString().slice(0, 16).replace("T", " ") : "";
const toolText = (t: Tool) => {
	const call = one(t?.call ?? `${t?.name ?? "tool"} ${t?.label ?? ""}`, 200), res = String(t?.preview ?? t?.output ?? "");
	return `  tool ${call}${t?.isError ? " (error)" : ""}${res ? `\n    ${cut(res, TOOL_MAX).replace(/\n/g, "\n    ")}` : ""}`;
};
/** One message as plain text; tool output and blocks cut to TOOL_MAX, text to TEXT_MAX. */
export function messageText(m: Msg): string {
	const head = `[${stamp(m)}] ${m?.role ?? "?"}`, bg = m?.background;
	if (bg) return `${head}: job ${bg.id} ${bg.state}: ${one(bg.command, 200)}\n${cut(bg.output, TOOL_MAX)}`;
	if (m?.block) return `${head}: ${cut(m.block.preview, TOOL_MAX)}`;
	const tools = Array.isArray(m?.tools) ? m.tools : [];
	return `${head}: ${[m?.text ? cut(m.text, TEXT_MAX) : "", ...tools.map(toolText)].filter(Boolean).join("\n")}`;
}

/** session_tail: the last n messages of the session named `name` (or with that id). */
async function sessionTail(get: HubGet, name: string, n: number): Promise<string> {
	const rows = (await get("/api/sessions") as Row[]).filter(r => !r.unregistered);
	const want = name.trim().toLowerCase();
	const hits = rows.filter(r => r.id === name.trim() || r.name.toLowerCase() === want);
	const found = hits.length ? hits : rows.filter(r => r.name.toLowerCase().includes(want));
	if (!found.length) return `No live session named "${name}". Live: ${rows.map(r => r.name).join(", ") || "none"}.`;
	if (found.length > 1) return `"${name}" matches ${found.length} sessions: ${found.map(r => `${r.name} (${r.id.slice(0, 8)})`).join(", ")}. Ask again with one name or id.`;
	const s = found[0], read = await get(`/api/sessions/${encodeURIComponent(s.id)}?all=1`) as Read;
	const msgs = (Array.isArray(read?.changed) ? read.changed : []).map(x => x?.[1]).filter(m => m && !m.onlyYou);
	const k = Math.max(1, Math.min(TAIL_MAX, Math.floor(n) || 10)), tail = msgs.slice(-k);
	return `${s.name}: ${s.busy ? "working" : "idle"}${s.live ? ` (${one(s.live, 160)})` : ""}; last ${tail.length} of ${msgs.length} messages\n\n${tail.map(messageText).join("\n\n")}`;
}

/** needs: what waits on brook (session questions, runs that ask or failed). */
async function needs(get: HubGet): Promise<string> {
	const [rows, board] = await Promise.all([get("/api/sessions") as Promise<Row[]>, get("/api/groups") as Promise<Board>]);
	const nameOf = (id?: string) => id ? rows.find(r => r.id === id)?.name ?? board.sessions.find(s => s.id === id)?.name ?? id.slice(0, 8) : undefined;
	const lines = board.needs.map(n => `- ${[nameOf(n.session), n.run ? `run ${n.run.slice(0, 8)}` : ""].filter(Boolean).join(", ") || "?"}: ${one(n.text, 400)}`);
	return lines.length ? `${lines.length} open:\n${lines.join("\n")}` : "Nothing is waiting on brook.";
}

const DESCRIBE = "phi runs several Pi coding-agent sessions on brook's Mac. These tools only read; nothing here can send to, start, stop or steer a session or open a file.";
function buildMcp(get: HubGet): McpServer {
	const server = new McpServer({ name: "phi", version: "1.0.0" }, { instructions: DESCRIBE });
	const ro = { readOnlyHint: true, openWorldHint: false };
	const text = (f: () => Promise<string>) => async () => {
		try { return { content: [{ type: "text" as const, text: await f() }] }; }
		catch (e) { return { isError: true, content: [{ type: "text" as const, text: `error: ${(e as Error).message}` }] }; }
	};
	server.registerTool("list_sessions", { description: `${DESCRIBE}\nEvery live session: name, role, group (the session it works under), working or idle and what it is doing now, todo done/total and the current step, a question it asks brook, its last message.`, annotations: ro },
		text(() => listSessions(get)));
	server.registerTool("session_tail", { description: "The last n messages (n <= 50) of one session as plain text: user, assistant and system lines with time; tool calls with their output cut to ~500 chars; long text cut.",
		inputSchema: { name: z.string().min(1).max(100).describe("The session name from list_sessions (or its id)"), n: z.number().int().min(1).max(TAIL_MAX).default(10).describe("How many messages, 1-50") }, annotations: ro },
		async ({ name, n }) => text(() => sessionTail(get, name, n))());
	server.registerTool("needs", { description: "What waits on brook now: questions sessions asked him, workflow runs that ask or failed.", annotations: ro },
		text(() => needs(get)));
	return server;
}

/** The token from its file, read on every request (rotation needs no restart); "" when missing or short. */
function readMcpToken(path = mcpTokenPath): string {
	try { const t = readFileSync(path, "utf8").trim(); return t.length >= 32 ? t : ""; } catch { return ""; }
}
function sameMcpToken(given: string | undefined, token: string): boolean {
	if (!given || !token) return false;
	const a = createHash("sha256").update(given).digest(), b = createHash("sha256").update(token).digest();
	return timingSafeEqual(a, b);
}

const reply = (res: ServerResponse, status: number, message: string) => {
	res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...(status === 401 ? { "www-authenticate": 'Bearer realm="phi-mcp"' } : {}) });
	res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: status === 401 ? -32001 : -32000, message }, id: null }));
};

/** The /mcp-only listener. Every request: token check, then a fresh stateless server + transport (no sessions kept). */
export async function startMcpServer(o: { get: HubGet; port?: number; host?: string; tokenPath?: string; log?: (l: string) => void }): Promise<{ server: Server; port: number; close: () => Promise<void> }> {
	const server = createServer(quietlyVoid(async (req: IncomingMessage, res: ServerResponse) => {
		const url = new URL(req.url ?? "/", "http://localhost");
		if (url.pathname !== "/mcp") return reply(res, 404, "not found: the MCP endpoint is /mcp");
		const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "")?.[1]?.trim();
		if (!sameMcpToken(bearer ?? url.searchParams.get("token") ?? undefined, readMcpToken(o.tokenPath))) return reply(res, 401, "unauthorized: missing or bad token");
		if (req.method !== "POST") return reply(res, 405, "method not allowed: stateless server, POST only");
		const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
		const mcp = buildMcp(o.get);
		res.on("close", quietly(() => { transport.close().catch(() => {}); mcp.close().catch(() => {}); }));
		try { await mcp.connect(transport); await transport.handleRequest(req, res); }
		catch (e) { o.log?.(`mcp: ${(e as Error)?.message ?? e}`); if (!res.headersSent) reply(res, 500, "internal error"); }
	}));
	for (let i = 0; ; i++) {
		try { await new Promise<void>((ok, reject) => { server.once("error", reject); server.listen(o.port ?? mcpDefaultPort, o.host ?? remoteHost, quietly(() => { server.off("error", reject); ok(); })); }); break; }
		catch (e) { if ((e as NodeJS.ErrnoException)?.code !== "EADDRINUSE" || i >= 60) throw e; await new Promise(r => setTimeout(r, 50)); }
	}
	const a = server.address(), port = typeof a === "object" && a ? a.port : o.port ?? mcpDefaultPort;
	return { server, port, close: () => new Promise<void>(ok => { server.close(quietly(() => ok())); server.closeAllConnections?.(); }) };
}
