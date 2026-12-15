#!/usr/bin/env node
// The read-only MCP server's operator commands (docs/mcp.md). The token lives in ~/.pi/agent/phi-remote/mcp-token (0600);
// the Worker only holds its sha256 (secret TOKEN_SHA256). The domain and VPC service id come from config `remote.mcp`.
//   node scripts/mcp.mjs token     new token (rotates: the old one stops working at once, on the Mac and at the edge)
//   node scripts/mcp.mjs revoke    no token: the hub's MCP listener stops at its next start, the edge refuses everyone now
//   node scripts/mcp.mjs deploy    deploy the edge Worker (plugins/remote/transports/cloudflare/mcp-worker/) and its secret
//   node scripts/mcp.mjs check     initialize + tools/call list_sessions at the public URL with the token, and 401 without it
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readConfig } from "../plugins/core/config.ts";

const tokenPath = join(homedir(), ".pi/agent/phi-remote/mcp-token");
const worker = new URL("../plugins/remote/transports/cloudflare/mcp-worker/index.ts", import.meta.url).pathname;
const NAME = "phi-mcp";

/** config `remote.mcp`: { domain, vpcService }, both needed to deploy. */
export const mcpConfig = (c = readConfig()) => c.remote.mcp ?? {};
/** The wrangler config for the edge Worker: custom domain, the one VPC binding, no workers.dev URL. */
export const wranglerConfig = ({ domain, vpcService }, main = worker) => ({
	name: NAME, main, compatibility_date: "2025-12-01", workers_dev: false,
	routes: [{ pattern: domain, custom_domain: true }],
	vpc_services: [{ binding: "HUB", service_id: vpcService }],
	observability: { enabled: true },
});
const sha = t => createHash("sha256").update(t).digest("hex");

function wrangler(args, input) {
	const r = spawnSync("npx", ["--yes", "wrangler@4", ...args], { input, encoding: "utf8", stdio: [input === undefined ? "inherit" : "pipe", "inherit", "inherit"] });
	if (r.status !== 0) throw new Error(`wrangler ${args[0]} failed`);
}
const putSecret = hash => wrangler(["secret", "put", "TOKEN_SHA256", "--name", NAME], hash);

function writeToken() {
	const t = `pm_${randomBytes(24).toString("base64url")}`;
	mkdirSync(dirname(tokenPath), { recursive: true, mode: 0o700 });
	writeFileSync(tokenPath, `${t}\n`, { mode: 0o600 }); chmodSync(tokenPath, 0o600);
	return t;
}
const readToken = () => readFileSync(tokenPath, "utf8").trim();

async function check() {
	const { domain } = mcpConfig(), url = `https://${domain}/mcp`, token = readToken();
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
	if (cmd === "token") {
		const t = writeToken(); console.log(`new token in ${tokenPath} (0600)`);
		try { putSecret(sha(t)); console.log("the edge has its hash"); } catch { console.log("the Worker is not deployed yet: run `node scripts/mcp.mjs deploy`"); }
	}
	else if (cmd === "revoke") { rmSync(tokenPath, { force: true }); putSecret(sha(randomBytes(32).toString("hex"))); console.log("revoked: token file removed, the edge refuses every token"); }
	else if (cmd === "deploy") {
		const c = mcpConfig();
		if (!c.domain || !c.vpcService) { console.error("set remote.mcp.domain and remote.mcp.vpcService in ~/.phi/config.json (docs/mcp.md)"); process.exit(1); }
		const dir = mkdtempSync(join(tmpdir(), "phi-mcp-")), cfg = join(dir, "wrangler.json");
		writeFileSync(cfg, JSON.stringify(wranglerConfig(c), null, 2));
		try { wrangler(["deploy", "-c", cfg]); } finally { rmSync(dir, { recursive: true, force: true }); }
		putSecret(sha(readToken()));
	}
	else if (cmd === "check") process.exit((await check()) ? 0 : 1);
	else { console.error("usage: node scripts/mcp.mjs token|revoke|deploy|check"); process.exit(2); }
}
