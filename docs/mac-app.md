# Mac app

brook 12-09: a phi app on the Mac, to replace Otty over time. Option A: a native window around the hub page.

## Shape

- `apps/phi-mac/`: Tauri 2, one Rust file. It opens `http://127.0.0.1:8787/#token=<token>` in a native window.
- Native extras (what a page cannot do):
  - Dock badge: the number of sessions that need brook (`asks` or `card` in the hub's `/api/sessions`), polled every 5 s.
  - Global key **Ctrl+Option+P**: show Phi, or hide it when it is in front.
  - Closing the window keeps Phi in the dock (badge stays live); clicking the dock icon brings it back; Cmd+Q quits.
  - An explicit menu that leaves the page's keys to the page (⌘W closes a tab, not the window); `no_menu_key_is_a_page_key` in `apps/phi-mac/src/main.rs` checks it.
- Glass look: the window is transparent with macOS vibrancy (Otty's `vibrancy-regular`: the sidebar material, kept live when Phi is not in front; needs Tauri's `macos-private-api`). No system title bar (overlay style, title hidden, traffic lights at 8,9 over the sidebar, like Otty): both pages draw the session name centred in their own 33 px top strip, and their top strips are drag regions (`data-tauri-drag-region`, allowed by `capabilities/window-drag.json`). An initialization script adds `<html class="is-mac-app">`; only then, on wide screens, the page CSS (`core/css/11-layout-wide.ts`) makes the page background transparent, gives the sidebar and inspector the theme's `[sidebar].background` tint (translucent), and floats the chat as a card (radius, shadow, margin). The values are the theme's `[mac-app]` section (`docs/themes.md`). The phone and a browser tab look unchanged (`tests/remote/web/flow-mac-glass.test.mjs`).
- Hidden recycle (`plugins/remote/web/page-recycle.ts`, `page_recycle` in `main.rs`): the web view's WebContent process grows over hours (~130 MB fresh, 1.6 GB after 32 h), and a page reload keeps the same process. Once the window has been hidden 10 min straight (`localStorage.phiRecycleMin` to change), and not while brook is typing or a send is in flight, the page saves its place in `localStorage.phiRecycled` (URL with the open tab, chat scroll anchor, terminal scroll; the draft is already in `phiDrafts`, the session in `phiRemoteSession`) and the app replaces the hidden window with a new hidden one at the same URL: a new WebContent process. Off per Mac: Settings > Mac > Refresh when hidden (`localStorage.phiRecycle="off"`). Only the top page in the Mac app asks; the app refuses while the window is visible or for a URL outside the hub. The window-state plugin no longer restores visibility, so a recycled window stays hidden.
- The UI is the phone page; the hub serves it. The app holds no UI and no state of its own.
- Headless mode: `phi-mac --run <cmd> [args]` (checked before Tauri starts) spawns the command as a child, forwards SIGTERM/INT/HUP and exits with its code; no window, no Dock icon. launchd runs the 4u daemon and msgsync through it, so they read WeChat/DingTalk data under Phi's Full Disk Access.
- Build and install: `apps/phi-mac/build.sh --install`. It signs with "TapTalk Dev" as `dev.brook.phi`, never ad hoc, and `check-sign.sh` fails on an ad hoc signature or a changed leaf certificate (a new signature drops Full Disk Access; docs/decisions.md 12-11).
- Why Tauri: the Mac's WebKit (same engine as iPhone and iPad, so the tested layouts hold), ~6 MB, tray, hotkeys, notifications and updates built in. Electron would ship a second Chromium for one page.

## Mac look

Otty's values, measured 12-11. Page CSS: the `--otty-*` variables in `core/css/11-layout-wide.ts`, applied only under `.is-mac-app` on wide screens; locked by `tests/remote/web/flow-mac-otty-metrics.test.mjs`.

The values live in those variables and the test; Otty's sources were its config, theme and a 2x screenshot.

## Rules

- Extreme simplicity: a feature goes in the hub page first; the app only adds what a web page cannot do (dock, global hotkey, native notifications).

## Otty ideas

Taken:
- "Needs you" on the dock: the badge counts sessions with an open question or a 4u card (the page's needs mark).
- A global show/hide key.
- Session state in the sidebar: the page already draws it (spinner = working, hand = needs you, nothing = idle).
- Never stealing focus: the app only comes forward on the key or a dock click.

Not taken: Otty's terminal (panes with raw shells) and its pane CLI. Agents already drive sessions through the hub; Otty stays for raw shells.
