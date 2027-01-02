# Phi data model

**Principle:** hand-edited operational config lives in `~/.phi/config.json`; shared UI overrides are separate. Everything code writes -> SQLite: `~/.phi/phi.db` (core, `plugins/core/phidb.ts`: `kv`, `log`, `usage`), `~/.phi/history.db`, and the personal repo's `foryou.db`. Exceptions: plain-text logs, about-me `.md`, the hand-edited 4u round prompt, and secret files (`~/.pi/agent/phi-remote/token`, `relay-key`). No new state files, no `.bak` copies. Checked by `phi-personal:tests/core/flow-data-principle.test.mjs` and `tests/flow-one-owner.test.mjs` (one writer per file).

UI overrides live under `~/.phi/config/`: `settings.json` holds `theme.light` and `theme.dark`; `inspector.json` holds `tabs` and `cron`; `sidebar.json` holds the default `layout` ID. Per-device choices stay on the device. Missing keys inherit legacy `config.json` UI values, then shipped defaults. Operational settings and secrets stay where they were. The hub writes `inspector.json`, one change at a time (`docs/page-plugins.md`, Inspector tabs), atomically updating a symlink's target when linked. In these three files a wrong value or an unknown key takes its default; the hub names it in its log at start, the page in its console. A file that is not valid JSON is refused, and a running process keeps the last valid values.

Put `.ottytheme` overrides in `~/.phi/config/themes/`, named by slug. An existing slug inherits its shipped theme; new slugs use the theme defaults. Open pages refresh shared theme and sidebar settings without reloading.


Loading `config.json` is strict: a wrong value, an unknown key inside a known one or unreadable JSON is refused, naming the key. An unknown key at the top level or in `knobs` is kept, has no effect, and the hub logs it. An add-on keeps its settings in its own file; the ones it once had here (`ADDON_KEYS` in `plugins/core/config-schema.ts`) are kept without a log line. The table is printed from the schema by `node scripts/config-docs.mjs`; `tests/core/config-schema.test.mjs` fails when it is stale.

<!-- config-table -->
| key | value | default | what |
|---|---|---|---|
| `knobs.ui.aboveInput` | a list of one of talk, waits, health, jobs without repeats | `["waits","jobs"]` | shown in the row above the input, where Thinking shows |
| `knobs.ui.footer` | a list of one of talk, waits, health, jobs without repeats | `["talk","health"]` | shown on the footer line |
| `knobs.reload.afterDeploy` | one of idle, now, off | `"idle"` | after new Phi code: idle = each session reloads when its turn ends, now = right away even mid-turn, off = only by hand |
| `accounts[].id` | id | absent | the account id |
| `accounts[].label` | text | absent | the name shown (absent = the id) |
| `accounts[].email` | email | absent | the login it must be signed in as |
| `accounts[].provider` | one of claude, codex | absent | which login family (absent = claude) |
| `accounts[].configDir` | path | absent | Claude Code config dir (CLAUDE_CONFIG_DIR) |
| `accounts[].dir` | path | absent | Codex home (CODEX_HOME) |
| `accounts[].disabled` | true or false | absent | true = not routed |
| `remote.transports` | a list of one of cloudflare, tailscale without repeats | `["cloudflare","tailscale"]` | the enabled phone transports in order, the first is the primary (docs/method/remote.md) |
| `remote.cloudflare.origin` | https://host | absent | the relay Worker origin; absent = cloudflare cannot start or pair |
| `remote.tailscale.socket` | absolute path | absent | the tailscale CLI socket (absent = $TAILSCALE_SOCKET, else ~/.local/share/tailscaled/sock) |
| `remote.tailscale.owner` | login | absent | the Tailscale login trusted without the token (absent = the Self user) |
| `remote.theme.light` | theme name | `"glass-light"` | the theme Auto uses on a light device (plugins/remote/web/themes/*.ottytheme) |
| `remote.theme.dark` | theme name | `"glass-dark"` | the theme Auto uses on a dark device |
| `sleep.on` | true or false | `false` | true = a session unused for a while ends its process, stays in the list, and wakes when needed (docs/architecture.md) |
| `sleep.minutes` | a whole number 5-1440 | `30` | unused for this long, a session may sleep |
| `sleep.only` | a list of session name or id without repeats | `[]` | only these may sleep (empty = every session) |
| `sessions.perFolder` | a whole number 0-100 | `0` | sessions a folder may have before a new one there is refused (0 = no limit); subagents do not count |
| `density` | one of concise, verbose | `"verbose"` | the chat on all devices: concise = the steps between two texts are one line, verbose = every step with its output |
| `lightHistory` | true or false | `false` | true = a Pi the hub starts keeps the long texts of its session on disk and reads them when asked (plugins/core/light-history.ts) |
| `lightHistoryOnly` | a list of session name or id without repeats | `[]` | these have light history from their next start, also while lightHistory is false |
| `inspector.cron.running` | true or false | `true` | show running cron jobs in the inspector |
| `inspector.cron.finished` | true or false | `false` | show finished cron jobs in the inspector |
| `inspector.tabs[].name` | text | absent | the tab name shown in the picker |
| `inspector.tabs[].icon` | icon name | absent | the tab icon (info, folder, list, bolt, star, bell, doc, check) |
| `inspector.tabs[].sections` | a list of section key | absent | the sections shown, in order |
| `release.packages[].name` | folder name | absent | the folder in the release (~/.phi/live/<name>) |
| `release.packages[].repo` | git url | absent | the package's git repo; its main is released with the base |
| `release.comparePackage` | true or false | `true` | after each release, download GitHub's package of the same tree and compare it with the Mac's own build (scripts/release-compare.mjs) |
| `release.follow` | one of main, live | `"main"` | what this Mac runs: main = every merge, live = only published versions (scripts/publish.mjs) |
| `release.publishers` | a list of session name without repeats | `[]` | the sessions that may publish a version (empty = none) |
| `release.pairCheck` | a list of text | `[]` | the command that tests a phi version together with the live add-on; it gets the version's folder as its last argument (scripts/pair-check.mjs; empty = off) |
| `release.alerts.on` | true or false | `false` | phi tells you when a release or its nightly goes wrong (plugins/remote/hub/release-alerts.ts) |
| `release.alerts.session` | session name or id | `""` | the session that is told; empty, or not running = the phones |
| `release.loadPerCpu` | a number 0.5-20 | `2` | no flip, and the watch does not judge, while the 1-min load average is over this x the CPU count |
<!-- /config-table -->

Light history pays only on very long chats. Memory saved at rest, 2 min after a start (2027-01-01, one run each): chat of 195 MB, 410 -> 249 MB; 109 MB, about 280 -> 200 MB; 9.5 MB, nothing.
Use it for a chat well over 100 MB (`lightHistoryOnly`); for the rest `sleep` does more: a sleeping session uses no memory.
