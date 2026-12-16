#!/usr/bin/env node
// The Mac side of the read-only MCP server (docs/mcp.md): its token and a local check. The token lives in
// ~/.pi/agent/phi-remote/mcp-token (0600); the public edge (a private Worker, outside this repo) holds its own copy.
//   node scripts/mcp.mjs token     new token (rotates: the old one stops working on the Mac at once; update the edge's copy)
//   node scripts/mcp.mjs revoke    no token: the hub's MCP listener refuses every request, and stops at its next start
//   node scripts/mcp.mjs check     initialize + tools/call list_sessions on 127.0.0.1:8790 with the token, and 401 without it
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const tokenPath = join(homedir(), ".pi/agent/phi-remote/mcp-token");
const port = Number(process.env.PHI_MCP_PORT) || 8790;

function writeToken() {
	const t = `pm_${randomBytes(24).toString("base64url")}`;
	mkdirSync(dirname(tokenPath), { recursive: true, mode: 0o700 });
	writeFileSync(tokenPath, `${t}\n`, { mode: 0o600 }); chmodSync(tokenPath, 0o600);
	return t;
}
const readToken = () => readFileSync(tokenPath, "utf8").trim();

async function check() {
	const url = `http://127.0.0.1:${port}/mcp`, token = readToken();
	const call = (body, auth = true) => fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(auth ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
	const init = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } } });
	console.log(`initialize: ${init.status} ${(await init.json())?.result?.serverInfo?.name ?? "?"}`);
	const list = await call({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_sessions", arguments: {} } });
	const text = (await list.json())?.result?.content?.[0]?.text ?? "";
	console.log(`list_sessions: ${list.status} ${text.split("\n")[0]}`);
	const no = await call({ jsonrpc: "2.0", id: 3, method: "tools/list" }, false);
	console.log(`without token: ${no.status}`);
	return init.ok && list.ok && no.status === 401;
}

const cmd = process.argv[2];
if (import.meta.url === `file://${process.argv[1]}`) {
	if (cmd === "token") { writeToken(); console.log(`new token in ${tokenPath} (0600); give the public edge its new copy`); }
	else if (cmd === "revoke") { rmSync(tokenPath, { force: true }); console.log("revoked: token file removed, the Mac refuses every token"); }
	else if (cmd === "check") process.exit((await check()) ? 0 : 1);
	else { console.error("usage: node scripts/mcp.mjs token|revoke|check"); process.exit(2); }
}
