# remote/hub

The hub on :8787: HTTP server + API (remote-hub), the svkit service entry phi-hub (hub-service), access log, pin proxy, iframe check (remote-frame), tailnet links, share links.

## How it is built

Files: `access-log.ts`, `code-server.ts`, `groups.ts` (the board's data: groups, sessions, runs, needs-you; GET /api/groups, event `groups`, POST /api/groups/parent), `hub-handoff.ts`, `hub-service.ts`, `learn-session.ts`, `net-env.ts` (proxy env from mls net `net.sh env`, reread every 3 min and on a failed proxy check, passed to every session it starts; proxy watch: one "Proxy down" push after 2 failed 30 s checks, one "Proxy back", then one `continue` to each idle session whose last turn died on a network error), `open-quickly.ts` (the switcher's Files, Folders and Text scopes: GET /api/open/files/<session>, GET /api/open/folder/<folder>, POST /api/open/text over history.db, read-only), `mcp.ts` (the read-only MCP server on its own port 8790, /mcp only; docs/mcp.md), `pin-proxy.ts`, `remote-frame.ts`, `path-probe.ts`, `remote-hub.ts`, `workspace-routes.ts`.

## Ownership

- **Writes:** ~/.phi/remote/access.log, shares.json, hub log, phi.db kv `session-parents` (groups.ts).
- **Reads:** ~/.phi/history.db (open-quickly.ts; phi-personal's history plugin writes it); ~/.pi/agent/phi-remote/mcp-token (mcp.ts; written by scripts/mcp.mjs); ~/.phi/runs/<id>.jsonl (workflow run logs, written by phi-personal's run store; engine.ts RunEvent lines, plus the store's `hub` lines: `run` (parent = the session that started the run) and `session` (the pi session running a token); see phi-personal plugins/agents/store.ts).
- **Check:** `npm run doctor` (hub line); `svkit status phi-hub`; `tests/remote/hub/`.
