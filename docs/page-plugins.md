# Page plugins

The new phone and Mac page (`plugins/remote/web/term/`) is a frame with slots, behind the "New page" switch, off by
default. Today's page is `core/` and `features/`.

## Core: the frame

Window, tabs (sidebar list), split, login, phone link (direct socket or the encrypted relay). It names no tab
kind: it asks the registered kinds for their tabs at boot and gives each tab an empty pane.

Look: the theme's ([themes](themes.md)), after Otty (`refer/otty/design.md`). Icons are Lucide (`plugins/remote/web/core/js/01b-lucide.ts`, shared by both pages).

## Slots

Slots: tab kinds (`tabKind`, `plugins/remote/web/term/script/01-core.ts`), sidebar rows (a kind's `rows()`), inspector tabs (hook `detailsViews`, `plugins/remote/web/term/script/06-details.ts`), sidebar configs (`sideConfigAdd`, below). Their fields are the types in those files.

How a kind saves is its own: terminal tabs live in the terminal host (`apps/phi-term-host`, Rust, built by `plugins/remote/hub/rust-bin.ts`, scrollback replayed
on reload); chat tabs are a list in the page layout (`/api/term/ui`, key `chats`).

## Sidebar config

Both pages draw their sidebar from one model, `sideModel(items, config, {collapsed, board})` in `core/js/07-side-model.ts`: it returns header rows and session rows; each page only draws them. The board (`GET /api/groups`, event
`groups`, `plugins/remote/hub/groups.ts`) is its data: parents (brook's drag included), roles, runs, needs-you. No todos on rows or the board: the todo bar and the
inspector's Todo section show them. A session that comes back under a new id (no session file, a `/reload`)
keeps its links: same pid, or the one new session with its name and cwd (`relinkParents`; phi.db kv `session-parents`,
`session-seen`).

A config's fields (`levels`, `nest`, `parts`, `sort`, `filter`, ...) are documented on `sideConfigAdd` in `plugins/remote/web/core/js/07-side-model.ts`. phi's own configs: the new page's By Project / By
Date headers with workers nested (`SIDE_PHI`, `term/script/02-model.ts`), today's page area and repository headers with
children nested (`SIDE_PHI_V1`, `core/js/08-sessions.ts`). When the board has a meta session, both pages default to Groups
(`core/js/07c-side-groups.ts`); the new page's group menu (Sidebar) switches back to phi's own list. Its rules:

- A meta session is its group, drawn once: its own row is the group's header (`head: true`), its sessions indented under it,
  each session's running subagents under that session. A meta session with no sessions is one row.
- Sessions in no group come after every group.
- The run state and "needs you" are on the row; no todo.
- A finished subagent leaves the sidebar; its results stay in the run.

Dragging a session row (`data-session`) onto a group header or a head row (`data-group`) sets its parent, kept in phi.db:
`POST /api/groups/parent {session, parent}` (`sideGroupDrop`).
Spaces (the board's `spaces`): one strip on both pages (`spaceStripHtml`, `sideSpaceEvents`); a space lists only its sessions,
a session moves through `POST /api/groups/space {session, space}` (today's page: its ⋯ menu; the new page: right-click).

## Roles tab

The model sheet's Roles tab (`core/js/27b-model-roles.ts`, today's page) edits which models each role uses. pi-x owns the
roles and their file; the hub (`plugins/remote/hub/model-roles.ts`) runs pi-x's model roles
command (`read` or `set`, its path is in that file) for a live session. No package has it: no tab. A slow answer is `{pending: run}` and the page asks for that
run again; a save cut off by the time limit is `{unsure}`, and the page reads again before it says saved or not.

## Accounts list

Settings > Accounts lists the accounts and takes one off the list; without an add-on that has accounts the section is hidden. pi-x owns them; the hub (`plugins/remote/hub/accounts.ts`)
runs pi-x's accounts command (`list` or `remove`) the same way as the Roles tab (`plugins/remote/hub/package-command.ts`). A row
shows Sign in when it carries `signIn`, whatever its state. The sign-in routes (`/api/accounts/signin*`) belong to pi-x.

## Board tab

The inspector's Board tab (today's page: section `board`, in the default tabs Info, Board, Files; the new page: the details
view `board`) shows the selected session's group as a tree: its meta session, the sessions under it, each session's runs
and their running subagents, with roles, run states, and what waits on brook first. One renderer for both pages,
`boardTree` / `boardTreeHtml` in `core/js/07b-board-tree.ts`, styled by `core/css/07-board-tree.ts`. A plain terminal tab shows
every group.

## Kinds today

| Kind | Opened by | Draws | Saves | Devices |
|---|---|---|---|---|
| terminal | ⌘T (⌃⇧T in a browser, ⌃T on iPad), +, a pi session click | ghostty-web (xterm.js with `?engine=xterm`) on a pty | term host | all |
| chat | right-click a pi session > Open as Chat | today's chat page for that session in a frame (`/v1/?session=`), wrapped, not copied | layout `chats` | all |
| web | a link clicked in a terminal (OSC 8 or plain URL; ⌘-click is the system browser) | Mac app: a Tauri child webview over the pane (`apps/phi-mac/src/web.rs`). Browser: `GET /api/web-open` picks the pin proxy (`/pin/<port>/`) for a Mac localhost link, the reader (with Open in Safari) for a site that forbids framing or a PDF, else an iframe | layout `webs` | all |
| file | a path clicked in a terminal, a file in the details panel's Files tab | the Mac's previews (`plugins/remote/preview/kinds`) through `GET /api/preview`, drawn by `pvView` (`features/file-tab/`) | layout `files` | all |

A pi session opens as a terminal by default (pi's own screen); right-click offers "Open as Chat". An image pasted into a terminal is saved on the Mac
(`POST /api/term/upload`) and its path pasted.

Two page hooks join a kind to the terminal: `termLink(uri, e)` (a plain click on a URL) and `termLinkKinds` (`[{re, open}]`, more link
patterns, e.g. file paths). The details panel's Files tab calls `openPath`.

Mac browser view: Tauri 2's child webviews (`Window::add_child`) sit behind tauri's `unstable` feature; they are the only way to put a real
WebKit view inside the window (a separate WebviewWindow cannot follow the pane or the window). The page calls `web_show` (rectangle),
`web_hide` and `web_close`; `capabilities/web-tabs.json` lets the hub page (a remote URL) call only these three. The view hides while a
menu or the settings sheet is open, since a native view always draws above the page.

## Keys

One keymap for both pages: `core/js/14-keymap.ts` (Otty's keys). The new page registers an
action for the global entries (`keyRun[id]`, in `term/script/07-app.ts` and `08-keys.ts`); a plugin adds a row with `keyAdd` and
its action with `keyRun`. In a terminal tab ⌃ keys go to the terminal, except this place's ⌃⇧ fallbacks. A chat tab hands each key to the right page: an entry
marked `at: 'frame'` pressed inside the chat runs on the new page, one marked `at: 'chat'` pressed on the new page runs in
the chat, or on the terminal in front when it has its own (page up and down, find, clear). ⌘⇧P lists the global actions of the page (`core/js/16-palette.ts`, vendored ninja-keys). Splits: ⌘D / ⌘⇧D show two tabs as panes
(`ui.split`, saved with the layout).

## How a plugin registers

Through the mechanisms that exist (docs/architecture.md): a plugin's `web.ts` exports `web` (`WebPieces`) whose pieces sit
after a named base piece. A piece placed after a `term/script/*` file joins the new page; one placed after a `core/js/*` file joins
today's page. Its `hub.ts` adds routes and relay rules (`registerHubPlugin`). Each piece has a `features.json` switch.

New here: `tabKind()` (the tab-kind slot) and `v2CssPieces`/`v2JsPieces` in `plugins/remote/web/pieces.ts` (the new page's
base list). The built-in kinds use the slot too: terminal in `term/script/04-term.ts`, chat in `features/chat-tab/`.

## Terminal view in today's page

`features/term-middle/` shows Pi's real terminal in place of the chat, on screens wider than 760 px. Per device, off by default:
Settings > This device > Terminal view (`localStorage.phiMiddle`). Off, it loads no engine and makes no terminal call. It has no list or
tabs of its own: it follows the page's open session. The engine and socket (`core/js/33-term-engine.ts`) are shared with the new page.

- One terminal per window and session, reused; the last 4 stay connected. The hub, not the page, names the Pi's pid and folder.
- The terminal host closes a view's terminal with no page connected: a shell after 10 minutes (`PHI_TERM_VIEW_MS`), one attached to a Pi after 10 s, so Otty's window gets its size back. The Pi keeps running.
- A session outside tmux cannot be shown: the view says so and offers chat. It never starts a second Pi.
- Scrolling up shows a copy of the session's history in the page (`/api/term/history`, read only) over the live terminal. tmux and
  its other clients (Otty) do not scroll. A key, or the end of the history, goes back to the live screen.
- Actions that write into the message box (snip, voice, drafts) show it under the terminal until it is sent.
- A plain click on an http or https link opens the browser (Phi.app: the default browser). Not after a drag, and not while the program in the terminal takes the mouse. ⌘-click opens it too. File paths are not links here yet.

## Terminal in the inspector

`features/term-middle/js/45-term-tab.ts`. Off until an inspector tab lists `terminal` (Settings > Inspector); then it fills that tab.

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

## Steps in the inspector

`features/steps/` moves Pi's steps (tool calls) of today's page out of the chat: one line per run, and a click opens that run in the
inspector. Off by default. It is on exactly when an inspector tab lists the section `steps` (Settings > Inspector); there is no other switch.
A run is the steps between two texts.

- Always in the chat: a question, a tool's pictures, and a failed or stopped step that the same call did not repair later in that run.
- The pane follows the newest run until a line is clicked. It shows only the open session's runs; failed steps are open.
- A step's full text loads when it is opened.
- A helper's tab and the other half of a split keep their steps in the chat.

## The title bar on a phone

Up to 760 px wide the bar is 44 px high (34 px above that) and has a `‹ Sessions` button at the left, which opens the session list like a
swipe right. The session name stays centred and is cut before the button.

## The inspector on a phone

Up to 760 px wide the inspector is a sheet from below, over 68% of what the keyboard leaves free. A tap above it, a drag down on its tabs
or a swipe right closes it. From 761 px it is the side panel. A section that needs the whole height sets `--sheet-part:1` on `body`
while it shows. A field inside the sheet lifts the sheet above the keyboard, not the chat behind it.

## Terminal in the inspector

`features/term-middle/js/45-term-tab.ts`. Off until an inspector tab lists `terminal` (Settings > Inspector); then it fills that tab.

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

## Steps in the inspector

`features/steps/` moves Pi's steps (tool calls) of today's page out of the chat: one line per run, and a click opens that run in the
inspector. Off by default. It is on exactly when an inspector tab lists the section `steps` (Settings > Inspector); there is no other switch.
A run is the steps between two texts.

- Always in the chat: a question, a tool's pictures, and a failed or stopped step that the same call did not repair later in that run.
- The pane follows the newest run until a line is clicked. It shows only the open session's runs; failed steps are open.
- A step's full text loads when it is opened.
- A helper's tab and the other half of a split keep their steps in the chat.

## The title bar on a phone

Up to 760 px wide the bar is 44 px high (34 px above that) and has a `‹ Sessions` button at the left, which opens the session list like a
swipe right. The session name stays centred and is cut before the button.

## The inspector on a phone

Up to 760 px wide the inspector is a sheet from below, over 68% of what the keyboard leaves free. A tap above it, a drag down on its tabs
or a swipe right closes it. From 761 px it is the side panel. A section that needs the whole height sets `--sheet-part:1` on `body`
while it shows. A field inside the sheet lifts the sheet above the keyboard, not the chat behind it.

## The switch

- `/` and `/v1/` serve today's page, `/v2/` the new page, for every device, on the Mac hub and the relay.
- Settings > This device > New page opens `/v2/`, or goes back to `/` (`features/page-switch/`). Nothing is saved: a bookmark or an app that opens `/` gets today's page.
- An old `phiPage` cookie and config `knobs.page.v2` have no effect.
