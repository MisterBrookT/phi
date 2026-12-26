# Phi data model

**Principle:** hand-edited operational config lives in `~/.phi/config.json`; shared UI overrides are separate. Everything code writes -> SQLite: `~/.phi/phi.db` (core, `plugins/core/phidb.ts`: `kv`, `log`, `usage`), `~/.phi/history.db`, and the personal repo's `foryou.db`. Exceptions: plain-text logs, about-me `.md`, the hand-edited 4u round prompt, and secret files (`~/.pi/agent/phi-remote/token`, `relay-key`). No new state files, no `.bak` copies. Checked by `phi-personal:tests/core/flow-data-principle.test.mjs` and `tests/flow-one-owner.test.mjs` (one writer per file).

UI overrides live under `~/.phi/config/`: `settings.json` holds `theme.light` and `theme.dark`; `inspector.json` holds `tabs` and `cron`; `sidebar.json` holds the default `layout` ID. Per-device choices stay on the device. Missing keys inherit legacy `config.json` UI values, then shipped defaults. Operational settings and secrets stay where they were. Settings > Inspector saves to `inspector.json`, atomically updating a symlink's target when linked. Invalid config names the file and keeps the last valid values in a running process.

Put `.ottytheme` overrides in `~/.phi/config/themes/`, named by slug. An existing slug inherits its shipped theme; new slugs use the theme defaults. Open pages refresh shared theme and sidebar settings without reloading.


Loading is strict: a wrong value, an unknown key inside a known one or unreadable JSON is refused, naming the key. An unknown key at the top level, in `knobs` or in `models` may belong to a plugin that is not installed: it is kept, has no effect, and the hub logs it; a plugin adds its keys through `plugins/<name>/config.ts`. The table is printed from the schema by `node scripts/config-docs.mjs`; `tests/core/config-schema.test.mjs` fails when it is stale.

<!-- config-table -->
| key | value | default | what |
|---|---|---|---|
| `knobs.health.evening.from` | HH:MM | `"18:00"` | the evening starts (an hourly wrap-up note from here) |
| `knobs.health.evening.until` | HH:MM | `"07:00"` | the evening ends (may be after midnight) |
| `knobs.health.days` | a list of one of Sun, Mon, Tue, Wed, Thu, Fri, Sat without repeats | `["Mon","Tue","Wed","Thu","Fri"]` | which evenings count (a night belongs to the evening it starts) |
| `knobs.ui.aboveInput` | a list of one of talk, waits, health, jobs without repeats | `["waits","jobs"]` | shown in the row above the input, where Thinking shows |
| `knobs.ui.footer` | a list of one of talk, waits, health, jobs without repeats | `["talk","health"]` | shown on the footer line |
| `knobs.page.v2` | true or false | `false` | the new page (terminal tabs, docs/page-plugins.md) at / for a device that has not chosen; each device can switch in Settings > This device |
| `knobs.reload.afterDeploy` | one of idle, now, off | `"idle"` | after new Phi code: idle = each session reloads when its turn ends, now = right away even mid-turn, off = only by hand |
| `knobs.dev.repos[].name` | name | absent | the short name shown (and /health <name>) |
| `knobs.dev.repos[].slug` | owner/repo | absent | the GitHub repo |
| `knobs.dev.issueRepo` | owner/repo | absent | the repo the nightly's failure issues go to; unset = no issues (use a private repo: they carry test logs) |
| `knobs.jobs.warnGB` | a number 0.1-1024 | `4` | a job whose process tree uses more memory (RSS) than this warns its session once |
| `knobs.jobs.killGB` | a number 0.1-1024 | `8` | a job whose process tree uses more memory (RSS) than this is killed; its end message says why |
| `knobs.jobs.maxProcs` | a whole number 2-10000 | `64` | a job whose process tree has more processes than this is killed (warned at 80%); its end message says why |
| `knobs.jobs.heavySlots` | a whole number 1-64 | `2` | heavy commands (installs, test suites, browser runs) running at once across the Mac, jobs and bash alike; more wait for a slot |
| `knobs.jobs.everySeconds` | a whole number 1-3600 | `10` | how often a running job's memory is read |
| `knobs.session.folderExceptions[].cwd` | path | absent | the folder (~ allowed) |
| `knobs.session.folderExceptions[].lead` | name | absent | the lead session's name |
| `knobs.subagents.thinking` | one of same, off, minimal, low, medium, high, xhigh | `"low"` | worker and scout subagents' thinking level when their models.yaml entry has no :thinking; same = the parent's |
| `knobs.subagents.closeAfterSeconds` | a whole number 0-86400 | `60` | a finished subagent row leaves the rows this long after it finished |
| `knobs.update.reload` | one of now, idle, off | `"idle"` | when an open session takes a new pi-x: "now" stops a turn, reloads and continues it; "idle" waits until nothing runs; "off" only by hand |
| `knobs.update.follow` | true or false | `false` | install every new commit of main by itself (scripts/follow.mjs); off = by hand with scripts/update.mjs |
| `models.main` | {provider, family, version} | `{"provider":"phi-anthropic","family":"opus","version":"newest"}` | the model for main: provider = the Pi provider that serves it; family = the model family (opus, sonnet, haiku, sol, luna, ...); version = "newest" = the highest version of the family in Pi's catalog, or one model id |
| `models.fallback` | {provider, family, version} | `{"provider":"phi-codex","family":"sol","version":"newest"}` | the model for fallback: provider = the Pi provider that serves it; family = the model family (opus, sonnet, haiku, sol, luna, ...); version = "newest" = the highest version of the family in Pi's catalog, or one model id |
| `models.4u-round` | {provider, family, version} | `{"provider":"phi-codex","family":"luna","version":"newest"}` | the model for 4u-round: provider = the Pi provider that serves it; family = the model family (opus, sonnet, haiku, sol, luna, ...); version = "newest" = the highest version of the family in Pi's catalog, or one model id |
| `models.helper-fallback` | {provider, family, version} | `{"provider":"phi-anthropic","family":"haiku","version":"newest"}` | the model for helper-fallback: provider = the Pi provider that serves it; family = the model family (opus, sonnet, haiku, sol, luna, ...); version = "newest" = the highest version of the family in Pi's catalog, or one model id |
| `models.search` | {provider, family, version} | `{"provider":"phi-codex","family":"sol","version":"newest"}` | the model for search: provider = the Pi provider that serves it; family = the model family (opus, sonnet, haiku, sol, luna, ...); version = "newest" = the highest version of the family in Pi's catalog, or one model id |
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
| `inspector.cron.running` | true or false | `true` | show running cron jobs in the inspector |
| `inspector.cron.finished` | true or false | `false` | show finished cron jobs in the inspector |
| `inspector.tabs[].name` | text | absent | the tab name shown in the picker |
| `inspector.tabs[].icon` | icon name | absent | the tab icon (info, folder, list, bolt, star, bell, doc, check) |
| `inspector.tabs[].sections` | a list of section key | absent | the sections shown, in order |
| `release.packages[].name` | folder name | absent | the folder in the release (~/.phi/live/<name>) |
| `release.packages[].repo` | git url | absent | the package's git repo; its main is released with the base |
| `release.comparePackage` | true or false | `true` | after each release, download GitHub's package of the same tree and compare it with the Mac's own build (scripts/release-compare.mjs) |
| `release.loadPerCpu` | a number 0.5-20 | `2` | no flip, and the watch does not judge, while the 1-min load average is over this x the CPU count |
| `routing.provider.switch_when_locked_out` | true or false | `false` | a model brook picked locks its provider; true = move to the next provider when all its accounts are out |
| `routing.account.keep_while_working` | true or false | `true` | a session keeps its account (prompt cache) |
| `routing.account.spread_new_session` | true or false | `true` | new sessions spread across accounts |
| `routing.account.spread_new_subagent` | true or false | `true` | parallel subagents spread across accounts |
| `routing.account.next_on_limit` | true or false | `true` | a limited account moves to the next one |
| `routing.account.skip_below_percent` | a number 0-100 | `5` | an account with less quota left than this is skipped |
| `routing.account.prefer_first` | a list of account id without repeats | `[]` | account ids tried before the others of their provider (in this order), above stickiness and spread |
| `routing.account.prefer_last` | a list of account id without repeats | `[]` | account ids tried after the others of their provider, only when nothing else is usable |
| `agents.workflows` | true or false | `false` | workflows on: /run, the run tool and the palette's Run workflow start runs in the hub |
| `foryou.me` | name | `"brook"` | brook's name as his chats show it |
| `foryou.meAliases` | a list of name without repeats | `[]` | the user's other sender names |
| `foryou.intervalSec` | a whole number 60-86400 | `600` | seconds between 4u rounds |
| `foryou.wechatWorkGroups` | a list of text without repeats | `[]` | WeChat groups 4u reads (others are muted) |
| `foryou.sources[].kind` | one of feishu, feishu-all, feishu-meeting, dingtalk, dingtalk-all, wechat, wechat-all, gmail, docs-comments, command | absent | the source adapter |
| `foryou.sources[].id` | id | absent | the chat or source id |
| `foryou.sources[].name` | text | absent | the name shown |
| `foryou.sources[].project` | path | absent | a project folder for its items |
| `foryou.sources[].host` | host | absent | the Feishu tenant host for links (feishu-meeting) |
| `foryou.sources[].profile` | profile | absent | the lark-cli profile |
| `foryou.sources[].chat` | one of group, private | absent | the chat type |
| `foryou.sources[].me` | name | absent | brook's name in this source |
| `foryou.sources[].days` | a whole number 1-30 | absent | days to look back |
| `foryou.sources[].max` | a whole number 1-1000 | absent | chats to read at most |
| `foryou.sources[].exclude` | a list of text | absent | chats to skip |
| `foryou.sources[].always` | true or false | absent | every message is for brook (no filter) |
| `foryou.sources[].command` | command | absent | the command a command source runs |
| `foryou.sources[].file` | path | absent | the file a docs-comments or WeChat source reads (WeChat: msgsync's msg.db, default ~/data/msg/msg.db) |
| `foryou.sources[].query` | query | absent | the Gmail search |
| `foryou.sources[].account` | account | absent | the mail account (required for a gmail source) |
| `foryou.sources[].root` | path | absent | the source's root folder |
<!-- /config-table -->
