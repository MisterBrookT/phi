# Hub HTTP contract

`session-routes.ts` owns the method and path shape of every route the hub handles for its own pages. Hub dispatch and both page bundles (`web/build.ts`) read the same tables, so a path is written once.

- `sessionRoutes`: the authenticated `/api/sessions` family. The hub matches with `matchSessionRoute`; pages use `sessionPath` for a URL, `sessionApi` to send.
- `pageRoutes`: the hub's other routes. `matchPageRoute`; `pagePath`, `pageApi`.

- Keys are `get…`, `post…` or `options…` plus the route name (`getPingConfig`, `postPingLog`). The method is part of the entry, so a matcher returns null for the wrong method.
- Matchers return the raw regex captures (`:id` and `:item` match one segment, `:hash` 64 hex characters). The page helpers `encodeURIComponent` each part; the hub decodes where its handler already did.
- Query strings stay with the caller: `pageApi(key, parts, query, options)`.
- `/api/ping` and its `OPTIONS` are matched before the auth check; every other route follows it. `tests/remote/flow-hub-page-api-contract.test.mjs` checks this order, that every `pageRoutes` key has a handler, and that the page source holds no `/api/...` literal outside the delegated routes below.

## Delegated routes

These are not in either table. Their owners keep their own URLs, and the page's generic `api` still reaches them.

| Owner | Routes |
| --- | --- |
| Pi publisher | `/agent/:id`, `/agent/:id/{next,stream,media/:hash}` |
| Terminal host | `/api/term/*` (`apps/phi-term-host/src/main.rs`) (including WebSocket upgrades) and `/term/*`; `/api/term/upload` is a `pageRoutes` entry |
| Relay and installed plugins | `/api/phone-link` (relay only); `/api/accounts/signin*`, `/api/behavior`, `/api/here` and other plugin routes |
| Public/static | Pages, `/version`, `/phi-frame`, service worker, site icons and manifest |

The tables are not an authorization or relay allowlist; the transport policy stays separate.
