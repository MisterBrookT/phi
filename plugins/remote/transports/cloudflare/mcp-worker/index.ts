// brook 12-15 (phi-mcp): the public edge of the read-only MCP server (plugins/remote/hub/mcp.ts). The phone relay cannot
// carry it: its frames are end-to-end sealed with a key only the phone holds, and ChatGPT's cloud speaks plain HTTPS.
// So this separate Worker checks the MCP token at the edge and forwards only POST /mcp, through a Workers VPC binding
// (HUB) whose service targets exactly 127.0.0.1:8790 on the Mac (the MCP-only listener) over a cloudflared tunnel. The
// hub's own port (8787) is not reachable this way. Deployed by `node scripts/mcp.mjs deploy`; the domain and VPC service id
// come from ~/.phi/config.json `remote.mcp`.
interface Env { HUB: { fetch: (r: Request) => Promise<Response> }; TOKEN_SHA256: string }

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, message: string, extra: Record<string, string> = {}) => new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: status === 401 ? -32001 : -32000, message }, id: null }),
  { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS, ...extra } });

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
/** Same-length hex compare that does not stop at the first difference. */
function same(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const tokenOf = (req: Request, url: URL) => /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1]?.trim() || url.searchParams.get("token") || "";
/** Only these headers go to the Mac; the token travels as a Bearer header (never in the forwarded URL). */
function forwardHeaders(req: Request, token: string): Headers {
  const h = new Headers({ authorization: `Bearer ${token}`, "content-type": req.headers.get("content-type") ?? "application/json", accept: req.headers.get("accept") ?? "application/json, text/event-stream" });
  const v = req.headers.get("mcp-protocol-version"); if (v) h.set("mcp-protocol-version", v);
  return h;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    if (url.pathname !== "/mcp") return json(404, "not found: the MCP endpoint is /mcp");
    const token = tokenOf(req, url);
    if (!token || !same(await sha256(token), String(env.TOKEN_SHA256 ?? ""))) return json(401, "unauthorized: missing or bad token", { "www-authenticate": 'Bearer realm="phi-mcp"' });
    if (req.method !== "POST") return json(405, "method not allowed: stateless server, POST only");
    try {
      const r = await env.HUB.fetch(new Request("http://127.0.0.1:8790/mcp", { method: "POST", headers: forwardHeaders(req, token), body: await req.arrayBuffer() }));
      const out = new Response(r.body, r);
      for (const [k, val] of Object.entries(CORS)) out.headers.set(k, val);
      return out;
    } catch {
      return json(502, "the Mac is not reachable right now (asleep, offline, or the tunnel is down)");
    }
  },
};
