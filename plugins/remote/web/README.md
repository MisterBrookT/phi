# remote/web

The phone page: remote-web.ts (entry; HTML from build.ts + pieces.ts + core/ and features/ pieces, features.json flags), relay page scripts (remote-relay-web), service worker + pin sign-in (remote-sw). Personal plugins add their own pieces (plugins/<name>/web.ts).
Served by the hub (/) and by the cloudflare Worker (transports/cloudflare/worker/src/index.ts bundles these files): change here => `node scripts/deploy-relay.mjs`.

## Themes

`.ottytheme` files (TOML, Otty's format; phi's own) in `themes/`: glass-light, glass-dark and floating-card ship. `core/css/00-theme.ts` is the only loader; the key -> variable table, the window material rule and how to add a theme are in docs/themes.md. No colour, font or px font size literal elsewhere in the page CSS or the CSS scripts inline (`tests/remote/web/flow-theme.test.mjs`).

## Ownership

- **Check:** `tests/remote/web/remote-web.test.mjs`, `tests/remote/web/flow-ui-net-*.test.mjs`.
