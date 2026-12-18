# scripts

Dev and ops tools. Nothing here is loaded by Pi.

| Group | Files |
|---|---|
| Health | `doctor.mjs` (one line per live part), `usage.mjs`, `agents.mjs`, `cache-watch.mjs` |
| Tests and gates | `test-run.mjs` + `test-areas.json` (areas), `ratchet.mjs`, `nightly.mjs`, `bench.mjs`, `benchmark.ts` |
| Release and deploy | `release.mjs`, `release-check.mjs`, `deploy-relay.mjs` / `.sh`, `deploy-gate.mjs`, `relay-served.mjs` |
| launchd | `dev.brook.phi-release.plist` (release every 15 s), `dev.brook.phi-nightly.plist` (04:00 ratchet) |
| Git hooks | `git-hooks/` (pre-commit = `npm run check`, post-commit relay deploy) |
| Phone UI | `sim`, `sim-dev.mjs`, `remote-drill.mjs` (manual: live relay on slow 4G, network drop and cut sockets; times to recover), `verify-*.mjs` (Playwright checks), `verify-remote-simulator.sh`, `remote-simulator-fixture.mjs`, `fixtures/` |
| Smoke | `smoke-live.mjs`, `smoke-session.mjs`, `smoke-phi-anthropic.mjs` |
| CLI | `phi.mjs skill show` (the phi skill's live text: every slash command and skill the installed Pi loads, from Pi's own `get_commands`) |
| Other | `foryou-replay.mjs` (replay a 4u round), `move-dir.mjs` (move a data dir; refuses an existing target or running inside it), `rename-check.mjs <old>` (leftovers of an old name across repos, LaunchAgents, svkit), `migrate-model-ids.mjs` (one-time rename of stored provider ids to phi-* in pi sessions and settings) |

## Release flow

```mermaid
flowchart LR
  PR[PR via pr] --> M[GitHub auto-merge] --> main[origin/main] --> R[release.mjs --follow] -->|whole-chain check| L[~/.phi/live] & D[relay deploy if build differs]
```
