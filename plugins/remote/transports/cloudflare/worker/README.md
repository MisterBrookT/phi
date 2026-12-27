# cloudflare/worker

Cloudflare Worker that serves the phone page and forwards end-to-end encrypted frames between the phone and the Mac. It never sees plaintext (the key is only in the QR link).

## How it is built

- `src/index.ts`: the slot Worker. Bundles the page from `plugins/remote/web/`, holds rooms (Durable Objects) for Mac and phone sockets.
- `src/build-id.ts`: page build id, served at `/version`; release compares it to decide on a deploy.
- `src/port-host.ts`, `src/port-name.ts`: addresses of Mac pages (`<port>-pi.<domain>`), asked before anything else by router and slot. On with both vars `PORT_PAGES` and `PHI_ORIGIN`, set at Cloudflare; absent = off.
- `router/index.ts`: tiny blue/green router on the public name; KV `live` picks the slot.
- `slot/wrangler.{blue,green}.jsonc`: the two slot deployments.

## Data flow

```mermaid
flowchart LR
  P[phone] <--> RT[router] <--> S[slot blue/green] <--> A[Mac relay agent ../relay-agent.ts] <--> H[hub :8787]
```

Deploy: `npm run deploy:relay` (`scripts/deploy-relay.mjs`, gated by `scripts/deploy-gate.mjs`); also automatic from `scripts/release.mjs --follow` while `cloudflare` is in config `remote.transports`.
