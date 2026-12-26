# remote/mac

Mac-side actions the phone triggers: folder picker / session launch / delete / memory view (remote-mac), Mac controls + privacy cover, keeping the session list in step with Otty panes (otty-reconcile pure, otty-sync side effects), reopen after boot.

## Ownership

- **Writes:** `mac-controls` in phi.db, ~/.phi/run/reopened.json, `knobs.restart.sessions` in config.json (Settings > Mac > After a Mac restart).
- **Check:** `tests/remote/mac/`.
