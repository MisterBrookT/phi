# remote/mac

Mac-side actions the phone triggers: folder picker / session launch / delete / memory view (remote-mac), Mac controls + privacy cover, keeping the session list in step with Otty panes (otty-reconcile pure, otty-sync side effects), reopen after boot.

## Ownership

- **Writes:** ~/.phi/mac-controls.json, ~/.phi/run/reopened.json, ~/.phi/run/<pid>.json.
- **Check:** `tests/remote/mac/`.
