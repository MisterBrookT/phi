# Page plugins

The new phone and Mac page (brook 12-12, `plugins/remote/web/term/`) is a frame with slots. It ships behind the "New page"
switch, off by default; today's page (`core/`, `features/`) is unchanged until switch-over.

## Core: the frame

Window, tabs (sidebar list), split, login, phone link (direct socket or the encrypted relay). It names no tab
kind: it asks the registered kinds for their tabs at boot and gives each tab an empty pane.

Look: Otty's Glass Dark, values from `glass-dark.ottytheme` and measured on Otty's own window (`docs/otty-design.md`): the tab's
name centred in the window's top strip, plain-name sidebar rows (an icon only for a web or file tab, a spinner while busy),
By Project / By Date groups with workers nested under their parent session (the hub's `parent`), Monaco 20 on the Mac in
Otty's 12 x 27 cells on a transparent grid, the 188 px details panel's tab as a dropdown. Icons are Lucide
(`plugins/remote/web/core/js/01b-lucide.ts`, shared by both pages). In Phi.app the page is see-through over the window's vibrancy.

## Slots

| Slot | Register with | Gives |
|---|---|---|
| Tab kind | `tabKind({...})` (`term/script/01-core.ts`) | `id`, `label`, `devices?` (`iphone`, `ipad`, `mac`; absent = all), `list()` its saved tabs, `open(opts)` a new one, `mount(info, el)` draws it and returns `{focus, resize, dispose, close}`, `rows?()` extra sidebar rows, `plus?` a label that puts it in the sidebar's + menu |
| Sidebar section | `sideSet` rows from a kind's `rows()` | rows next to the tabs |
| Inspector tab | `hooks.on('detailsViews', () => [{id, name, render(tabId)}])` (`term/script/06-details.ts`) | a tab in the details panel |
| Sidebar config | `sideConfigAdd({...})` (`core/js/07-side-model.ts`, both pages) | how the sidebar's rows nest and what they show; see below |

How a kind saves is its own: terminal tabs live in the terminal host (`plugins/remote/hub/term-host.ts`, scrollback replayed
on reload); chat tabs are a list in the page layout (`/api/term/ui`, key `chats`).

## Sidebar config

Both pages draw their sidebar from one model, `sideModel(items, config, {collapsed, board})` in `core/js/07-side-model.ts`
(brook 12-13): it returns header rows and session rows; each page only draws them. The board (`GET /api/groups`, event
`groups`, `plugins/remote/hub/groups.ts`) is its data: parents (brook's drag included), roles, runs, needs-you. No todos on rows or the board: the todo bar and the
inspector's Todo section show them (brook 12-14). A session that comes back under a new id (no session file, a `/reload`)
keeps its links: same pid, or the one new session with its name and cwd (`relinkParents`; phi.db kv `session-parents`,
`session-seen`).

| Field | Meaning |
|---|---|
| `id`, `label` | the config's name; `label` shows in the new page's group menu under Sidebar |
| `pages` | `['v1']`, `['v2']` or both (absent = both) |
| `default` | used when nothing is picked (new page: `ui.side`; today's page: `localStorage.phiSide`) |
| `levels` | `[{key(item, x), header?(key, items, x), head?}]`: one header per key in first-seen order, nested level by level; a null key = no header; `header` gives a label or `{label, parts}`. `head: true`: the key is a session id and that session's row is the header (drawn once, `row.head`, a drop target; its group's rows at depth 1); rows with a null key come after every group |
| `nest` | `true` or `(item, x) => bool`: a row sits under the row of the session it names as parent, collapsible |
| `parts` | row parts in order: the page's own (`icon`, `name`, `count`, `busy`) and data parts the model fills from the board (`role`, `run` = `build: review 2/3`, `asks`), or a function `(item, x) => text` |
| `sort(a, b, x)`, `filter(item, x)` | order and keep (e.g. hide finished subagents) |

`x` is `{board, info(item), parentId(item), runs(item)}`. phi's own configs are today's look: the new page's By Project / By
Date headers with workers nested (`SIDE_PHI`, `term/script/02-model.ts`), today's page one flat list with project headers in the
Mac app (`SIDE_PHI_V1`, `core/js/08-sessions.ts`). Dragging a session row (`data-session`) onto a group header or a head row (`data-group`) sets
its parent: `POST /api/groups/parent {session, parent}` (`sideGroupDrop`).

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

A pi session opens as a terminal by default (pi's own screen); right-click offers "Open as Chat".

Two page hooks join a kind to the terminal: `termLink(uri, e)` (a plain click on a URL) and `termLinkKinds` (`[{re, open}]`, more link
patterns, e.g. file paths). The details panel's Files tab calls `openPath`.

Mac browser view: Tauri 2's child webviews (`Window::add_child`) sit behind tauri's `unstable` feature; they are the only way to put a real
WebKit view inside the window (a separate WebviewWindow cannot follow the pane or the window). The page calls `web_show` (rectangle),
`web_hide` and `web_close`; `capabilities/web-tabs.json` lets the hub page (a remote URL) call only these three. The view hides while a
menu or the settings sheet is open, since a native view always draws above the page.

## Keys

One keymap for both pages: `core/js/14-keymap.ts` (Otty's keys, docs/decisions.md 2026-12-13). The new page registers an
action for every entry (`keyRun[id]`, in `term/script/07-app.ts` and `08-keys.ts`); a plugin adds a row with `keyAdd` and
its action with `keyRun`. In a terminal tab ⌃ keys go to the terminal. A chat tab hands each key to the right page: an entry
marked `at: 'frame'` pressed inside the chat runs on the new page, one marked `at: 'chat'` pressed on the new page runs in
the chat. ⌘⇧P lists every action (`core/js/16-palette.ts`, vendored ninja-keys). Splits: ⌘D / ⌘⇧D show two tabs as panes
(`ui.split`, saved with the layout).

## How a plugin registers

Through the mechanisms that exist (docs/architecture.md): a plugin's `web.ts` exports `web` (`WebPieces`) whose pieces sit
after a named base piece. A piece placed after a `term/script/*` file joins the new page; one placed after a `core/js/*` file joins
today's page. Its `hub.ts` adds routes and relay rules (`registerHubPlugin`). Each piece has a `features.json` switch.

New here: `tabKind()` (the tab-kind slot) and `v2CssPieces`/`v2JsPieces` in `plugins/remote/web/pieces.ts` (the new page's
base list). The built-in kinds use the slot too: terminal in `term/script/04-term.ts`, chat in `features/chat-tab/`.

## The switch

- Settings > This device > New page: a cookie `phiPage=v1|v2` on that device (`features/page-switch/`).
- Unset: config `knobs.page.v2` (default false) on the Mac's page; the relay serves today's page.
- `/v1/` and `/v2/` always serve one page, on the Mac hub and the relay.
