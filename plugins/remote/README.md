# remote

The phone link. index.ts is the per-session plugin (publishes to the hub, takes phone prompts); the rest is split by job, each folder with its own README.md:
- hub/ – the hub on :8787 (process-compose runs hub/hub-service.ts as `phi-hub`), pin proxy (web tabs), access log, path probe
- transports/ – how the phone reaches the hub, chosen by config `remote.transports` (docs/method/remote.md): cloudflare/ (relay agent, share links, the Worker in worker/), tailscale/ (serve + tailnet-owner auth)
- session/ – what a session publishes/receives (state, markdown, helpers, autoreload, loopback)
- files/ – Mac files: path checks, lists, editing, uploads, thumbnails
- preview/ – file and link preview (one router, one handler per kind)
- mac/ – Mac actions, controls + privacy cover, reopen after a Mac restart
- push/ – Web Push
- web/ – the phone page (also bundled by the cloudflare Worker; change => its deploy)

## Data flow

```mermaid
flowchart LR
  S[Pi session: index.ts + session/] -->|PUT /agent/:id| H[hub/ :8787]
  H <-->|transports/| T{cloudflare / tailscale} <--> P[phone: web/]
  P -->|prompt| T --> H --> S
```

## Ownership

- **Check:** `npm run doctor` (hub, relay lines); logs in ~/.phi/logs; `node scripts/test-run.mjs --area relay/pins`.
