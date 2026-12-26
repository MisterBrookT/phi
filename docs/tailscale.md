# Tailscale

The `tailscale` transport (`plugins/remote/transports/tailscale/`, enabled by `remote.transports` in `~/.phi/config.json`; docs/method/remote.md). The hub listens on `127.0.0.1:8787`. `tailscale serve` (tailnet only, never Funnel) proxies `https://<mac>.<tailnet>.ts.net` to it. tailscaled runs userspace with its socket at `~/.local/share/tailscaled/sock`: pass `--socket=$HOME/.local/share/tailscaled/sock` to the `tailscale` CLI (config `remote.tailscale.socket`, else `$TAILSCALE_SOCKET`, else that path when it exists).

## Who gets in without the token

One check in `plugins/remote/hub/remote-hub.ts` guards the API, the `/api/events` stream and push. The page shell, `/version`, `/term/*` files, icons, manifest, service worker, `/phi-frame` and `/api/ping` answer without it. It passes with the token, or when an enabled transport vouches for the request; for tailscale that is `tailnetTrusted` (`plugins/remote/transports/tailscale/index.ts`):

- the connection comes from loopback (the serve proxy),
- there is no `Tailscale-Funnel-Request` header (Funnel requests also carry no user login),
- `Tailscale-User-Login` (set by tailscaled) equals the owner: `remote.tailscale.owner` in `~/.phi/config.json`, else the Self user of `tailscale status --json` (cached 1 min).

The page served to a trusted visitor sets `window.phiTrusted`, so it skips the token prompt.

Why this is safe: tailscaled authenticates the device and the user before setting the header. A local process could forge the header on 127.0.0.1, but a local process can already read the token from `~/.pi/agent/phi-remote/token`, so it gains nothing. The header is never trusted on a non-loopback connection. The Cloudflare transport keeps the token (the relay agent sends it as a bearer). With tailscale off, the header is never trusted.

## Check it from the Mac

```sh
TS="tailscale --socket=$HOME/.local/share/tailscaled/sock"
H=$($TS status --json | jq -r .Self.DNSName | sed 's/\.$//')
curl -s -o /dev/null -w '%{http_code}\n' https://$H/            # 200, no token
curl -s -o /dev/null -w '%{http_code}\n' https://$H/api/sessions # 200, no token
```

Userspace tailscaled has no tun device, so if the Mac can't reach its own tailnet name, go through the socket: `curl --proxy socks5h://...` or `$TS nc $H 443` with an HTTPS client on top.
