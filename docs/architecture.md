# Architecture

Phi is the base Pi package: plain Pi plus the phone app (brook 12-11: typing `pi` behaves like native Pi). It holds `plugins/remote` (phone link, hub, relay, Mac app glue) and `plugins/core` (what remote and the installed packages share). Every feature plugin lives in the package phi-personal, loaded next to it; each is a plugin under `plugins/<name>/` (`index.ts` is the Pi extension). Each folder has a `README.md`: what it does, how it is built, what it writes, how to check it.

## Layout

| Path | What |
|---|---|
| `plugins/remote/` | The phone link: hub, transports, phone page, Mac controls |
| `plugins/core/` | What remote and the installed packages share (`tests/flow-depcruise.test.mjs`); a module only a package uses lives in that package |
| `state/` | the one event log, `~/.phi/state/events/<kind>/<subject>.jsonl` |
| `plugins/remote/transports/` | How the phone reaches the hub: `cloudflare/` (relay agent + the Worker in `worker/`, blue/green slots + router) and `tailscale/` (serve + tailnet-owner auth), enabled by config `remote.transports` |
| `apps/phi-mac` | Mac app |
| `scripts/` | doctor, gates, deploy, sim, measurement |
| `tests/` | The rules |

## Base and personal

| Part | Plugins |
|---|---|
| Base (phi) | core, remote (phone, rc, relay, `/tool`, `/code`); plus `state/` (the event log library the hub prunes) |
| phi-personal | the list is `pi.extensions` in its package.json |

The base never imports a personal plugin (ESLint and dependency-cruiser, see [code quality](code_quality.md)). A personal plugin reaches the base only through the public plugin API, `plugins/core/hub-plugin.ts`, and by registering (`hub.ts`, `web.ts`, `config.ts` found by `plugins/core/installed.ts`; Mac-side `register*` calls), never by being named. Page hooks: `plugins/remote/web/core/js/01-core-api.ts`.

Import boundaries are the dependency-cruiser rule `plugin-imports-plugin` ([code quality](code_quality.md)). Every plugin loads on its own, so `pi config` can turn any one off.

## Plugins

| Group | Plugins | Method doc |
|---|---|---|
| Phone link | remote | [remote](method/remote.md) |
| ChatGPT/Claude read sessions (MCP) | remote/hub/mcp.ts | [mcp](mcp.md) |
| Proactive (phi-personal) | foryou | phi-personal |
| Models (phi-personal) | account, phi-anthropic, phi-codex, fast-mode | [models](https://github.com/MisterBrookT/phi-personal/blob/main/docs/method/models.md) |
| Agent work (phi-personal) | subagents, background, todo, chat, question, btw, resume | [agent-work](method/agent-work.md) |
| Tools (phi-personal) | web, computer, image-gen, history | [tools](https://github.com/MisterBrookT/phi-personal/blob/main/docs/method/tools.md) |
| Mac UI (phi-personal) | editor, footer, context, mermaid, math, terminal-support, health, time | [tools](https://github.com/MisterBrookT/phi-personal/blob/main/docs/method/tools.md) |
| State (phi-personal) | state | below |

## Data flow

```mermaid
flowchart LR
  S[Pi session] --> P[plugins]
  P --> C[core/screen-state]
  P --> E[(state event log)]
  C -- onScreenChange --> R[remote plugin]
  R --> H[hub :8787 on the Mac]
  H <--> T{transports: cloudflare / tailscale}
  T <--> Ph[phone page]
  D[4u daemon] --> F[(~/.phi/proactive)]
  F --> H
```

- The Mac TUI and the phone draw the same rows from `core/screen-state`; neither decides what shows.
- The hub is its own service (`phi-hub`); sessions only connect to it.
- The hub owns the list of sessions, running and stopped. A session leaves the list only when it is closed on purpose (`/quit`, Close); a crash, a kill or a lost tmux server leaves it as stopped (`plugins/remote/hub/stopped.ts`). Resume, the reopen after a Mac restart and a delete take the same claim on a session, so it never gets two Pis.
- Session sleep (`sleep` in config.json, off by default): a session unused for `minutes` ends its process and stays in its place, marked asleep. `plugins/remote/hub/sleep.ts` decides for any agent; `hub/pi-agent.ts` answers for Pi, whose process has the last word (`session/sleep.ts`). A plugin with work only the process knows about says so through `core/busy.ts`; without those answers a session never sleeps. Opening it, a message, or its next due check starts it, through the same claim as Resume. Resume all and the reopen after a Mac restart leave it asleep.
- The page lists the stopped ones under the running ones. A device can hide them: Settings > This device > Stopped sessions.
- The phone page is served by the primary transport: the relay Worker (cloudflare, default) or the hub itself through `tailscale serve`.

## Where data lives

| Place | Holds |
|---|---|
| `~/.phi/state/events/` | Event log (session, loop, account, run, watchdog). Source of truth for history |
| `~/.phi/proactive/` | 4u: inbox, judgments, notebook files (its settings are `foryou` in config.json) |
| `~/.phi/` other | knobs, accounts, routing log, history.db, logs |
| `~/.pi/agent/` | Pi's own dirs: sessions, tool prefs (`phi-tools.json`), remote keys (`phi-remote/`), chat |

Which file each plugin writes: its `README.md` (Ownership), checked by `tests/one-owner.json`.
