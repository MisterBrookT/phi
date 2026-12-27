// GET /api/theme (hub/remote-hub.ts): which themes Auto uses (brook 12-05). Hand-edited ~/.phi/config.json `remote.theme.light` /
// `remote.theme.dark` (a themes/*.ottytheme file name); absent or unknown = glass-light / glass-dark.
import { readConfig } from "../../../core/config.ts";
import { AUTO_DARK, AUTO_LIGHT } from "../core/css/00-theme.ts";
import { themeFiles } from "./index.ts";

export function autoThemes(config: Record<string, any> = readConfig(), files = themeFiles): { light: string; dark: string } {
	const t = config?.remote?.theme ?? {}, ok = (v: unknown, d: string) => (typeof v === "string" && Object.hasOwn(files, v) ? v : d);
	return { light: ok(t.light, AUTO_LIGHT), dark: ok(t.dark, AUTO_DARK) };
}


import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { phiHome } from "../../../core/phi-home.ts";
import { configLookWarnings, configProblem } from "../../../core/config.ts";
import { merge } from "../../../core/config-nodes.ts";
import { themeCss, themeLabel, themeMode, themeVars } from "../core/css/00-theme.ts";
import { parseTheme, type OttyTheme } from "./index.ts";

const lastThemes = new Map<string, Record<string, OttyTheme>>();
function readThemes(dir: string) {
	const themes = { ...themeFiles };
	let names: string[];
	try { names = readdirSync(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return themes; throw e; }
	for (const name of names.filter(n => /^[a-z0-9-]+\.ottytheme$/.test(n))) {
		const path = join(dir, name), slug = name.slice(0, -10);
		try {
			const patch = parseTheme(readFileSync(path, "utf8"));
			if (patch.meta?.mode !== undefined && !["light", "dark"].includes(patch.meta.mode)) throw new Error("meta.mode must be light or dark");
			const theme = merge(themes[slug] ?? {}, patch) as OttyTheme;
			if (Object.values(themeVars(theme)).some(v => /[;{}<>]/.test(v))) throw new Error("unexpected CSS delimiter");
			themes[slug] = theme;
		} catch (e) { throw new Error(`${path}: ${(e as Error).message}`); }
	}
	return themes;
}

export function uiAppearance(home = phiHome()) {
	const dir = join(home, "config", "themes"), config = readConfig(home);
	let themes: Record<string, OttyTheme>, problem = configProblem(home) ?? configLookWarnings(home)[0];
	try { themes = readThemes(dir); lastThemes.set(dir, themes); }
	catch (e) { themes = lastThemes.get(dir) ?? themeFiles; problem ??= (e as Error).message; }
	return { ...autoThemes(config, themes), sidebar: config.sidebar?.layout ?? null, problem,
		themes: Object.entries(themes).map(([slug, theme]) => [slug, themeLabel(slug, theme), themeMode(theme)]),
		css: Object.keys(themes).filter(slug => themes[slug] !== themeFiles[slug]).map(slug => `html:root[data-theme="${slug}"]{${themeCss(slug, themes)}}`).join("\n"),
	};
}
