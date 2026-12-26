# MCP: ask your sessions from ChatGPT or Claude

A read-only MCP server, so ChatGPT or Claude (web, iPhone) can answer "what is each session doing" or "what is kairos stuck on". This repo holds the Mac side: the hub's MCP listener on 127.0.0.1:8790 and the tunnel that reaches it. The public edge is a separate private Worker (`personal-msg`, outside this repo). It checks its own per-person tokens and forwards these tools to the Mac.

```mermaid
flowchart LR
  C[ChatGPT / Claude<br>cloud] -->|HTTPS /mcp<br>+ edge token| W[private edge Worker<br>personal-msg]
  W -->|VPC binding: only 127.0.0.1:8790<br>+ Mac MCP token| T[cloudflared tunnel<br>on the Mac]
  T --> M[MCP listener :8790<br>hub/mcp.ts, /mcp only]
  M -->|loopback, hub token| H[hub :8787<br>/api/sessions, /api/groups]
```

- **Mac endpoint:** `http://127.0.0.1:8790/mcp` (Streamable HTTP, stateless, POST only). It is reachable from outside only through the edge Worker's VPC binding.
- **Tools** (all read-only; nothing can send, steer, start, stop or open a file):
  - `list_sessions`: every live session: name, role, group (the session it works under), working or idle and what it is doing, todo done/total and the current step, a question it asks you, its last message.
  - `session_tail(name, n)`: the last n (at most 50) messages of one session as plain text. Tool output is cut to about 500 characters and long text to 1500.
  - `needs`: what waits on you: open questions, workflow runs that ask or failed.
- **Auth:** its own token, not the hub's: `~/.pi/agent/phi-remote/mcp-token` (0600), sent as `Authorization: Bearer <token>` or `?token=<token>` and compared in constant time. The edge Worker holds a copy and sends it on every forwarded call; callers of the edge use the edge's own tokens.

## Why this path

- **Not the phone relay.** Relay frames are end-to-end sealed with a key that only the Mac and paired phones hold, so the relay Worker never sees plaintext. A plain HTTPS caller like ChatGPT cannot speak that.
- **Not Tailscale Funnel.** Everything else public is on Cloudflare, so this stays one stack.
- **Workers VPC:** the edge Worker reaches the Mac over a VPC binding to a cloudflared tunnel. The tunnel has no public hostname and no `cloudflared tunnel route ip` routes. The VPC service targets exactly `127.0.0.1:8790`, the MCP-only listener, and nothing else. The hub's own port (8787) and its API cannot be reached this way: 8790 answers `/mcp` and 404s everything else (`tests/remote/hub/mcp.test.mjs`).

## Operate

| Job | Command |
|---|---|
| New or rotated token (the old one stops at once on the Mac) | `node scripts/mcp.mjs token`, then give the edge Worker its new copy |
| Revoke (no token works) | `node scripts/mcp.mjs revoke` |
| Check the Mac side (initialize, list_sessions, 401 without token) | `node scripts/mcp.mjs check` |

- The hub starts the listener only if `mcp-token` exists when the hub starts (port `PHI_MCP_PORT`, default 8790). The token is read on every request, so rotation needs no restart.
- Connect steps, edge tokens and the public check live with the edge Worker.

### One-time setup

1. `cloudflared tunnel create phi-mcp`. Its config has `warp-routing: enabled: true` (Workers VPC needs it) and only `ingress: - service: http_status:404`; add no `tunnel route ip`. Run it under launchd like the other cloudflared jobs.
2. `npx wrangler vpc service create phi-mcp-hub --type http --tunnel-id <id> --ipv4 127.0.0.1 --http-port 8790`. The edge Worker binds that service id.
3. `node scripts/mcp.mjs token`, restart the hub (it looks for a first token only when it starts), then `node scripts/mcp.mjs check`.
