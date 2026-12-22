# Hub HTTP contract

`session-routes.ts` owns methods and path shapes for the authenticated `/api/sessions` family. The hub matches raw path captures and decodes them where the handlers already did. Both page bundles emit the same table before their scripts, using `sessionPath` for reads and `sessionApi` when sending a method and body. The hub exposes `list` and the legacy single-request `upload` even though these pages use events for the list and chunks for upload. Other clients still use their existing URLs.

Remaining families are not part of this slice:

| Owner | Routes |
| --- | --- |
| Hub JSON / streams | `/api/events`, `/api/extras`, `/api/theme`, `/api/push`, `/api/ping{,/config,/log}`, `/api/usage`, `/api/folders`, `/api/launch`, `/api/learn`, `/api/past`, `/api/resume`, `/api/tmux`, `/api/clipboard`, `/api/links`, `/api/memory{,/file}`, `/api/web-map`, `/api/transports`, `/api/pin-proxy` |
| Hub subsystems | `/api/frame-check`, `/api/web-open`, `/api/preview`, `/api/groups{,/parent,/space}`, `/api/open/{files/:id,folder/:path,text}`, `/api/inspector`, `/api/reveal`, `/api/mac`, `/api/code` |
| Pi publisher | `/agent/:id`, `/agent/:id/{next,stream,media/:hash}` |
| Terminal host | `/api/term/*` (including WebSocket upgrades), `/term/*`; `/api/term/upload` is hub-owned |
| Relay and installed plugins | Relay-only `/api/phone-link`, installed routes such as `/api/accounts/*`, `/api/behavior`, or `/api/here`; the page's generic `api` remains available to these callers |
| Public/static | Pages, `/version`, `/phi-frame`, service worker, site icons and manifest |

The route table is not an authorization or relay allowlist. The current transport policy remains separate.
