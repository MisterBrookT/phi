# Themes

The phone page is themed by `.ottytheme` files (TOML, the format of the Otty terminal). Two ship, written for phi (no Otty copies: those carry no license): `plugins/remote/web/themes/glass-light.ottytheme` and `glass-dark.ottytheme`. Add a theme: drop another `.ottytheme` into that folder and add one import line to `themes/files.worker.ts` (the relay Worker has no file system; `tests/remote/web/flow-theme.test.mjs` fails until the two match). Settings > Appearance then lists it by `[meta].name`.

- Parser: `smol-toml` (`themes/index.ts`). Loader: `plugins/remote/web/core/css/00-theme.ts` `themeVars()`, the only place a theme becomes CSS.
- Missing keys: one defaults table (`DEFAULTS` in `00-theme.ts`, a light and a dark value each, picked by `[meta].mode`). So any Otty theme renders, including an empty file.
- Picker: Auto (system light/dark -> `remote.theme.light` / `remote.theme.dark` from `~/.phi/config.json` via `GET /api/theme`, default `glass-light` / `glass-dark`), then every theme file. Per device in localStorage `phiTheme`; `<html data-theme>` holds the file name.
- Font size: not from the theme. The page has one size (14 px default, Settings > Font size 12-18); Otty's own config `font-size` overrides `token.font-size` too. The reader keeps a 16 px floor (`--reader-min-size`).

## Window material

Otty's `material` (`glass`, `vibrancy-*`) blurs the desktop behind the window. A web page has nothing behind it: a `backdrop-filter` would blur only the page's own blank root, at a real GPU cost on iPad. So a material window is painted with its tint colour at full opacity and no `backdrop-filter`. The tint is the first colour among `[window].background`, `[mac].color`, `[sidebar].background` that is not fully transparent; with none, `[panel].surface`. A translucent `[sidebar]` / `[details-panel]` background in such a window is part of the same veil, so it paints the window surface too: in glass themes the sidebar, chat and inspector are one surface, and `border-right = "none"` leaves no divider. Opaque panel colours (as in Otty's paper or nord) keep their own colour and border.

## Otty key -> CSS variable -> UI element

| Otty key | CSS variable | Where on the page |
|---|---|---|
| `[meta].mode` | `color-scheme`, picks the defaults column | native controls, scrollbars |
| `[meta].name` | (label) | Settings > Appearance > Theme |
| `[window].material` + `background`, `[mac].color`, `[panel].surface` | `--window-surface` (`--panel`) | page background, the `.app` window, top title strip, sheets on wide screens |
| `[sidebar].background` | `--sidebar-background` | left session list |
| `[sidebar].border-right` | `--sidebar-border` | divider right of the session list (wide) |
| `[details-panel].background` (else `[sidebar]`) | `--details-background` | right inspector and the files panel |
| `[details-panel].border-right` (else `[sidebar]`) | `--details-border` | divider left of the inspector / files panel |
| `[titlebar].foreground` | `--titlebar-foreground` | centred title tab |
| `[token].foreground` (or `primary`) | `--text` | all body text |
| `[token].secondary` | `--muted` | secondary text: cwd, inspector headings, captions, strip |
| `[token].tertiary` | `--faint` | hints, placeholders |
| `[token].accent` | `--accent`, `--on-accent` (best contrast of text / surface) | send button, checked radios, focus rings, links in chrome |
| `[token].radius` | `--token-radius` | (available to cards; page radii are layout) |
| `[token].shadow` | `--token-shadow` | (available to floating sheets) |
| `[token].font-ui` | `--font-ui` | chrome: sidebar, tabs, inspector, menus, Settings |
| `[token].font-mono` | `--font-mono` = `--font-prose` = `--font-heading` | conversation, input, tool blocks, code, terminals |
| `[token].success` / `danger` / `warning` | `--palette-ok` / `--palette-error`, `--palette-danger` / `--palette-warn` | states, badges |
| `[terminal].palette[1,2,4,5]` | `--tool-error`, `--tool-success`, `--palette-link`, `--tool-custom` (= `--me`) | tool block tints (red / green / magenta washed into `--bg`), links, your own message |
| `[terminal].background`, `[container].background` | `--bg`, `--container-background` | the reading surface: chat card, sheets, composer field base |
| `[panel].background` | `--panel-background` (`--field`) | text fields, menus |
| `[panel].surface` | `--panel-surface` (`--paper`) | copy buttons, raised chips |
| `[panel].border` | `--panel-border` | field borders |
| `[divider].color` | `--line` (default: text at 10%) | every hairline: rows, sheets, tables |
| `[tab].radius` / `foreground` / `font-weight` | `--tab-radius`, `--tab-foreground`, `--tab-font-weight` | title tab, session rows |
| `[tab.active].background` / `foreground` / `border` / `shadow` / `font-weight` | `--tab-active-*` | the active session row, the active title tab |
| `[tab.hover].background` | `--tab-hover-background` (`--pill`) | row hover, pills, chips |
| `[container].radius` / `shadow` / `margin` / `padding` / `border` | `--container-*` | the conversation card (floating-card themes) |
| `[mac-app]` `side-tint` / `card-radius` / `card-shadow` / `card-margin` (phi's own section) | `--mac-side-tint`, `--mac-card-*` | Mac app only (`.is-mac-app`, wide): tint of sidebar and inspector over the vibrancy, the chat card (`docs/mac-app.md`) |
| not mapped | | `[cursor.*]`, `[window.unfocused]`, `[tab.active.unfocused]`, `[tab-bar.*]` (the page has no horizontal tab bar), `[windows.*]`, widths and heights (layout is the page's) |

Page-only colours with no Otty key (4u sources, note and 4u message tints, avatars, job hues, overdue) are `--palette-*` entries in the defaults table.
