# MCP: ask your sessions from ChatGPT or Claude

A read-only MCP server, so ChatGPT or Claude (web, iPhone) can answer "what is each session doing" or "what is kairos stuck on".

```mermaid
flowchart LR
  C[ChatGPT / Claude<br>cloud] -->|HTTPS POST /mcp<br>+ MCP token| W[Worker phi-mcp<br>your domain]
  W -->|VPC binding: only 127.0.0.1:8790| T[cloudflared tunnel<br>on the Mac]
  T --> M[MCP listener :8790<br>hub/mcp.ts, /mcp only]
  M -->|loopback, hub token| H[hub :8787<br>/api/sessions, /api/groups]
```

- **Endpoint:** `https://<remote.mcp.domain>/mcp` (Streamable HTTP, stateless, POST only).
- **Tools** (all read-only; nothing can send, steer, start, stop or open a file):
  - `list_sessions`: every live session: name, role, group (the session it works under), working or idle and what it is doing, todo done/total and the current step, a question it asks you, its last message.
  - `session_tail(name, n)`: the last n (at most 50) messages of one session as plain text. Tool output is cut to about 500 characters and long text to 1500.
  - `needs`: what waits on you: open questions, workflow runs that ask or failed.
- **Auth:** its own token, not the hub's: `~/.pi/agent/phi-remote/mcp-token` (0600). Send it as `Authorization: Bearer <token>` or `?token=<token>`. The Worker compares its sha256 with the secret `TOKEN_SHA256`; the Mac compares it again, in constant time.

## Why this path

- **Not the phone relay.** Relay frames are end-to-end sealed with a key that only the phone's QR link holds, so the relay Worker never sees plaintext. A plain HTTPS caller like ChatGPT cannot speak that.
- **Not Tailscale Funnel.** Everything else public is on Cloudflare, so this stays one stack.
- **Workers VPC:** a separate Worker checks the token at the edge and forwards only `POST /mcp`, over a VPC binding to a cloudflared tunnel on the Mac. The tunnel has no public hostname and no `cloudflared tunnel route ip` routes. The VPC service targets exactly `127.0.0.1:8790`, the MCP-only listener, and nothing else. The hub's own port (8787) and its API cannot be reached this way: 8790 answers `/mcp` and 404s everything else (`tests/remote/hub/mcp.test.mjs`).

## Connect

Keep the token private: anyone holding it can read your session text. Print it on the Mac with `cat ~/.pi/agent/phi-remote/mcp-token`.

**ChatGPT** (Settings → Apps & Connectors → Advanced → Developer mode on, then Create)

- MCP server URL: `https://<domain>/mcp?token=pm_YOURTOKEN`
- Authentication: No authentication (the token is in the URL)

**claude.ai / Claude Desktop** (Settings → Connectors → Add custom connector)

- Name: `phi`
- URL: `https://<domain>/mcp?token=pm_YOURTOKEN`
- Leave the OAuth fields empty.

**Claude Code**

```bash
claude mcp add --transport http phi https://<domain>/mcp --header "Authorization: Bearer pm_YOURTOKEN"
```

Things to ask: "what is each session doing", "what is kairos stuck on", "what is waiting on me".

## Operate

| Job | Command |
|---|---|
| New or rotated token (the old one stops at once) | `node scripts/mcp.mjs token` |
| Revoke (no token works) | `node scripts/mcp.mjs revoke` |
| Deploy the Worker | `node scripts/mcp.mjs deploy` |
| Check from outside (initialize, list_sessions, 401 without token) | `node scripts/mcp.mjs check` |
| Access log at the edge | `npx wrangler tail phi-mcp` |

- The hub starts the listener only while `mcp-token` exists (port `PHI_MCP_PORT`, default 8790). The token is read on every request, so rotation needs no restart.
- Config `~/.phi/config.json`: `remote.mcp.domain` (the Worker's custom domain) and `remote.mcp.vpcService` (the VPC service id).

### One-time setup

1. `cloudflared tunnel create phi-mcp`. Its config has `warp-routing: enabled: true` (Workers VPC needs it) and only `ingress: - service: http_status:404`; add no `tunnel route ip`. Run it under launchd like the other cloudflared jobs.
2. `npx wrangler vpc service create phi-mcp-hub --type http --tunnel-id <id> --ipv4 127.0.0.1 --http-port 8790`; put the id in `remote.mcp.vpcService`.
3. Set `remote.mcp.domain`, then `node scripts/mcp.mjs token`, `node scripts/mcp.mjs deploy`, `node scripts/mcp.mjs check`.
