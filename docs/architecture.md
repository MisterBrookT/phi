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
| phi-personal | Pi extras: background, context, editor, fast-mode, footer, math, mermaid, question, resume, state, subagents, terminal-support, todo, web; personal: foryou, account, phi-anthropic, phi-codex, chat, health, history, btw, image-gen, computer, time |

The base never imports a personal plugin: ESLint `no-restricted-imports` (lists `BASE_PLUGINS` / `PERSONAL_PLUGINS` in `eslint.config.mjs`, zero exceptions) and, for lazy `import()` and `state/`, `.dependency-cruiser.cjs` rule `base-imports-personal`. A personal plugin reaches the base only through the public plugin API, `core/hub-plugin.ts`: it adds phone routes, events and session fields by shipping `plugins/<name>/hub.ts` with `hub` (a `HubPlugin`) and `relay` (the routes the relay may forward); the hub service finds those files and names no feature. On the phone page it adds pieces through `plugins/<name>/web.ts` (`WebPieces`: CSS/JS placed after a named base piece). No list names them: `plugins/core/installed.ts` finds every plugin folder's `config.ts`, `web.ts` and `hub.ts` in the base and in each local package of Pi's settings `packages` (the relay Worker has no file system, so `scripts/deploy-relay.mjs` writes the found web pieces as static imports and bundles that file as `#installed-web`). Page hooks a piece may call: `inspSection(key, label, id, el)` adds an inspector section under its key (the tabs are `inspector.tabs` in config.json, each an ordered list of section keys; a key nothing draws is skipped; base keys: info, helpers, cron, todo, files), `wsWatch(fn)` repaints on workspace change, `keyAdd(after, row)` adds a shortcut, and `hooks.on(point, fn)` (core/js/01-core-api.ts) joins a named point of the base page (stream, list, rowCount, model, chatView, waitLine, card, click, submit, inspector, ...). Everything 4u does on the page (its page, strip, cards, Feed, timeline) is such pieces in `phi-personal:plugins/foryou/web`; `plugins/remote` names no 4u page global (tests/remote/web/flow-base-no-4u.test.mjs). Web search takes the session's login from Pi's model registry, not from a provider plugin. On the Mac side a personal plugin registers instead of being named: its config part (`plugins/<name>/config.ts`, found the same way: config keys, knobs, model roles with defaults, its model catalog, fast-mode providers), `/strip` pieces (`registerStripPieces`), keys (`registerKeys`), its row above the input (`registerWidgetSlot`, a screen part of that kind), its automatic inputs (`registerMessageKind`: match, label, summary, talk hold; remote delivers them and the phone draws its card) and strip-line parts (`setStripPart`). `tests/flow-depcruise.test.mjs` fails on any personal plugin name in base code, zero exceptions.

A plugin imports only from itself and `core/`. Every plugin loads on its own, so `pi config` can turn any one off.

## Plugins

| Group | Plugins | Method doc |
|---|---|---|
| Phone link | remote | [remote](method/remote.md) |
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
  D -- new messages --> U[4u session]
```

- The Mac TUI and the phone draw the same rows from `core/screen-state`; neither decides what shows.
- The hub is its own service (`phi-hub`); sessions only connect to it.
- The phone page is served by the primary transport: the relay Worker (cloudflare, default) or the hub itself through `tailscale serve`.

## Where data lives

| Place | Holds |
|---|---|
| `~/.phi/state/events/` | Event log (session, loop, account, run, watchdog). Source of truth for history |
| `~/.phi/proactive/` | 4u: config, inbox, judgments, notebook files |
| `~/.phi/` other | knobs, accounts, routing log, history.db, logs |
| `~/.pi/agent/` | Pi's own dirs: sessions, tool prefs (`phi-tools.json`), remote keys (`phi-remote/`), chat |

Which file each plugin writes: its `README.md` (Ownership), checked by `tests/one-owner.json`.
