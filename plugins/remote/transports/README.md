# remote/transports

How the phone reaches the hub (phi-rc). One interface (`index.ts` `Transport`), one folder per transport, enabled and ordered by config `remote.transports` (default `["cloudflare", "tailscale"]`, the first is the primary). The hub, the session plugin, release and the post-commit hook only talk to this interface. Design: docs/method/remote.md.

## How it is built

- `index.ts`: the interface, the registry (`registerTransport`), `remoteConfig` / `enabledTransports` / `enabledDeploys`, and the hub helpers (`startTransports`, `trustedBy`, `probeCors`, `probePaths`).
- `pair.ts`: the pairing QR for any transport's link.
- `cloudflare/`: `index.ts` (transport, `RELAY_INPUTS`), `relay-agent.ts` (sealed frames, blue/green slot sockets), `share-links.ts`, `worker/` (the Worker: `src/`, `router/`, `slot/`; deployed by `scripts/deploy-relay.mjs`).
- `tailscale/`: `index.ts` (transport, tailnet-owner auth), `cli.ts` (the `tailscale` CLI and the Serve check), `web.ts` (Mac-local dev pages at the tailnet name).

## Ownership

- **Writes:** relay key under ~/.pi/agent/phi-remote, relay.log, phone-link.log; shares.json (share-links).
- **Check:** `/rc status`; `npm run doctor` (relay line); tests/remote/transports/.
