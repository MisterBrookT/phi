# remote/mac

Mac-side actions the phone triggers: folder picker / session launch / delete / memory view (remote-mac), Mac controls + privacy cover, keeping the session list in step with Otty panes (otty-reconcile pure, otty-sync side effects), reopen after boot.

## How it is built

Files: `mac-controls.ts`, `otty-reconcile.ts`, `otty-sync.ts`, `privacy-cover.swift`, `privacy-cover.ts`, `remote-mac.ts`, `reopen.ts`.

## Ownership

- **Writes:** ~/.phi/mac-controls.json, ~/.phi/run/reopened.json, otty orphan log.
- **Check:** tests/remote-mac*.test.mjs, tests/remote/mac/flow-privacy-cover.test.mjs, tests/otty-*.test.mjs.
