# Otty sidebar and details panel: design spec

Source of truth for copying Otty's tabs panel (left sidebar) and details panel (right) into Phi's web page.
Every value is tagged: **[doc]** from docs.otty.sh, **[theme]** from `~/.config/otty/themes/glass-dark.ottytheme`, **[config]** from `~/.config/otty/config.toml`, **[bundle]** from `/Applications/Otty.app/Contents/Resources`, **[unknown]** not published and not measurable.

## Phi selectable styles

Phi ships three styles, each with the visual contract below; a user's own `.ottytheme` files add more ([themes](themes.md)).

| Style | Contract |
|---|---|
| **Glass Light** | The light counterpart to Glass Dark: Otty-like translucent window and side panels, quiet light surfaces, centered smaller tab name, and controls aligned with the traffic lights. |
| **Glass Dark** | The Otty reference style: dark translucent window and side panels, centered smaller tab name, and controls aligned with the traffic lights. It has **no chat card**; chat remains flush with the window surface. |
| **Floating Card** | The card treatment: light paper-like window with chat in a distinct rounded floating card, subtle border and shadow, centered smaller tab name, and controls aligned with the traffic lights. |

Style invariants:

- The title/tab name is smaller than the surrounding Otty chrome and centered in the title bar.
- Sidebar and title controls share the traffic-light alignment on the Mac layout.
- Glass Dark never adds a chat card; only Floating Card uses the distinct card treatment.

## Measured (12-13)

From `~/.phi/otty-ref/otty-beautiful.png` (brook's 1747x891 window, 2x) and Otty's own settings window
(`~/.phi/otty-ref/otty-settings.html`, rendered headless; values in `~/.phi/otty-ref/otty-settings-values.md`):

| Thing | Value |
|---|---|
| Title bar | 33 pt strip, no system bar; the tab name centred (13 px 500 `#DCE0EA`); traffic lights at 8,9 over the sidebar |
| Sidebar rows | 36 pt high, 38 apart, text 18 pt from the window edge, plain name; active `#FFF` 500; spinner 13 pt at the right |
| Group headers | 12 px 600 `#8E95A8`, 21 pt high, text in line with the names |
| Details panel | tab strip collapsed to "Info ⌄" (188 pt); text 17 pt in; headers 13 px 600 `#C9CEDB`; cwd Monaco 11.5 px `#F7F8FF`; actions 13 px 500 accent, 28 pt apart; key/value 12 px secondary; process rows 22 pt, 8 pt accent dot |
| Terminal | Monaco 20, cells 12 x 27 pt, grid transparent; 8 pt container padding |
| Settings window | 212 px nav column (34 px items, radius 9), content 28 px in, H1 22 px 500, cards `#262628` radius 12, rows 44 px, label 12 px, toggle 38x22 |

## Window layout

| Item | Value | Source |
|---|---|---|
| Layout | `window-layout = sidebar-left` (default; also `tabs-top`, `tabs-bottom`) | doc reference/configuration; brook's config has it reset to default |
| Sidebar width | `sidebar-width = 187` px (Otty default 240, 220 on macOS). Dragging the sidebar edge writes it back | [config], doc |
| Details panel width | `details-panel-width = 188` pt (default 220). Dragging the panel's left edge writes it back | [config], doc |
| Sidebar visible on start | `sidebar-visible = true` | doc |
| Auto hide | `auto-hide-tabs-panel = default \| always \| auto` (auto: hidden with 1 tab, shown with 2+). Per window | doc |
| Toggle shortcuts | sidebar `cmd+shift+l`, details `cmd+shift+i` (brook's binds; Otty default for details is cmd+shift+r) | [config], doc |
| Details panel docks | Right side, mirrors the tabs panel on the left | doc |
| Container (terminal card) | radius 0, shadow none, margin 0, padding 8 | [theme] `[container]` |
| Window material | `vibrancy-regular` (macOS blur behind the whole window) | [theme] `[window]` |
| Split divider between sidebar and content | none (`border-right = "none"` on sidebar and details panel) | [theme] |

## Glass Dark theme

Defined at `~/.config/otty/themes/glass-dark.ottytheme` (a user copy of the built-in; same slug `glass-dark`). Brook's config: `theme = "Floating Card"` (light slot) and `theme-dark = "Glass Dark"` (dark slot), so Glass Dark applies in dark mode. `floating-card.ottytheme` sits next to it.

| Key | Value |
|---|---|
| `[token] foreground` | `#F7F8FF` |
| `[token] secondary` | `#C9CEDB` |
| `[token] tertiary` | `#8E95A8` |
| `[token] accent` | `#b4d979` (green) |
| `[token] radius` | 12 |
| `[token] shadow` | `0 22px 60px rgba(0,0,0,0.34)` |
| `[token] font-ui` | `-apple-system, BlinkMacSystemFont, "SF Pro", sans-serif` |
| `[token] font-mono` | `Monaco` (terminal grid only) |
| `[token] font-size` | 13 (terminal pt; UI chrome default `ui-font-size = 13.0`) |
| `[panel] background` | `#444445` |
| `[panel] surface` | `#40434b` |
| `[panel] border` | `#6B7286` |
| `[sidebar] background` | `#2528325d` (8-digit hex: rgb `#252832`, alpha 0x5d = 36.5%) |
| `[sidebar] border-right` | none |
| `[details-panel] background` | `rgba(53,58,73,0.0)` (fully transparent, shows the window blur) |
| `[details-panel] border-right` | none |
| `[titlebar] foreground` | `#DCE0EA` |
| `[tab] icon-style` | `orb` |
| `[tab] radius` | 8 |
| `[tab] foreground` | `#C9CEDB` |
| `[tab] font-weight` | 400 |
| `[tab.active] background` | `rgba(255,255,255,0.16)` |
| `[tab.active] foreground` | `#FFFFFF` |
| `[tab.active] border` | `1px solid rgba(255,255,255,0.18)` |
| `[tab.active] font-weight` | 500 |
| `[tab.hover] background` | `rgba(255,255,255,0.10)` |
| Terminal bg | `none` (transparent, blur shows through) |
| Terminal fg | `#F7F8FF` |
| Palette 0-15 | `#252A35 #FF8A8A #A8D46F #E8C778 #8DB7FF #D1A3FF #7FD6C2 #E3E6F0 #747B8E #FFB0A8 #C8EA90 #F2DA9A #B2CCFF #E0C2FF #A3E6D8 #FFFFFF` |
| Brook's overrides ([config]) | `foreground #f7f8ff`, `background #40434b`, `palette-0 #252a35`, `selection-background #bbc9ed`, `cursor-color #f7f8ff`, `font-size 20`, `unfocused-split-opacity 0.65` |

Theme schema extras [doc reference/theme-format]: `[ui]` keys `title-bar-bg`, `tab-bar-bg`, `tab-active-bg`, `tab-active-fg`, `sidebar-divider`. `[window] material` = none, vibrancy-thin, vibrancy-regular, vibrancy-thick, glass; `[window] background` is the material tint, `opacity` how strongly it beats the blurred desktop, `radius`. `[sidebar]` can carry its own `material`, `color`, `opacity` to make only the sidebar translucent. Config overrides: `ui-panel-background`, `ui-panel-surface`, `ui-panel-border` (8-digit hex ok), `ui-border-subtle`, `ui-text-primary/secondary/tertiary`, `ui-hover`, `ui-active`, `ui-accent`, `ui-font-family`, `ui-font-size` (13.0).

## Tab row

Layout in Phi: one row per tab, vertical list inside the sidebar, 187 px wide.

| Element | Spec |
|---|---|
| Row shape | Rounded rect, radius 8 [theme]. Height and padding **[unknown]**: pick ~28px high, 8px horizontal inset, 2px gap |
| Title | UI font (SF Pro / system), ~13px [config ui-font-size default 13]. Weight 400 idle, 500 active. Single line, truncated. Hides shell name (`zsh`, `fish`) when icon placement is `separate` [doc] |
| Icon | One small indicator. `tab-icon-placement = separate` (default): icon on the LEFT of the label, badges on the RIGHT. `combined`: one indicator on the right; badge takes over while running, failed or waiting [doc] |
| Icon backing | `tab-icon-style = auto` uses theme (`orb` for Glass Dark). Values: `orb`, `rectangle`, `square`, `bare` (logo only), `none` [doc]. Orb = round backing behind the glyph |
| Badge | Right side, same slot as the old icon in combined mode. See badge table |
| Close button | Not documented. Standard pattern: appears on hover on the right. Close via context menu and cmd+w. **[unknown]** for size |
| Unread mark | Menu offers Mark Tab: Unread / Processing / Failed [en.json `.tabs.mark_*`] |

Colors per state (Glass Dark) [theme]:

| State | Background | Text | Border | Weight |
|---|---|---|---|---|
| Idle | none | `#C9CEDB` | none | 400 |
| Hover | `rgba(255,255,255,0.10)` | `#C9CEDB` | none | 400 |
| Active | `rgba(255,255,255,0.16)` | `#FFFFFF` | `1px solid rgba(255,255,255,0.18)` | 500 |
| Running | row unchanged; right badge becomes a spinner (accent `#b4d979` is the theme accent) | as idle/active | | |
| Attention (awaiting input) | row unchanged; hand badge | | | |
| Failed | row unchanged; red error triangle | | | |

Floating Card (light) differs: radius 6, active bg `rgba(255,255,255,0.9)`, text `#18181B`, shadow `0 1px 2px rgba(0,0,0,0.05)`, border `1px solid #e5e5e5`, weight 700, hover `rgba(0,0,0,0.04)`, idle text `#52525B` [theme floating-card].

Active tab never shows the success dot or completion checkmark; those only mark unattended activity. Spinner, awaiting-input, caffeinate and sudo badges always show [doc].

## Status badges

| Badge | Meaning | Shown when |
|---|---|---|
| Spinner | Busy: long command, or OSC 9;4;1 progress | While running; always |
| Checkmark | Command just finished | Briefly, then clears; not on active tab |
| Accent dot | Command exited 0 in a tab you are not looking at | Until focused or cleared |
| Error triangle (red) | Non-zero exit | Until cleared |
| Hand | Agent (Claude Code etc.) waiting for input | Always |
| Coffee cup | caffeinate holds the system awake | Always |
| Shield | sudo / su active | Always |
| Devices | Session runs on a remote host via SSH | Always |

Toggles (Settings, Shell, Tab Badge): When Command Finishes (accent dot), When Command Fails (error alert), When Command Awaits Input (detects `[y/n]`, password, ENTER prompts). Agents: Badge While Processing (off by default), Badge When Task Completes, Badge When Awaiting Input; clears when you focus the tab. Right-click, Clear Badge, dismisses manually. Remote status words: idle, working, waiting for input, finished, failed [en.json `.win.dialogs.remote.badge.*`].

Badge glyphs are not in tab-icons; they are drawn by the app. Phi should draw its own: spinner, check, dot, triangle, hand, cup, shield, devices (the `devices.svg` tab icon exists).

## Tab icon set

- Folder: `/Applications/Otty.app/Contents/Resources/tab-icons/` (71 SVGs, 24x24 viewBox, `fill="none"`, `currentColor`; a 15% opacity filled shape plus a 2px stroke outline). Identical copy in `view-icons/` (used by details-panel views, which the docs call the same set "in a lighter weight").
- Names: antenna, apple, archive, bell, braces, bug, cat, chip, claude, cloud, clouds, code, command, copilot, dashboard, desktop, devices, drive, earth, figma, file-code, file, flag, flame, folder-open, folder-star, folder, gemini, git-branch, git-commit, git-merge, git-pull-request, github, grok, heart, home-network, info, key, laptop, leaf, linux, list, markdown, mcp, mobile, monitor, openai, otty, package, palette, performance, robot, rocket, router, server, settings, shield, sitemap, star, storage, tablet, tag, target, terminal-ai, terminal-box, terminal, vscode, watch, web, wifi, windows.
- Agent logos: `Resources/agent-icons/` (png: antigravity, codebuddy, cursor, grok, kimi, kiro, omp, opencode, pi, reasonix, copilot, plus `marks/*.svg`: claude, codex, copilot, cursor, grok, kimi, kiro, omp, opencode, pi, reasonix, and png antigravity, codebuddy). App logos: `otty-face-icon.svg`.
- How an icon is picked [doc window-tab-split, config]: ordered `tab-rule` lines, topmost matching rule wins; alias, icon and title are decided separately. A rule's When: working-directory path (no `*` also covers everything beneath), foreground command, coding agent, SSH host, or file name pattern (`*.md`) for file and folder panes. Icon: one from the built-in set, or any emoji, with a colour (the terminal's own palette colours, so it follows the theme). With no rule in `separate` mode, a file or folder pane's own icon becomes the tab icon. `tab-icon-style` decides the backing.
- Fonts in bundle `Resources/fonts`: JetBrainsMono, OfficeCodePro, SymbolsNerdFontMono (terminal and nerd glyphs; UI chrome uses the system font). `~/.config/otty/fonts` only has a README.

## Titles, rename, prefix

| Thing | Rule [doc] |
|---|---|
| Tab name source | OSC 1 icon name; falls back to OSC 2 window title. OSC 0 sets both |
| Window title (title bar) | OSC 2 / OSC 0 of the focused pane; switching tabs updates it |
| Rename Tab... (right-click, palette, Shell menu) | Mode Name: fixed title, program OSC ignored |
| Set Tab Prefix... | Mode Prefix: text prepended, dynamic part keeps updating (`prod: ssh db-01`) |
| Reset | Empty name field or reset button returns to automatic |
| Persistence | Survives session recovery; beats tab rules |
| Title templates (Settings, View) | `${alias} ${cwd} ${folder} ${user} ${host} ${agent} ${branch} ${command} ${title} ${shell} ${index}`; fallback chain `${title\|folder}`; quoted literal `${title\|'Untitled'}`; stranded separators removed; "Programs Can Set the Title" toggle |
| Project alias | Short name per project, set by rule; Rename... on a group header saves it as a Project Alias rule |

## Groups, order, dividers

Open with the filter button at the top of the tabs panel, or right-click empty panel space. Menu title "Group & Sort Tabs" (`New Tab Options, Group & Sort` in the new-tab menu). Vertical panel only; horizontal bar is flat.

| Section | Options | Notes |
|---|---|---|
| Group | No Grouping (default), By Project (git repo / project root), By Date (Today, Yesterday, ...) | Collapsible sections; headers show the project alias or date label. Group, order and collapsed state saved per window and restored with session recovery. Palette: `Tabs: Group by Project`, etc. |
| Order | Created Time (default, oldest first), Updated Time (most recently active first), Manual | Manual is set implicitly by dragging; time orders then deselect |
| Divider | Insert Divider, Remove All Dividers | Only when grouping is off (otherwise toast "Dividers are not available"). Divider can be renamed (Set / Edit / Clear Text, placeholder "Divider label"), dragged, deleted |
| New tab position | `auto` (default): empty tab at end of current section; tab with content right after current. `end`, `after-current` | |

Tab context menu [en.json `.tabs.*`]: Rename Tab..., Set Prefix..., Mark Tab (Unread, Processing, Failed), Clear Badge, Duplicate Tab, Move Up, Move Down, Move (to New Window), Close Tab, Close Other Tabs, Close Tabs Below, Close Tabs to the Right.

Header row visuals are not documented. **[unknown]**

## Drag and drop

- Reorder: drag a tab, a thin insertion line shows the landing spot between two tabs.
- While dragging, a floating preview follows the cursor and the original dims to a ghost.
- Tear off: drag off the strip over empty space to make a new window. Drop onto another window's tab strip to move it; hovering a tab there switches to it.
- A pane dropped on an existing tab merges as a split; dropped on the empty strip gap becomes its own tab.
- Dropped files/folders/URLs: edge targets in the pane; inner half green (new terminal at path), outer half blue (open as pane). Phi can skip this.
- Keyboard: Move Up / Move Down in the context menu.

## Details panel

Right side, 188 pt wide in brook's config, background fully transparent (`rgba(53,58,73,0)`) with no border, so the window blur shows. It follows the focused pane. Narrow panel: the tab strip collapses into a dropdown. Close button: "Close Details Panel". Toggle button sits in the title bar, visible on hovering the window title.

| Tab | Content | Config |
|---|---|---|
| Info | Working directory, running process list, listening ports, open-in actions. Description: "Folder, command, shell and host for the focused pane". For SSH panes: host, IP, connection, permission, OS, latency, CPU/memory/disk/network usage, forwarded ports | `details-view` |
| Outline | Terminal/agent pane: command marks (with `(exit N)`) and agent prompts, click "Jump to here". File pane: Markdown/HTML TOC, diff changed files, JSON/YAML/TOML top-level keys, `.jsonl` transcript prompts. Empty states: "No commands recorded", "No headings", "No outline available", "No prompts in transcript", "No active session" | |
| Git | Branch, status, toolbar, changed-file list with hover actions, inline diff viewer. Default Git client under Settings, Controls, Open With | |
| Files | Tree rooted at the pane's cwd, drag and drop. On row hover a button appears left of "..." (Folder: Open in Otty / Open in Default App / Reveal in Finder; File: same) | Settings, View, Details Panel, Files config |

Tab config [doc, config reference]:

- `details-view` lines, one per view, in tab order; omitted = Info, Outline, Git, Files all on, in that order. `details-panel-width` int, default 220.
- Settings, View, Details Panel: each tab is a row with a switch ("Show this tab in the details panel") and drag handle ("Drag to reorder"). Switched-off tabs stay in the View menu and palette.
- Custom views ("Add View"): kind `tui` (Terminal Program, runs a command line in a terminal inside the panel, runs in `~/.config/otty/views/<name>` by default) or `web` (Web Page, loads with Mobile Page on). Fields: Name, Icon (tab-icons set), Command / URL, Folder. Variables `${cwd} ${folder} ${pid} ${command} ${branch} ${file} ${host} ${user} ${agent} ${shell}`, fallback `${file|cwd}`. Same command and folder share one program across windows; max 6 live panel programs.
- Keybinds: Details: Info / Outline / Git / Files (unbound by default).
- Tab strip order and icons for built-ins are not published. **[unknown]** Use the tab-icons names `info`, `list`, `git-branch`, `folder` as natural fits (inference).

## Title bar

| Item | Value |
|---|---|
| Content | Active tab's window title, tracks OSC 2 / OSC 0 |
| Text color | `#DCE0EA` [theme `[titlebar] foreground`]; Floating Card `#52525B` |
| Background | Transparent over the window material |
| Controls on hover of the title | Toggle Details Panel button, Pin Window button when pinned, dropdown with Rename Window / Tab Title and per-tab badge toggles |
| Height | **[unknown]** (macOS unified title bar, traffic lights at left) |
| Status bar | Documented as "Planned, not implemented" |

## Other tabs panel parts

- Footer: Spaces footer (dots + name) at the bottom of the sidebar when `enable-spaces = true` (default false); `spaces-footer = updated`. Brook's config does not enable it.
- Top: filter button (Group & Sort), new tab button (tooltip "New tab").
- Hover on the sidebar/title shows tooltips "Toggle sidebar", "Toggle details", "Find in All Tabs".

## Files and paths

| What | Path |
|---|---|
| Docs read | https://docs.otty.sh/user-interface/window-tab-split, /details-panel, /status-bar, /drag-and-drop, /customization/themes, /reference/theme-format, /reference/configuration, /agents/parallel-tasks (titled Monitor Tasks), /agents/agents-overview |
| Config | `~/.config/otty/config.toml` |
| Themes | `~/.config/otty/themes/glass-dark.ottytheme`, `floating-card.ottytheme` (+ 23 others) |
| Tab icons | `/Applications/Otty.app/Contents/Resources/tab-icons/*.svg` |
| View icons | `/Applications/Otty.app/Contents/Resources/view-icons/*.svg` |
| Agent icons | `/Applications/Otty.app/Contents/Resources/agent-icons/` |
| Strings | `/Applications/Otty.app/Contents/Resources/en.json` |
| Fonts | `/Applications/Otty.app/Contents/Resources/fonts/` |
| Screenshot (unusable thumbnail) | `~/workspace/tools/phi/.private/otty/w73.png` |

## Copy checklist for Phi

1. Sidebar 187 px, background `rgba(37,40,50,0.365)` over a blurred page; no right border.
2. Row radius 8, UI font, text `#C9CEDB`/weight 400; hover `rgba(255,255,255,.10)`; active `rgba(255,255,255,.16)` + `1px solid rgba(255,255,255,.18)` + `#fff` + 500.
3. Icon left (orb backing), badge right; spinner / hand / triangle / dot per table.
4. Group menu: No Grouping, By Project, By Date; Order: Created, Updated, Manual; collapsible headers.
5. Details panel 188 px, transparent, tabs Info, Outline, Git, Files, collapsing to a dropdown when narrow.
6. Measure the unknown pixel sizes from a live screenshot before final polish.
