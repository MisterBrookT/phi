import { type OttyTheme, themeFiles } from "../../themes/index.ts";

// The theme loader (brook 12-05: "follow Otty's own theme system"). A theme is one of Otty's .ottytheme files (TOML,
// plugins/remote/web/themes/*.ottytheme, parsed by themes/index.ts). This file maps its sections onto the page's CSS
// variables; the table is docs/themes.md. Any .ottytheme renders: a missing key comes from DEFAULTS below (one table,
// per meta.mode). <html data-theme="<file name>"> picks one (core/js/18-theme-links.ts); Auto sets it from the system.
//
// Window material: Otty's glass / vibrancy blurs the desktop behind the window. A browser tab has nothing behind it, so
// there a material window is painted with its tint at full opacity (no backdrop-filter): the first of [window].background,
// [mac].color, [sidebar].background that is a colour; a translucent sidebar / details-panel background is part of that
// same veil, so glass themes read as one surface, no divider when their border-right is none. Opaque panel colours (paper,
// nord) keep their own colour. On wide screens the sidebar and inspector paint [sidebar].background as written, translucent
// (--mac-side-tint), as Otty does (one key, both panels): over the desktop in the Mac app (<html class="is-mac-app">), over
// the painted background below everywhere else.
export const AUTO_LIGHT = "glass-light", AUTO_DARK = "glass-dark";

type Mode = "light" | "dark";
// One defaults table: what the page needs that a theme may leave out. [light, dark].
const DEFAULTS: Record<string, [string, string]> = {
	text: ["#18181B", "#F7F8FF"], muted: ["#52525B", "#C9CEDB"], faint: ["#A1A1AA", "#8E95A8"], accent: ["#18181B", "#F7F8FF"],
	surface: ["#F7F7F7", "#252832"], "panel-background": ["#FFFFFF", "#2E3440"], "panel-border": ["#E5E5E5", "#434C5E"],
	"font-ui": ['-apple-system,BlinkMacSystemFont,"SF Pro",sans-serif', '-apple-system,BlinkMacSystemFont,"SF Pro",sans-serif'],
	"font-mono": ['"JetBrains Mono",Menlo,monospace', '"JetBrains Mono",Menlo,monospace'],
	"font-math": ['"STIX Two Math","Latin Modern Math",math,serif', '"STIX Two Math","Latin Modern Math",math,serif'],
	"font-size": ["14", "14"], "ui-font-sm": ["12px", "12px"], "reader-min-size": ["16px", "16px"], radius: ["8", "8"], "tab-radius": ["6", "8"], "tab-font-weight": ["400", "400"], "tab-active-font-weight": ["500", "500"],
	"tab-active-background": ["rgba(0,0,0,0.06)", "rgba(255,255,255,0.12)"], "tab-hover-background": ["rgba(0,0,0,0.04)", "rgba(255,255,255,0.08)"],
	// ANSI green / red / magenta when the theme has no [terminal].palette; tool blocks are tinted from them.
	green: ["#2F8A52", "#6CC48A"], red: ["#C0392B", "#FF8A8A"], magenta: ["#5A32A3", "#D1A3FF"], blue: ["#2376BA", "#8DB7FF"],
	// App colours Otty has no key for (notes, avatars, states); plugins add their own in their CSS.
	"palette-shadow": ["#000000", "#000000"], "palette-white": ["#FFFFFF", "#FFFFFF"], "palette-gray": ["#7F7F7F", "#7F7F7F"], "palette-media": ["#000000", "#000000"],
	"palette-info": ["#1D9BF0", "#1D9BF0"], "palette-live": ["#0A84FF", "#0A84FF"], "palette-avatar-from": ["#9AA7FF", "#9AA7FF"], "palette-avatar-to": ["#5856D6", "#5856D6"],
	"palette-warn": ["#B7791F", "#E8C778"], "palette-msg-chat": ["#E8ECF3", "#232A36"], "palette-msg-note": ["#F7F1E2", "#2E2A20"], "palette-msg-note-edge": ["#C9A24A", "#B08D3C"],
	"palette-mark": ["var(--mark-light)", "var(--mark-dark)"], // the sign of a run that goes on (features/steps/css)
	"palette-msg-note-head": ["#8A7A52", "#CDB47A"],
	"palette-composer-shadow": ["0 1px 2px rgba(40,30,10,.04),0 6px 24px rgba(40,30,10,.07)", "0 1px 0 rgba(255,255,255,.04) inset,0 8px 28px rgba(0,0,0,.35)"],
	"palette-card-shadow": ["0 1px 2px rgba(0,0,0,.04),0 8px 24px -12px rgba(0,0,0,.12)", "none"], "palette-scrim": ["rgba(20,16,10,.28)", "rgba(0,0,0,.55)"],
	"palette-urgent": ["#C2410C", "#F0A35E"], "palette-warn-wash": ["rgba(234,120,20,.12)", "rgba(240,140,60,.15)"], "palette-wait": ["#A3640D", "#A3640D"], "palette-wait-wash": ["rgba(255,159,10,.14)", "rgba(255,159,10,.14)"],
	"palette-problem-wash": ["rgba(200,120,40,.12)", "rgba(200,120,40,.12)"], "palette-needs": ["#D97757", "#D97757"], "palette-model": ["#B7791F", "#B7791F"], "palette-new": ["#E5484D", "#E5484D"],
	"palette-ring-warn": ["#D08A1C", "#D08A1C"], "palette-avatar-fg": ["45% 36%", "60% 80%"], "palette-avatar-bg": ["60% 93%", "28% 20%"], "palette-avatar-img-bg": ["45% 93%", "18% 22%"], "palette-due": ["#B4540A", "#F0A05A"],
};
export const defaultsTable = DEFAULTS;

// ---- small colour helpers (hex and rgb[a] only; anything else is passed through) ----
type RGBA = [number, number, number, number];
export function rgba(v: unknown): RGBA | undefined {
	const s = String(v ?? "").trim();
	let m = /^#([0-9a-f]{3,8})$/i.exec(s);
	if (m) {
		let h = m[1];
		if (h.length <= 4) h = [...h].map(c => c + c).join("");
		if (h.length !== 6 && h.length !== 8) return undefined;
		const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
		return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
	}
	m = /^rgba?\(([^)]+)\)$/i.exec(s);
	if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); if (p.length >= 3 && p.every(Number.isFinite)) return [p[0], p[1], p[2], p[3] ?? 1]; }
	if (/^transparent$/i.test(s)) return [0, 0, 0, 0];
	return undefined;
}
const hex = ([r, g, b]: RGBA) => "#" + [r, g, b].map(x => Math.round(x).toString(16).padStart(2, "0")).join("").toUpperCase();
const over = (top: RGBA, under: RGBA): RGBA => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as RGBA;
const lum = ([r, g, b]: RGBA) => { const f = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a: RGBA, b: RGBA) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const isNone = (v: unknown) => v === undefined || v === "" || v === "none";
const colour = (v: unknown) => (isNone(v) ? undefined : rgba(v));

const px = (v: unknown) => (Array.isArray(v) ? v.map(x => `${Number(x)}px`).join(" ") : typeof v === "number" ? `${v}px` : String(v));
const fontList = (v: unknown, fallback: string, generic?: string) => {
	if (isNone(v)) return fallback;
	const list = (Array.isArray(v) ? v : [v]).map(String).filter(Boolean);
	if (generic && !list.includes(generic)) list.push(generic);
	return list.map(f => (/[\s\d]/.test(f) ? `"${f}"` : f)).join(",");
};

const str = (v: unknown, d: string) => (isNone(v) ? d : String(v));
type Ctx = { t: OttyTheme; d: (k: string) => string };
const sections = ({ t }: Ctx) => {
	const side = t.sidebar ?? {}, tab = t.tab ?? {};
	return { tok: t.token ?? {}, panel: t.panel ?? {}, win: t.window ?? {}, side, mac: t.mac ?? {}, term: t.terminal ?? {}, tab, box: t.container ?? {},
		// [details-panel] inherits per key from [sidebar] (Otty: "Shared base for [tabs-panel] and [details-panel]").
		details: { ...side, ...(t["details-panel"] ?? {}) }, active: t["tab.active"] ?? tab.active ?? {}, hover: t["tab.hover"] ?? tab.hover ?? {} };
};
type S = ReturnType<typeof sections>;
// The window surface: a material window = its tint at full opacity; else [window].background over the panel colour.
function windowSurface({ d }: Ctx, s: S): { surface: RGBA; material: boolean } {
	const material = [s.win.material, s.mac.material, s.side.material].some(m => m && m !== "none");
	const base = colour(s.panel.surface) ?? colour(s.panel.background) ?? rgba(d("surface"))!;
	if (material) { const tint = [s.win.background, s.mac.color, s.side.background].map(colour).find(c => c && c[3] > 0); return { surface: tint ? [tint[0], tint[1], tint[2], 1] : base, material }; }
	const under = colour(s.panel.background) ?? base;
	return { surface: over(colour(s.win.background) ?? colour(s.term.background) ?? base, under), material };
}
const tabVars = ({ d }: Ctx, s: S, text: RGBA) => ({
	"--tab-radius": px(s.tab.radius ?? Number(d("tab-radius"))), "--tab-foreground": str(s.tab.foreground ?? s.tok.secondary, d("muted")), "--tab-font-weight": str(s.tab["font-weight"], d("tab-font-weight")),
	"--tab-active-background": str(s.active.background, d("tab-active-background")), "--tab-active-foreground": str(s.active.foreground, hex(text)),
	"--tab-active-border": str(s.active.border, "1px solid transparent"), "--tab-active-shadow": str(s.active.shadow, "none"),
	"--tab-active-font-weight": str(s.active["font-weight"], d("tab-active-font-weight")), "--tab-hover-background": str(s.hover.background, d("tab-hover-background")),
});
// What the wide page paints behind its panels where there is no desktop to see (iPad, browser): still gradients of the theme's own
// colours, no blur and no animation (GPU). Each device picks one (Settings > Appearance > Background,
// core/js/18-theme-links.ts); this is the default.
export const WIDE_BACKGROUND: keyof typeof BACKGROUNDS = "fields";
const tint = (name: string, pct: number) => `color-mix(in srgb,var(--${name}) ${pct}%,transparent)`;
const BACKGROUNDS = {
	wash: (dark: boolean) => `linear-gradient(155deg,${tint("accent", dark ? 16 : 20)},transparent 48%,${tint("palette-link", 12)})`,
	fields: (dark: boolean) => [["60% 70% at 0% 8%", "accent", 42, 46], ["55% 65% at 100% 0%", "palette-link", 34, 30], ["60% 60% at 100% 100%", "palette-ok", 26, 28], ["50% 55% at 0% 100%", "palette-link", 26, 24]]
		.map(([at, name, d, l]) => `radial-gradient(${at},${tint(String(name), Number(dark ? d : l))},transparent)`).join(","),
};
// A theme that is not see-through has its plain window colour, and no choice in Settings (--wide-choice: the row's display).
const wideVars = (material: boolean, mode: Mode) => ({
	...Object.fromEntries(Object.entries(BACKGROUNDS).map(([name, paint]) => [`--wide-${name}`, `${material ? `${paint(mode === "dark")},` : ""}var(--window-surface)`])),
	"--wide-choice": material ? "flex" : "none",
});
// [mac-app] (phi's own section): the glass look of every wide page (docs/mac-app.md): side panels get a faint tint over
// what is behind them, and the chat is a floating card.
const macVars = (m: Record<string, unknown>, sideBg: unknown) => ({
	"--mac-side-tint": colour(sideBg) ? String(sideBg) : "transparent", "--mac-card-radius": px(m["card-radius"] ?? 12),
	"--mac-card-shadow": m["card-shadow"] === undefined || m["card-shadow"] === "" ? "0 2px 12px rgba(0,0,0,0.12)" : String(m["card-shadow"]), "--mac-card-margin": px(m["card-margin"] ?? 8),
	// Otty's measured sidebar and inspector (docs/mac-app.md "Wide look").
	"--otty-side-w": px(m["sidebar-width"] ?? 187), "--otty-insp-w": px(m["details-width"] ?? 188), "--otty-font": px(m["font-size"] ?? 13),
	"--otty-header": px(m["header-size"] ?? 12), "--otty-line": str(m["line-height"], "1.3"), "--otty-row-h": px(m["row-height"] ?? 36),
	"--otty-row-pad": str(m["row-padding"], "0 10px"), "--otty-act-h": px(m["action-height"] ?? 28),
});
const boxVars = (s: S, card: RGBA | undefined) => ({
	"--container-background": card ? String(s.box.background ?? s.term.background) : "transparent", "--container-radius": px(s.box.radius ?? 0), "--container-shadow": str(s.box.shadow, "none"),
	"--container-margin": px(s.box.margin ?? 0), "--container-padding": px(s.box.padding ?? 8), "--container-border": str(s.box.border, "0 solid transparent"),
});
function stateVars({ d }: Ctx, s: S, text: RGBA, bg: RGBA) {
	const ansi = (i: number, k: string) => (Array.isArray(s.term.palette) && colour(s.term.palette[i]) ? String(s.term.palette[i]) : d(k));
	const wash = (c: string, pct: number) => `color-mix(in srgb,${c} ${pct}%,${hex(bg)})`;
	const red = str(s.tok.danger, ansi(1, "red"));
	return {
		"--palette-ok": str(s.tok.success, ansi(2, "green")), "--palette-error": red, "--palette-danger": red, "--palette-link": ansi(4, "blue"),
		"--tool-pending": `color-mix(in srgb,${hex(text)} 7%,${hex(bg)})`, "--tool-success": wash(ansi(2, "green"), 14), "--tool-error": wash(ansi(1, "red"), 14), "--tool-custom": wash(ansi(5, "magenta"), 12),
	};
}

function inks({ d }: Ctx, s: S, surface: RGBA) {
	const text = colour(s.tok.foreground ?? s.tok.primary) ?? rgba(d("text"))!;
	// The reading surface (--bg): the card's colour, else the terminal's, else the window surface.
	const card = colour(s.box.background) ?? colour(s.term.background), bg = card && card[3] > 0 ? over(card, surface) : surface;
	const accent = colour(s.tok.accent) ?? text, onAccent = [surface, text].sort((a, b) => contrast(b, accent) - contrast(a, accent))[0];
	return { text, card, bg, accent, onAccent };
}

/** One theme file -> its CSS variables (name -> value). Every page variable is set; missing keys come from DEFAULTS. */
export function themeVars(t: OttyTheme): Record<string, string> {
	const mode: Mode = themeMode(t), c: Ctx = { t, d: (k: string) => DEFAULTS[k][mode === "dark" ? 1 : 0] }, d = c.d, s = sections(c);
	const { surface, material } = windowSurface(c, s);
	// A side panel: no colour or a veil in a material window -> the window surface; else its colour over it.
	const sidePaint = (v: unknown) => { const x = colour(v); return !x || x[3] === 0 || (material && x[3] < 1) ? surface : over(x, surface); };
	const { text, card, bg, accent, onAccent } = inks(c, s, surface);
	const v: Record<string, string> = {
		"--window-surface": hex(surface),
		"--sidebar-background": hex(sidePaint(s.side.background)), "--sidebar-border": str(s.side["border-right"], "none"),
		"--details-background": hex(sidePaint(s.details.background)), "--details-border": str(s.details["border-right"], "none"),
		"--titlebar-foreground": str(t.titlebar?.foreground ?? s.tok.secondary, d("muted")),
		"--text": hex(text), "--muted": str(s.tok.secondary, d("muted")), "--faint": str(s.tok.tertiary, d("faint")), "--accent": hex(accent), "--on-accent": hex(onAccent),
		"--line": str(t.divider?.color, `color-mix(in srgb,${hex(text)} 10%,transparent)`), "--bg": hex(bg),
		"--panel-background": hex(over(colour(s.panel.background) ?? rgba(d("panel-background"))!, surface)), "--panel-surface": hex(over(colour(s.panel.surface) ?? bg, surface)),
		"--panel-border": str(s.panel.border, d("panel-border")), "--token-radius": px(s.tok.radius ?? Number(d("radius"))), "--token-shadow": str(s.tok.shadow, "none"),
		...tabVars(c, s, text), ...boxVars(s, card), ...wideVars(material, mode), ...macVars((t["mac-app"] ?? {}) as Record<string, unknown>, s.side.background),
		"--font-ui-list": fontList(s.tok["font-ui"], d("font-ui"), "sans-serif"), "--font-mono-list": fontList(s.tok["font-mono"], d("font-mono"), "monospace"), "--font-math-list": d("font-math"),
		// token.font-size is not mapped: Otty's own config font-size overrides it, and the page has one size (14, Settings).
		"--font-size": `${d("font-size")}px`, "--ui-font-sm": d("ui-font-sm"), "--reader-min-size": d("reader-min-size"), // the reader's long-form floor (#120)
		...stateVars(c, s, text, bg),
	};
	for (const k of Object.keys(DEFAULTS)) if (k.startsWith("palette-") && !(`--${k}` in v)) v[`--${k}`] = d(k);
	if (!isNone(s.tok.warning)) v["--palette-warn"] = String(s.tok.warning);
	return v;
}

export const themeMode = (t: OttyTheme): Mode => (t.meta?.mode === "dark" ? "dark" : "light");
export const themeLabel = (name: string, t: OttyTheme) => String(t.meta?.name ?? name);
const decls = (t: OttyTheme) => `color-scheme:${themeMode(t)};` + Object.entries(themeVars(t)).map(([k, x]) => `${k}:${x}`).join(";");
export const themeCss = (name: string, files: Record<string, OttyTheme> = themeFiles) => decls(files[name]);

// Short names used across the page, all from the variables above.
const derived = [
	"--terminal-clear:rgba(0,0,0,0)", "--card:color-mix(in srgb,var(--text) 4%,transparent)", "--pill:var(--tab-hover-background)", "--field:var(--panel-background)",
	"--code:color-mix(in srgb,var(--text) 5%,transparent)", "--soft:color-mix(in srgb,var(--palette-gray) 12%,transparent)",
	"--me:var(--tool-custom)", "--me-text:var(--text)", "--panel:var(--window-surface)", "--paper:var(--panel-surface)", "--warn:var(--palette-warn)",
	"--font-ui:var(--font-ui-list)", "--font-mono:var(--font-mono-list)", "--font-prose:var(--font-mono-list)", "--font-heading:var(--font-mono-list)",
	// One font size for the whole page, like Otty's single font-size (brook 12-04): the theme's token.font-size, or the device's
	// pick (Settings > Font size sets --size on <html>). Only headings in rendered markdown scale from it (em).
	"--size:var(--font-size)",
	// Everything that can be clicked shows a quiet block behind it under the mouse, on keyboard focus and while pressed; what is open
	// keeps a fainter one (brook 12-27). At rest no box, and nothing moves: a line without a box reaches --hover-reach past its text.
	"--hover-fill:color-mix(in srgb,var(--text) 8%,transparent)", "--hover-open:color-mix(in srgb,var(--text) 5%,transparent)",
	"--hover-radius:var(--tab-radius)", "--hover-reach:14px", "--hover-time:.1s",
	`--wide-background:var(--wide-${WIDE_BACKGROUND})`,
	// brook 12-08 (Otty-compact side panels): secondary text (session paths, inspector rows) is one step below the chat size.
	"--size-sm:calc(var(--size) - 1px)",
	// brook 12-10 (Otty look, wide only): three steps from --size. Rows (sidebar, inspector) a step down, group headers and
	// numbers three steps down; numbers are mono. The phone keeps --size and --size-sm.
	"--size-row:calc(var(--size) - 1px)", "--size-header:calc(var(--size) - 3px)", "--size-number:calc(var(--size) - 3px)",
	// Otty's ⌘N hint while ⌘ is held (measured 12-17 from the running app, ~10 px at the 14 px default): a step below the numbers.
	"--size-hint:calc(var(--size) - 4px)",
	// brook 12-09: top bars start below the iOS 26 top edge blur (01-base.ts sets --edge-band in standalone).
	"--safe-inset:env(safe-area-inset-top)", "--edge-band:0px", "--safe-top:calc(var(--safe-inset) + var(--edge-band))",
].join(";");

const themeNames = Object.keys(themeFiles);

// Before the page script runs (and with no choice) Auto applies: glass-light, glass-dark when the system is dark.
const block = (name: string) => `:root[data-theme="${name}"]{${themeCss(name)}}`;
export default String.raw`<style>html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
:root{${derived}}
:root:not([data-theme]){${themeCss(AUTO_LIGHT)}}
@media(prefers-color-scheme:dark){:root:not([data-theme]){${themeCss(AUTO_DARK)}}}
${themeNames.map(block).join("\n")}
/* brook 12-18 (otty 5a): the one reduce-motion rule for every transition and animation of the page. */
@media(prefers-reduced-motion:reduce){*,*::before,*::after{transition-duration:0s!important;transition-delay:0s!important;animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important}}
`;
