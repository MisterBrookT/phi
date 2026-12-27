# transports/cloudflare

The Cloudflare transport: the relay Worker serves the phone page and forwards sealed frames; the hub holds the agent sockets.

## How it is built

- `index.ts`: the transport (start/stop the relay and share agents, status, pair link `<origin>/#key=<relay key>`, CORS for the relay page, probe path `relay`, deploy step) and `RELAY_INPUTS` (files whose PRs run the phone-page browser tests).
- `relay-agent.ts`: AES-256-GCM frames, one agent socket per blue/green slot, `relayOrigin` (config `remote.cloudflare.origin`).
- `share-links.ts`: read-only share links, one room each.
- `port-tickets.ts`: tickets for pages of the Mac at an address of their own, one room and one port each (docs/method/remote.md).
- `worker/`: the Worker itself (own README).

## Ownership

- **Writes:** `~/.pi/agent/phi-remote/relay-key`, `relay.log`, `shares.json`, `port-tickets.json`; `~/.phi/phone-link.log`.
- **Check:** `npm run doctor` (relay line); `node scripts/deploy-gate.mjs --check`; tests/remote/transports/cloudflare/.
