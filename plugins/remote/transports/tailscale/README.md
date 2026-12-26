# transports/tailscale

The Tailscale transport: `tailscale serve` (tailnet only, never Funnel) proxies the Mac's tailnet https name to the hub. docs/tailscale.md.

## How it is built

- `index.ts`: the transport (Serve check at start, status, pair link `https://<mac>.ts.net/#token=`, tailnet-owner auth, CORS for `https://<mac>.<tailnet>.ts.net`, probe path `tailnet`).
- `cli.ts`: the `tailscale` CLI with the right socket (config `remote.tailscale.socket`), the private-Serve check.
- `web.ts`: Mac-local dev pages (localhost:<port>) at the tailnet name, for the phone's web pane.

## Ownership

- **Writes:** nothing (reads tailscaled; may start an empty private Serve on `/rc pair`).
- **Check:** `/rc status`; tests/remote/transports/tailscale/.
