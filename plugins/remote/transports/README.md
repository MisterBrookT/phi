# remote/transports

How the phone reaches the hub (phi-rc). One interface (`index.ts` `Transport`), one folder per transport, enabled and ordered by config `remote.transports` (default `["cloudflare", "tailscale"]`, the first is the primary). The hub, the session plugin and release only talk to this interface. Design: docs/method/remote.md.

## How it is built

`index.ts` holds the interface, the registry and what the hub calls; `pair.ts` the pairing QR for any transport's link. `cloudflare/` and `tailscale/` have their own README.

## Ownership

- **Writes:** relay key under ~/.pi/agent/phi-remote, relay.log, phone-link.log; shares.json (share-links).
- **Check:** `/rc status`; `npm run doctor` (relay line); tests/remote/transports/.
