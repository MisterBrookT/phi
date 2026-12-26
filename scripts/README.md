# scripts

Dev and ops tools. Nothing here is loaded by Pi.

Most files say what they do and how to run them in their first lines; the everyday ones are `npm run` scripts in `package.json`.

- Start here: `doctor.mjs` (one line per live part), `test-run.mjs`, `release.mjs --status`, `agents.mjs <name>` (where a session's time went).
- launchd runs `release.mjs --follow` (every 15 s) and `nightly.mjs` (04:00), from their `.plist` files here.
- `git-hooks/`: pre-commit = `npm run check`, post-merge = session smoke.
- By hand only: `remote-drill.mjs` (the live relay on a slow, cut network), `move-dir.mjs`, `rename-check.mjs`.

## Release flow

```mermaid
flowchart LR
  PR[PR via pr] --> M[GitHub auto-merge] --> main[origin/main] --> R[release.mjs --follow] -->|whole-chain check| L[~/.phi/live] & D[relay deploy if build differs]
```
