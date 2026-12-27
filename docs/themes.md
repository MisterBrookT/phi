# Themes

The phone page is themed by `.ottytheme` files (TOML, the format of the Otty terminal). Three ship, written for phi (no Otty copies: those carry no license): `plugins/remote/web/themes/glass-light.ottytheme`, `glass-dark.ottytheme` and `floating-card.ottytheme`. A theme of your own: drop an `.ottytheme` file into `~/.phi/config/themes/`. To ship one with phi: put it in `plugins/remote/web/themes/` and add one import line to `themes/files.worker.ts` (the relay Worker has no file system; `tests/remote/web/flow-theme.test.mjs` fails until the two match). Settings > Appearance then lists it by `[meta].name`.

| Style | On a wide page (Mac app, iPad, browser) |
|---|---|
| Glass Dark | dark, see-through side panels; no chat card, the chat is flush with the window |
| Glass Light | light, see-through side panels; the chat is an opaque rounded card |
| Floating Card | opaque white; the chat is a rounded card |

The card is each theme's own section `[mac-app]` (`tests/remote/web/flow-mac-glass.test.mjs`). In all three the session name is centred in the top strip; in the Mac app the sidebar's buttons start after the traffic lights (`tests/remote/web/flow-mac-otty-metrics.test.mjs`). What was measured on Otty: `refer/otty/design.md`.

- Parser: `smol-toml` (`themes/index.ts`). Loader: `plugins/remote/web/core/css/00-theme.ts` `themeVars()`, the only place a theme becomes CSS.
- Missing keys fall back to `DEFAULTS` (light or dark by `[meta].mode`), so any Otty theme renders, even an empty file.
- Picker: Auto (system light/dark -> `remote.theme.light` / `remote.theme.dark` from `~/.phi/config.json` via `GET /api/theme`, default `glass-light` / `glass-dark`), then every theme file. Per device in localStorage `phiTheme`; `<html data-theme>` holds the file name.
- Font size: not from the theme. The page has one size (14 px default, Settings > Font size 12-18); Otty's own config `font-size` overrides `token.font-size` too. The reader keeps a 16 px floor (`--reader-min-size`).

## Window material

Otty's `material` (`glass`, `vibrancy-*`) blurs the desktop behind the window. A web page has nothing behind it: a `backdrop-filter` would blur only the page's own blank root, at a real GPU cost on iPad. So a material window is painted with its tint colour at full opacity and no `backdrop-filter`. The tint is the first colour among `[window].background`, `[mac].color`, `[sidebar].background` that is not fully transparent; with none, `[panel].surface`. A translucent `[sidebar]` / `[details-panel]` background in such a window is part of the same veil, so it paints the window surface too: in glass themes the sidebar, chat and inspector are one surface, and `border-right = "none"` leaves no divider. Opaque panel colours (as in Otty's paper or nord) keep their own colour and border. On a wide page the sidebar and inspector paint `[sidebar].background` as written (`--mac-side-tint`, e.g. Glass Dark's `#2528325d`, about 36%), one key for both panels as in Otty. Behind them the Mac app (`is-mac-app`) has the real desktop; elsewhere a material theme has a painted gradient of its accent, link and success colours (`--wide-background`), any other theme its window colour.

## Otty key -> CSS variable

The mapping is `themeVars()` in `plugins/remote/web/core/css/00-theme.ts`: each line reads one Otty key (with its fallback) and sets one CSS variable; `DEFAULTS` there fills the rest. Keys it never reads (cursor, unfocused, tab bar, sizes) are not mapped.

Page-only colours with no Otty key (4u sources, note and 4u message tints, avatars, job hues, overdue) are `--palette-*` entries in the defaults table.
