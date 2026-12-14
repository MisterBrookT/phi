# Remote: the same session on the phone

`/rc` (or auto-on when a device is paired) puts the live Pi session on the iPhone/iPad. Prompts from the phone go into the same transcript; a message during a turn steers it, Stop aborts it.

## Path

```mermaid
flowchart LR
  S[Pi session<br/>plugins/remote/index.ts] -- snapshots --> H[hub :8787<br/>phi-hub service]
  H -- prompts --> S
  H <--> T{transports/}
  T <--> A[cloudflare: relay agent] <-- encrypted frames --> W[relay Worker] <--> P[phone page]
  T <--> TS[tailscale: serve] <--> P
```

## Transports (phi-rc)

brook 12-05: one remote-control unit with pluggable transports, chosen by config. The hub core (page, API, SSE, push, sessions) knows nothing transport-specific; it asks the enabled transports.

```ts
interface Transport {
  name; label;                       // "cloudflare", "encrypted relay"
  start?(hub: {port, token, log}); stop?(); retire?(); linked?(maxMs)   // hub process: bring the link up / down / hand off
  status(): {state: "up"|"down"|"off", detail?, url?}                   // /rc status
  url(): string                      // public address, no secret
  pairUrl({port, token}): string     // private pairing link (secret in the fragment); throws what to fix
  paired(): boolean                  // a device was paired before
  auth?(req): boolean                // trust this request without the token
  cors?(origin): boolean             // may this page read /api/ping
  probe?(): {path, origin?}          // path probe entry; no origin = the page's own relay socket
  devPages?(): {host, ports, local}  // Mac-local dev pages at this transport's https name
  deploy?: {inputs: RegExp, script, kv}  // release --follow and post-commit run `script` when `inputs` changed
}
```

| Transport | Folder | start | auth | pair link | deploy |
|---|---|---|---|---|---|
| `cloudflare` | `transports/cloudflare/` (`worker/` = the Worker) | relay agents (one socket per blue/green slot) + share-link agents | token (the agent sends it) | `<origin>/#key=<relay key>` | `scripts/deploy-relay.mjs` when `RELAY_INPUTS` changed |
| `tailscale` | `transports/tailscale/` | the Serve check (logged) | tailnet owner via `tailscale serve` (docs/tailscale.md) | `https://<mac>.ts.net/#token=<token>` (starts an empty private Serve) | none |

- **Config** (`~/.phi/config.json`, docs/data-model.md): `remote.transports` = the enabled names in order, the first is the primary; default `["cloudflare", "tailscale"]`. Per transport: `remote.cloudflare.origin`, `remote.tailscale.{socket, owner}`.
- **Off means off:** a transport not listed is never constructed: no relay agent, no share agents, no deploy on release or post-commit (cloudflare); no Serve check, no owner trust, no tailnet probe (tailscale).
- **Plug in a new one:** a folder with a factory `(settings) => Transport`, then `registerTransport(name, factory)`; config picks it. No hub change (tested with a fake third transport).
- **Who asks:** `hub/hub-service.ts` starts/stops them; `hub/remote-hub.ts` asks `auth` (one check for every route), `cors` + `probe` (`/api/ping`, `/api/ping/config`), `devPages` (`/api/web-map`), `status` (`/api/transports`); `index.ts` (`/rc`) asks `paired`, `pairUrl`, `url`; `scripts/release.mjs` and `scripts/deploy-commit.mjs` ask `deploy`.
- `/rc pair` shows the primary's link as a QR and lists the others; `/rc status` shows each transport's state. A phone-launched session gets `PHI_REMOTE_AUTOSTART=1`; it only talks to the hub over loopback.

## Passkey sign-in (relay page)

brook 12-07: a device signs in with Face ID / Touch ID instead of a pasted pairing link. The pairing link stays as the backup.

- **Enrol** (a page already paired by link): Settings > This device > **Add passkey (Face ID)**. `navigator.credentials.create`: platform authenticator, resident key, user verification required, ES256, rpId = the relay host. iCloud Keychain syncs it to brook's other Apple devices and to the Home Screen app.
- **Sign-in order** (like normal apps): a fresh device leads with pairing (phi icon, "Scan QR on your Mac: `/rc pair`", paste field, Connect); **Sign in with Face ID** is a small secondary option. Face ID leads (with a small **Use pairing link**) only when this device knows a passkey exists: localStorage `phiPasskey` (set after enrol or a passkey sign-in), or conditional mediation is available and `/passkey/count` > 0. A get that finds no passkey (NotAllowedError, nothing returned) falls back to the pairing view: "No passkey on this device yet. Pair once with the QR from your Mac."
- **Offer after pairing:** a paired page with no known passkey and no "Not now" (localStorage `phiPasskeyNo`) shows a bottom sheet "Use Face ID next time?" [Not now] [Yes]; Yes runs the enrol. Settings keeps Add passkey.
- **Sign in:** `navigator.credentials.get`, no username (the passkey is discoverable).
- **End to end stays:** the Worker never holds the relay key. At enrol the page draws a random 32-byte user handle (stored only inside the passkey), wraps the relay key with AES-GCM under it, and sends the Worker the wrapped blob. After a verified assertion the Worker returns the blob; the page unwraps it with the assertion's `userHandle`, then connects exactly as after pairing (same key in localStorage and IndexedDB).
- **Where:** router Worker (`worker/router/passkeys.ts`), one Durable Object `Passkeys` (instance `all`), on the domain itself so a blue/green deploy never touches it. Routes (POST, same Origin only): `/passkey/count` (how many passkeys, nothing else), `/passkey/options` (challenge), `/passkey/register`, `/passkey/login`, `/passkey/list`, `/passkey/remove`. A verifier we own (CBOR + ES256 via WebCrypto), no attestation.
- **Checks:** challenge single-use, 5 min, of the right kind (register vs login); clientData type, challenge and origin; rpId hash; user present + verified flags; signature over authData + SHA-256(clientData); counter must grow unless it stays 0 (synced passkeys); unknown credential refused.
- **List/remove:** `proof` = SHA-256("passkey:" + relay key); a paired page sees and removes only passkeys enrolled with its key. Rotating the relay key (`/rc pair` new key) leaves old passkeys unwrapping the old key: remove them and add new ones.
- Code: page `web/features/passkey/` (relay page only), tests `tests/remote/transports/cloudflare/worker/router/passkeys.test.mjs` (fake P-256 authenticator) and `tests/remote/web/flow-passkey-login.test.mjs` (Chromium virtual authenticator).

| Part | Where | Job |
|---|---|---|
| Session plugin | `plugins/remote/index.ts`, `session/` | Publish chat state, take phone prompts, self-reload when Phi code changes |
| Hub | `hub/` | Loopback HTTP + SSE on :8787, shared by all sessions; share links, pin proxy (web tabs) |
| Transports | `transports/` | How the phone reaches the hub (above) |
| Relay agent | `transports/cloudflare/` | Link hub to the Worker; AES-256-GCM, key only in the QR URL fragment |
| Worker | `transports/cloudflare/worker/` | Serves the page, forwards opaque frames; blue/green slots behind a router |
| Phone page | `web/` | Bundled by the Worker |
| Files | `files/` | Mac files: lists, editing, uploads; home only, hidden/credential paths refused |
| Preview | `preview/` | One viewer for files and links: quick (Mac-made picture) then full; media streams with Range |
| Mac actions | `mac/` | New/resume/close session (Otty tab or tmux), controls, privacy cover |
| Push | `push/` | Web Push; session name and outcome only |

Features plug into the hub with `registerHubPlugin` (`core/hub-plugin.ts`); the hub names no feature.

## Rules that matter

- Phone = Mac: every screen draws `core/screen-state`; layout tests at 402 / 1180 / 1920px.
- Encryption protects against a passive relay, not a hostile one: only use a relay you run.
- Without a relay: put `tailscale` first (or alone) in `remote.transports` (Tailscale Serve, same tailnet only; the owner needs no token, see docs/tailscale.md).

## File and link preview

```mermaid
flowchart LR
  T[tap] --> Q[quick: poster / first page / screenshot / small image]
  T --> F[full view]
  F -->|video, audio| SW["&lt;video src=/phi-media/…&gt;<br/>service worker answers Range with 206"]
  SW -->|1 MB piece| C[(Cache Storage<br/>path+mtime+size, 300 MB LRU)]
  C -->|miss| R[relay frame -> Mac agent -> hub preview?what=bytes]
```

- One route: `GET /api/sessions/:id/preview?path=…|url=…&what=info|quick|full|bytes`. `plugins/remote/preview/core.ts` maps path to kind (media, image, doc, text, web, link, file); each kind in `kinds/` has `quick()` and `full()`; the original is the file's own bytes (links: a new tab).
- Why a service worker and not a streamed response through the Worker: the relay forwards sealed WebSocket frames between the phone and the Mac agent (Durable Object room, frames up to 2 MB); it never sees plaintext, so it cannot answer an HTTP Range request itself. The phone's service worker does instead: it answers the native `<video>`'s Range requests from 1 MB pieces the page fetches (cache first, else one relay frame each). Seeking fetches only the piece it lands in; there is no size cap.
- Phone cache: Cache Storage `phi-preview-v1`, keyed by version (`mtime-size`) + piece start; LRU list in `localStorage.phiPreviewLru`, 300 MB cap. Quick previews of files are cached the same way.

## Deploy and check

- With `cloudflare` enabled, a commit on main touching the Worker or the phone page deploys it through the gate (`mk gate --checks phi`; `scripts/deploy-commit.mjs`); by hand `npm run deploy:relay`.
- `node scripts/deploy-gate.mjs --check --only phone` checks the phone path.
- Dev loop: `npm run sim` (iPhone Simulator against the live hub), `scripts/sim shot`.
