# remote/hub

The hub on :8787: the HTTP server and API (`remote-hub.ts`) and the service entry process-compose runs (`hub-service.ts`). The other files each do one job for it: the board's data, the network env and proxy watch, the switcher's search, the pin proxy, the access log, the read-only MCP server on its own port (docs/mcp.md).

## Ownership

- **Reads what others write:** `~/.phi/history.db` (phi-personal's history plugin), `~/.phi/runs/<id>.jsonl` (`phi-personal:plugins/agents/store.ts`), the MCP token (`scripts/mcp.mjs`). A change of those formats breaks it here.
- **Check:** `npm run doctor` (hub line); `mackit status phi-hub`; `tests/remote/hub/`.
