# cloudflare/mcp-worker

The public edge of the read-only MCP server (`plugins/remote/hub/mcp.ts`). Checks the MCP token, forwards only `POST /mcp` to the Mac over a Workers VPC binding. Setup, connect steps and why: docs/mcp.md.

## How it is built

- `index.ts`: the Worker. Secret `TOKEN_SHA256` (sha256 of the token); binding `HUB` = the VPC service for `127.0.0.1:8790`.
- Deploy: `node scripts/mcp.mjs deploy` (domain and VPC service id from config `remote.mcp`).
