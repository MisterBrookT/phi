# Page plugins

phi has one page, for phone, iPad and Mac: `core/` and `features/` under `plugins/remote/web/`. `/` and `/v1/` serve it, on the Mac hub
and the relay. `/v2/`, a page of terminals until 2026-12-26, redirects to `/`.

Look: the theme's ([themes](themes.md)), after Otty (`refer/otty/design.md`). Icons are Lucide (`plugins/remote/web/core/js/01b-lucide.ts`).

## How a plugin registers

Through the mechanisms that exist (docs/architecture.md): a plugin's `web.ts` exports `web` (`WebPieces`) whose pieces sit
after a named place; an unknown name fails the build. Its `hub.ts` adds routes and relay rules (`registerHubPlugin`). Each piece
has a `features.json` switch.

### What an add-on may use

`plugins/remote/web/page-contract.json` is the whole list. Everything else on the page may change at any time.

| Field | What |
|---|---|
| `places` | where a piece can go: `style:chat`, `script:keys`, ... Each points to the file that is there now. The file's path still works as `after`, until no add-on uses it |
| `names` | functions and variables of the page script |
| `ids` | elements that are there before an add-on's pieces run |
| `classes` | style classes the page itself styles; an add-on's element that wears one looks as the page's own |
| `hooks` | names for `hooks.on`; the page calls each |
| `vars` | style variables with a value in light and in dark |

`tests/remote/web/flow-page-contract.test.mjs` checks the list on the real page. To add something: the page has it first. To take
something away: every add-on stops using it and is released, then the page drops it.

## Sidebar config

The sidebar is drawn from one model, `sideModel(items, config, {collapsed, board})` in `core/js/07-side-model.ts`: it returns header rows and session rows; the page only draws them. The board (`GET /api/groups`, event
`groups`, `plugins/remote/hub/groups.ts`) is its data: parents (brook's drag included), roles, runs, needs-you. No todos on rows or the board: the todo bar and the
inspector's Todo section show them. A session that comes back under a new id (no session file, a `/reload`)
keeps its links: same pid, or the one new session with its name and cwd (`relinkParents`; phi.db kv `session-parents`,
`session-seen`).

A config's fields (`levels`, `nest`, `parts`, `sort`, `filter`, ...) are documented on `sideConfigAdd` in `plugins/remote/web/core/js/07-side-model.ts`. phi's own config: area and repository headers with
children nested (`SIDE_PHI_V1`, `core/js/08-sessions.ts`). When the board has a meta session, the default is Groups
(`core/js/07c-side-groups.ts`). Its rules:

- A meta session is its group, drawn once: its own row is the group's header (`head: true`), its sessions indented under it,
  each session's running subagents under that session. A meta session with no sessions is one row.
- Sessions in no group come after every group.
- The run state and "needs you" are on the row; no todo.
- A finished subagent leaves the sidebar; its results stay in the run.

Dragging a session row (`data-session`) onto a group header or a head row (`data-group`) sets its parent, kept in phi.db:
`POST /api/groups/parent {session, parent}` (`sideGroupDrop`).

## Model menu

One menu (`core/js/21c-menu.ts`) wherever a model is chosen: the new chat, an open session's footer, Model in the + menu, `/model` and its key.
It lists at most 8 (`shortModels`, `core/js/27-model.ts`): Auto, the models of models.yaml's roles, Pi's scope, those used lately in this browser
(`localStorage.phiLately`), and always the chosen one. The search covers all others. An open session's menu also has its thinking levels, Model roles
and the session's actions (rewind, reload, new chat, compact).

## Model roles

The model menu's row Model roles (`core/js/27b-model-roles.ts`) edits which models each role uses. pi-x owns the
roles and their file; the hub (`plugins/remote/hub/model-roles.ts`) runs pi-x's model roles
command (`read` or `set`, its path is in that file) for a live session. No package has it: no row. `GET /api/model-roles` also gives the roles' models for the menu's short list. A slow answer is `{pending: run}` and the page asks for that
run again; a save cut off by the time limit is `{unsure}`, and the page reads again before it says saved or not.

## Accounts list

One component (`plugins/remote/web/features/settings/js/26-accounts.ts`) draws the accounts in Settings > Accounts and in the panel (`showAccounts()`: a popover, on the iPhone a sheet); without an add-on that has accounts the section is hidden.
The panel opens from the line at the bottom of the sidebar (one entry per provider; amber when an account needs a sign-in or its login ends soon), and from a notice whose view is `accounts`.
The hub answers for them (`plugins/remote/hub/accounts.ts`). phi has their rows, words, sign-in, adding and removing. For Claude, Codex and Google it needs what pi-x's accounts command says (`facts`, and `check` after a sign-in; run like the model roles, `plugins/remote/hub/package-command.ts`). While the installed pi-x has no `facts`, all three stay pi-x's (`list`, `add`, `remove` and its sign-in routes). Only pi-x renews a login and makes requests with it. The page writes the times, in the device's zone. A row shows Sign in only when `act` is true; a login that ends soon has Sign in again in its details. Add account takes a provider and a name, then starts the same sign-in.

The sign-in runs on the Mac: the provider's own login command in `signin-<id>` on the hub's tmux (`plugins/remote/hub/account-signin.ts`; `/api/accounts/signin*`). The page asks for its `step` every 2 s while it shows, and at once when he comes back from Safari. For a reload it keeps the account's id and that the provider's page was opened (`localStorage.phiSignin`), never a pasted code.

## Board tab

The inspector's Board tab (section `board`, in the default tabs Info, Board, Files) shows the selected session's group as a tree: its meta session, the sessions under it, each session's runs
and their running subagents, with roles, run states, and what waits on brook first. Its renderer is
`boardTree` / `boardTreeHtml` in `core/js/07b-board-tree.ts`, styled by `core/css/07-board-tree.ts`.

## Keys

One keymap: `core/js/14-keymap.ts` (Otty's keys). A plugin adds a row with `keyAdd` and its action with `keyRun`. In a terminal ⌃ keys go
to the terminal. ⌘⇧P lists the global actions (`core/js/16-palette.ts`, vendored ninja-keys).

## Terminal view

`features/term-middle/` shows Pi's real terminal in place of the chat, on screens wider than 760 px. Per device, off by default:
Settings > This device > Terminal view (`localStorage.phiMiddle`). Off, it loads no engine and makes no terminal call. It has no list or
tabs of its own: it follows the page's open session. The engine and socket (`core/js/33-term-engine.ts`) are shared with the inspector's terminal.

- One terminal per window and session, reused; the last 4 stay connected. The hub, not the page, names the Pi's pid and folder.
- The terminal host closes a view's terminal with no page connected: a shell after 10 minutes (`PHI_TERM_VIEW_MS`), one attached to a Pi after 10 s, so Otty's window gets its size back. The Pi keeps running.
- A session outside tmux cannot be shown: the view says so and offers chat. It never starts a second Pi.
- Scrolling up shows a copy of the session's history in the page (`/api/term/history`, read only) over the live terminal. tmux and
  its other clients (Otty) do not scroll. A key, or the end of the history, goes back to the live screen.
- Actions that write into the message box (snip, voice, drafts) show it under the terminal until it is sent.
- A plain click on an http or https link opens the browser (Phi.app: the default browser). Not after a drag, and not while the program in the terminal takes the mouse. ⌘-click opens it too. File paths are not links here yet.

## Inspector tabs

The tabs are `inspector.tabs` (`~/.phi/config/inspector.json`), the same on every device. Page: `features/workspace/js/36b-inspector.ts`.

- **+** (beside the picker on the Mac, at the end of the tab row on iPhone and iPad) lists the registered sections without a tab of their own.
  A tap adds one as its own tab and shows it; it never goes into Info. x in the picker's menu, or holding a tab on touch, closes it. Info stays.
- Names, moves and several sections in one tab: Settings > Inspector.
- A change is one action (`plugins/remote/api/inspector-tabs.ts`: add, remove, rename, move, section) to `POST /api/inspector`. The hub
  applies it to the saved list and sends the event `inspector`; every open page redraws. A whole list, as pages before 2026-12-27 sent, is refused.
- A plugin adds a section with `inspSection(key, label, id, el, icon)`; `icon` is a Lucide name from `01b-lucide.ts`.
- `inspAddTab(key)` shows a section's own tab from anywhere on the page, and makes it first when there is none.

## Browser tab

`features/web-pane/js/19-web-pane.ts`; the address field's rules are in `features/web-pane/address.ts`. A tapped link, or **+** and Browser, opens it beside Chat. It follows the tab rules of files (`ws.open`, `ws.keep`).

- **Mac pages:** only a port a session posted in the last day, or one Phi opened. Typing another port opens nothing: "Not open yet".
- **Back and forward:** only for a Mac page shown through the relay, where Phi can read the address. They walk the addresses seen in the tab and load each again, so what a page keeps only in memory is lost. Another site, and localhost in the Mac app, hide where he went: no back or forward, and the address stays the one opened, grey once he went on.
- `webInside(d)` is the one place that looks into a frame.
- A site that refuses framing opens in Safari or the default browser. Phi does not proxy it.
- The four tabs shown last keep their page; an older one loads again.

## Terminal in the inspector

`features/term-middle/js/45-term-tab.ts`. Off until an inspector tab lists `terminal` (the inspector's +); then it fills that tab.

- It shows this session's Pi, or a shell in the session's folder. The choice is kept per device (`localStorage.phiTermPick`).
- A session has one shell, the same on every page and device. Unwatched for 10 minutes it closes, unless something runs in it.
- It hides tmux's status bar, in this tab only. The host reads the bar's rows and place with each open; when they are not known the bar
  stays. tmux's own prompts and messages use that row, so they are hidden too.
- With the keyboard open on a phone, the keys sit on the keyboard and the terminal takes the smaller height.
- A terminal that does not open within 15 s says why, with "Try again" (also in the middle of the page). The reason goes to the
  console and, over the relay, to the phone's link log (`~/.phi/phone-link.log`).
- While the middle of the page shows this session's Pi, the tab says so and does not open it a second time.
- It has its own width (`localStorage.phiTermW`) and can be dragged wider than the other tabs. Phones get a row of keys (Esc, Tab, Ctrl, arrows).
- Its text is 14 px on every screen: the starting width, 600 px, holds 66 columns. A terminal that is not shown does not draw.
- "Open terminal" is offered where the page refuses a command that needs Pi's terminal, and while an extension's dialog is open in Pi
  (`dialog` in the session's snapshot). Without the tab neither is shown.

## Density and the Steps tab

Settings > Appearance > Density (also in the command palette) alone decides what the chat draws. It is one value for all devices,
`density` in `config/settings.json`; open pages follow it at once.

Both styles show the same content. A step is a call or Pi's thinking.

- `verbose`, the default, looks like Pi's terminal: every step in place, a thought in italics, a call with its output. The row under the
  chat says "Working", as Pi does.
- `concise` looks like Pi's Roam: the steps between two texts are one line, there from the turn's start. It says the newest step while Pi
  works, then what was done and the time. There is no other sign of work. A click opens the run in the inspector's Steps tab, where each step
  is closed until it is clicked; a second click on the line lets go of it.
- A wait says its cause (a retry, a rate limit, a compaction, a dialog in the terminal): in the line, or in verbose in the row. Pi does not tell an
  extension which try it is or how long it waits.
- A call whose result never came (its Pi was reloaded or crashed) stops counting once the session is idle or something came after it.
  `concise` says "interrupted", `verbose` shows the call line alone.
- Always in the chat: questions and a tool's pictures. In `concise` a failure that the same call did not repair later in the same turn
  is one red line; a repaired one is a grey count on the run's line.
- It holds in every pane: the open chat, the other half of a split and a helper's tab.
- The lists carry the first 240 characters of a thought; the whole text is read when it is opened (Ctrl+O, or the step in the tab).

The Steps tab follows the newest run until a line is clicked. Code: `features/steps/`, `hub/settings-routes.ts`, `session/live-turn.ts`.

The chat is one list of blocks (message, text, run of steps, failure, question, picture, card, wait), made by `web/core/chat-blocks.ts`
without knowing the style. `web/core/chat-styles.ts` is the table of the styles: how each shows a block. A new style is one more entry there
and one more value in `plugins/core/config-schema.ts`. Edges, insets, radius, gaps and the colours of a pressed line are tokens in
`web/core/css/04-blocks.ts`; no block has its own.

## The title bar on a phone

Up to 760 px wide the bar is 44 px high (34 px above that) and has a `‹ Sessions` button at the left, which opens the session list like a
swipe right. The session name stays centred and is cut before the button.

## The inspector on a phone

Up to 760 px wide the inspector is a sheet from below, over 68% of what the keyboard leaves free. A tap above it, a drag down on its tabs
or a swipe right closes it. From 761 px it is the side panel. A section that needs the whole height sets `--sheet-part:1` on `body`
while it shows. A field inside the sheet lifts the sheet above the keyboard, not the chat behind it.
