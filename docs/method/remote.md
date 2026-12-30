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

The contract is the `Transport` interface in `plugins/remote/transports/index.ts`; each transport's own README says how it starts, authenticates and pairs.


- **Config** (`~/.phi/config.json`, docs/data-model.md): `remote.transports` = the enabled names in order, the first is the primary; default `["cloudflare", "tailscale"]`. Per transport: `remote.cloudflare.origin`, `remote.tailscale.{socket, owner}`.
- **Off means off:** a transport not listed is never constructed: no relay agent, no share agents, no deploy on release (cloudflare); no Serve check, no owner trust, no tailnet probe (tailscale).
- **Plug in a new one:** a folder with a factory, then `registerTransport`; config picks it. No hub change (tested with a fake third transport).
- `/rc pair` shows the primary's link as a QR and lists the others; `/rc status` shows each transport's state. A phone-launched session gets `PHI_REMOTE_AUTOSTART=1`; it only talks to the hub over loopback.

## Pages of servers on the Mac (/pin/<port>/)

VS Code (code-server) and any dev server reach a paired device through the relay, with the same encryption and login as the rest.

- **Files:** the service worker turns `/pin/<port>/<path>` into `POST /api/pin-proxy` (`hub/pin-proxy.ts`). A big file travels in pieces. The device keeps only files their server marks as unchanging for a month or more, never a page.
- **Live connections:** the framed page's `WebSocket` to its own port is carried by the Phi page (`web/port-socket.ts`), the relay agent (`relay-ports.ts`) and the hub (`hub/port-door.ts`). The page names its open ones every 20 s; one not named for 90 s ends.
- **Which ports:** one an action opened (`ctx.openPort`, as `/api/code` does), or one in a session's link of the last 24 hours. Never another local port, never the hub's own.
- **What an action does on which device:** the table in `web/core/js/01c-device.ts`.

### At an address of its own (off until the relay has a host name for it)

With `PORT_PAGES` and `PHI_ORIGIN` set on the relay, a page can open at `https://<port>-pi.<domain>/` instead of `/pin/<port>/`. It then shares nothing with Phi or with another port's page. VS Code and the browser tab use it by themselves (`phiPortAddress`, `phiPortFrame` in `web/port-socket.ts`). Phi shows and saves `localhost:<port>/path`, never this address.

- **Ticket:** the Mac makes a secret for one port (`transports/cloudflare/port-tickets.ts`): 24 hours, or for VS Code until it ends. It opens a relay room of its own where the Mac answers that port's files and sockets only. The secret stands after `#` and leaves the address at once.
- **At that address:** a start page and a service worker (`web/port-page.ts`), nothing of Phi. The worker opens the encrypted link and carries files and sockets.
- **The browser tab there:** Phi cannot look into the page, so the page's script (`web/port-page.ts`) says its path and title, and goes back, forward or loads again when Phi asks. Phi takes that as a stranger's word (`phiPortFrame`): only from that frame and origin, only a path on that port, short, ten times a second at most.
- **Links to `http://localhost:<port>/` there:** the page's own port stays in the frame. For another port Phi shows a line, "Open localhost:4000/x", and a tap on it opens that port's address in the same tab. Phi cannot know which link he tapped in a frame, so the page alone opens nothing and gets no ticket.
- **Not carried, as under `/pin/`:** cookies, redirects, and a page's own service worker, so VS Code's inner views (Markdown preview) stay empty.

## Passkey sign-in (relay page)

brook 12-07: a device signs in with Face ID / Touch ID instead of a pasted pairing link. The pairing link stays as the backup.

- **Enrol** (a page already paired by link): Settings > This device > **Add passkey (Face ID)**. `navigator.credentials.create`: platform authenticator, resident key, user verification required, ES256, rpId = the relay host. iCloud Keychain syncs it to brook's other Apple devices and to the Home Screen app.
- **Sign-in order** (like normal apps): a fresh device leads with pairing (phi icon, "Scan QR on your Mac: `/rc pair`", paste field, Connect); **Sign in with Face ID** is a small secondary option. Face ID leads (with a small **Use pairing link**) only when this device knows a passkey exists: localStorage `phiPasskey` (set after enrol or a passkey sign-in), or conditional mediation is available and `/passkey/count` > 0. A get that finds no passkey (NotAllowedError, nothing returned) falls back to the pairing view: "No passkey on this device yet. Pair once with the QR from your Mac."
- **Offer after pairing:** a paired page with no known passkey and no "Not now" (localStorage `phiPasskeyNo`) shows a bottom sheet "Use Face ID next time?" [Not now] [Yes]; Yes runs the enrol. Settings keeps Add passkey.
- **Sign in:** `navigator.credentials.get`, no username (the passkey is discoverable).
- **End to end stays:** the Worker never holds the relay key. At enrol the page draws a random 32-byte user handle (stored only inside the passkey), wraps the relay key with AES-GCM under it, and sends the Worker the wrapped blob. After a verified assertion the Worker returns the blob; the page unwraps it with the assertion's `userHandle`, then connects exactly as after pairing (same key in localStorage and IndexedDB).
- **Where:** router Worker (`worker/router/passkeys.ts`), one Durable Object `Passkeys` (instance `all`), on the domain itself so a blue/green deploy never touches it. Routes are POST, same Origin only. A verifier we own (CBOR + ES256 via WebCrypto), no attestation.
- **Checks:** challenge single-use, 5 min, of the right kind (register vs login); clientData type, challenge and origin; rpId hash; user present + verified flags; signature over authData + SHA-256(clientData); counter must grow unless it stays 0 (synced passkeys); unknown credential refused.
- **List/remove:** `proof` = SHA-256("passkey:" + relay key); a paired page sees and removes only passkeys enrolled with its key. `/rc pair` shows the stored relay key, it does not make a new one. A replaced key leaves old passkeys unwrapping the old key: remove them and add new ones.
- Code: page `web/features/passkey/` (relay page only), tests `tests/remote/transports/cloudflare/worker/router/passkeys.test.mjs` (fake P-256 authenticator) and `tests/remote/web/flow-passkey-login.test.mjs` (Chromium virtual authenticator).

Each folder under `plugins/remote/` has a README with its job. Features plug into the hub with `registerHubPlugin` (`core/hub-plugin.ts`); the hub names no feature.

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

- One route; `plugins/remote/preview/core.ts` maps a path to a kind, each kind gives a quick and a full view.
- Why a service worker and not a streamed response through the Worker: the relay forwards sealed WebSocket frames between the phone and the Mac agent (Durable Object room, frames up to 2 MB); it never sees plaintext, so it cannot answer an HTTP Range request itself. The phone's service worker does instead: it answers the native `<video>`'s Range requests from 1 MB pieces the page fetches (cache first, else one relay frame each). Seeking fetches only the piece it lands in; there is no size cap.
- An HTML file goes to the phone as one bundle and runs in the sandboxed `/phi-frame` (`plugins/remote/web/web-frame.ts`): no network, no same-origin, no downloads.
  - A bundle above 30 MB leaves its large pictures on the Mac (`plugins/remote/preview/kinds/web-pics.ts`). Each `<img>` place keeps its shape; pictures within a screen of the view come one by one, by number and version. Only `<img>` works this way: a canvas or CSS background drawn from such a picture stays empty. Still above 30 MB without them: the page is not shown, Download original works.
  - The page's `localStorage` is a stand-in kept on the device per file path (`phiPageStore:` keys: 256 KB a file, 2 MB in all, the oldest goes first). `sessionStorage` is not kept.
  - `<a download>` shows a Save bar above the page (50 MB at most). Where the browser blocks `prompt()` and `confirm()` in the frame, the page asks in its own dialog and the click runs again with the answer.
- Phone cache: Cache Storage `phi-preview-v1`, keyed by version (`mtime-size`) + piece start; LRU list in `localStorage.phiPreviewLru`, 300 MB cap. Quick previews of files are cached the same way.

## Deploy and check

- With `cloudflare` enabled, a release that changes the Worker or the phone page deploys it through the gate (`mls gate --checks phi`). By hand: `npm run deploy:relay`, from a clean checkout of merged code only.
- `node scripts/deploy-gate.mjs --check --only phone` checks the phone path.
- Dev loop: `npm run sim` (iPhone Simulator against the live hub), `scripts/sim shot`.
