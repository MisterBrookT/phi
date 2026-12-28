# Mac app

brook 12-09: a phi app on the Mac, to replace Otty over time. Option A: a native window around the hub page.

## Shape

- `apps/phi-mac/`: Tauri 2, one Rust file (`main.rs`). It opens `http://127.0.0.1:8787/#token=<token>` in a native window.
- Native extras (what a page cannot do):
  - Dock badge: the number of sessions that need brook (`asks` or `card` in the hub's `/api/sessions`), polled every 5 s.
  - Global key **Ctrl+Option+P**: show Phi, or hide it when it is in front.
  - Closing the window keeps Phi in the dock (badge stays live); clicking the dock icon brings it back; Cmd+Q quits.
  - An explicit menu that leaves the page's keys to the page (⌘W closes a tab, not the window); `no_menu_key_is_a_page_key` in `apps/phi-mac/src/main.rs` checks it.
- Glass look: the window is transparent over macOS Liquid Glass (`glass()` in `main.rs`, as Otty's glass themes; needs Tauri's `macos-private-api`). No system title bar (overlay style, title hidden, traffic lights at 8,9 over the sidebar, like Otty): the page draws the session name (or the open tabs) in its own top line, and that line is a drag region (`data-tauri-drag-region`, allowed by `capabilities/window-drag.json`). An initialization script adds `<html class="is-mac-app">`; only then, on wide screens, the page background is transparent and the sidebar's buttons start after the traffic lights. The rest of the look is every wide page's (below). The phone is unchanged (`tests/remote/web/flow-mac-glass.test.mjs`).
- The UI is the phone page; the hub serves it. The app's own part is the saved window size and position.
- Headless mode: `phi-mac --run <cmd> [args]` (checked before Tauri starts) spawns the command as a child, forwards SIGTERM/INT/HUP and exits with its code; no window, no Dock icon. launchd runs the 4u daemon and msgsync through it, so they read WeChat/DingTalk data under Phi's Full Disk Access.
- Build and install: `apps/phi-mac/build.sh --install`. It signs with "TapTalk Dev" as `dev.brook.phi`, never ad hoc, and `check-sign.sh` fails on an ad hoc signature or a changed leaf certificate (a new signature drops Full Disk Access; docs/decisions.md 12-11). `install.py` then waits until Phi quits, swaps the apps in one step, and boots out and bootstraps every loaded LaunchAgent that runs Phi.app (4u, msgsync): launchd pins the code requirement of the app it first started and kills the new one otherwise.
- Why Tauri: the Mac's WebKit (same engine as iPhone and iPad, so the tested layouts hold), ~6 MB, tray, hotkeys, notifications and updates built in. Electron would ship a second Chromium for one page.

## Wide look

The Mac app, the iPad and a browser wider than 760 px have one look: the sidebar and inspector in the theme's `[sidebar].background` tint, the chat as a card, the session name in the top strip, Otty's sizes (measured 12-11). Page CSS: `core/css/11-layout-wide.ts`, with the `--otty-*` and `--mac-*` variables from the theme's `[mac-app]` section (`docs/themes.md`); locked by `tests/remote/web/flow-wide-one-look.test.mjs`.

- One top line: sidebar icons, title or tabs, and the inspector's picker stand in one line of `--top-h` (`core/css/11-layout-wide.ts`, nowhere else: 32 px, 44 px for a finger); its middle is where the Mac app's lights are. The three columns start at one height under it. Open tabs take the title's place, the first with the session's name. Test: `tests/remote/web/flow-top-line.test.mjs`.
- With a mouse the small icons (gear, +, a tab's x) show only while it is over their column or tab, or the keyboard is there; nothing moves. Marks that say something, and everything on touch, always show.
- Behind the panels the Mac app has the desktop; elsewhere the page paints a still gradient of the theme's colours (`BACKGROUNDS` in `core/css/00-theme.ts`), with no blur. Settings > Appearance > Background picks Soft colours (the default, `WIDE_BACKGROUND`) or Quiet for this device (localStorage `phiBackground`); the row is there only where a background is painted.
- With a finger each target takes a tap over 44 px: its tap area grows, not the drawn thing, and rows stand further apart.
- In the iPad's and iPhone's Home Screen app the page starts right below the status bar. An icon added before 2026-12-28 keeps the older style, where the page lies under the status bar and iPadOS 26 blurs its top: there everything starts 40 px lower (`--edge-band`, `core/css/01-base.ts`). Adding the icon again ends that.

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
