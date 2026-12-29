<div align="center">

# phi

**Plain Pi, plus the phone app.**

</div>

## Install

Requires [Pi](https://github.com/earendil-works/pi-mono) and Node.js 22+.

```bash
pi install git:github.com/MisterBrookT/phi
```

Restart Pi. Typing `pi` behaves like native Pi; phi adds the phone link (`/rc`), the hub, the relay and the Mac app. The feature plugins (subagents, background jobs, todo, footer, web search, ...) live in the package [phi-personal](https://github.com/MisterBrookT/phi-personal), installed next to this one. macOS is the main platform; Linux mostly works; Windows is not verified.

## What you get

| | |
|---|---|
| **Phone** | `/rc` puts the live session on iPhone/iPad: same transcript, files, todos, new/resume sessions |
| **Tools panel** | `/tool`: every tool on, off, or auto (loaded when needed) |
| **Mac app** | `apps/`: the Phi window around the phone page |

Everything else (subagents, background jobs, plans, questions, footer, `/context`, Mermaid and math, web search, 4u, model routing) is in phi-personal. Every feature is its own Pi extension: turn any off with `pi config`.

## Commands

| Command | Does |
|---|---|
| `/tool` | One panel for every tool: on, off, or auto (loaded when needed). Also `/tool <name> on\|off\|auto\|default`, `/tool computer check`, `/tool restore <tool...>` (this session only) |
| `/rc` | Share this session with the phone; `off`, `status` (each transport), `pair` (the primary's QR) |
| `/code` | Open VS Code in this session's folder |

## Setup (macOS)

What you need:

| | Needed for |
|---|---|
| macOS, [Pi](https://github.com/earendil-works/pi-mono), Node.js 22+ | everything |
| A Claude Code or Codex login (or an API key) | the models |
| `~/.phi/config.json` | your settings; every key and its default is in [docs/data-model.md](docs/data-model.md). Nothing personal is built in: mail accounts, the relay host and chat sources are config only |
| Tailscale (optional) | the phone over your tailnet (`tailscale serve`, docs/tailscale.md) |
| A Cloudflare account (optional) | the phone over the relay Worker you deploy yourself |
| lark-cli, WeChat/DingTalk readers, a Gmail app password in Keychain (optional) | the 4u sources you turn on |

The relay is optional: with neither transport set up, phi runs on the Mac alone. `npm run release:install` and `npm run nightly:install` (developers only) write the launchd jobs from the templates in `scripts/` with your `$HOME` and checkout.

## Setup notes

- **Phone:** pick transports in `~/.phi/config.json` `remote.transports` (default `["cloudflare", "tailscale"]`, the first is primary). Cloudflare: set `remote.cloudflare.origin` to a relay you run (`plugins/remote/transports/cloudflare/worker/` is a Worker you deploy yourself); frames are end-to-end encrypted and the key is in the QR link and on the Mac (`~/.pi/agent/phi-remote/relay-key`), never readable by the relay, so treat the QR as a password. Tailscale: `tailscale serve` on the Mac (docs/tailscale.md). Once paired, sessions share themselves on start (`PHI_REMOTE_AUTOSTART=0` to stop).
- **Claude subscription:** sign in with Claude Code, pick a `phi-anthropic` model. phi reads the credentials and never stores them. It is an unofficial transport and may risk the account; Pi's own `anthropic` provider is unchanged. `PHI_ANTHROPIC_API_KEY` uses API billing instead.
- **Computer use:** `pi install npm:@injaneity/pi-computer-use`, then grant Accessibility and Screen Recording.
- **MCP:** Pi's built-in `mcp` extension (`/mcp`). **LSP:** install the language servers you need.

## Docs

- [Goal](docs/goal.md): what phi is for, and its principles
- [Architecture](docs/architecture.md): plugins, data flow, where data lives
- Method: [remote](docs/method/remote.md) · [models](https://github.com/MisterBrookT/phi-personal/blob/main/docs/method/models.md) · [agent work](docs/method/agent-work.md) · [tools](https://github.com/MisterBrookT/phi-personal/blob/main/docs/method/tools.md)
- [Code quality](docs/code_quality.md): rules, tests, gates

## Repo map

| Dir | What |
|---|---|
| `plugins/` | `remote` (phone link, hub, relay) and `core` (what remote and the installed packages share) |
| `state/` | the one event log `~/.phi/state/events` |
| `plugins/remote/transports/` | Phone transports: Cloudflare (Worker: phone page + encrypted frame relay) and Tailscale, chosen by `remote.transports` |
| `apps/` | phi-mac, the Mac app (one native window on the hub page) |
| `ios-ui-tests/` | iOS Simulator harness for the phone page |
| `scripts/` | doctor, tests and gates, release, deploy, sim |
| `tests/` | the rules |
| `docs/` | current-state docs |

Each folder has a short README.

```mermaid
flowchart LR
  subgraph Mac
    T[Pi TUI sessions + plugins] -->|publish / prompts| H[hub :8787 process-compose phi-hub]
    D[4u daemon] --> F[(foryou.db)] --> H
    T --> E[(state events, phi.db)]
    R[release.mjs every 15 s] -->|checked origin/main| L[~/.phi/live]
  end
  H <-->|E2E frames| W[relay Worker] <--> P[iPhone / iPad page]
  R -->|deploy when build differs| W
```

## Develop

```bash
npm install          # also enables the git hooks
npm test             # the tests this branch can affect (once, before the PR)
npm run check        # what the commit hook runs: lint, file size, types (no tests)
npm run doctor       # one line per live part
npm run memory       # who holds how much memory now (Mac); -- --all lists every process
```

## Thanks

Built on [Pi](https://github.com/earendil-works/pi-mono) and its community, especially omp. [MIT](LICENSE); credits in [third-party notices](THIRD_PARTY_NOTICES.md).
