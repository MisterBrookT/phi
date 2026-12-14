// GET /api/theme (hub/remote-hub.ts): which themes Auto uses (brook 12-05). Hand-edited ~/.phi/config.json `remote.theme.light` /
// `remote.theme.dark` (a themes/*.ottytheme file name); absent or unknown = glass-light / glass-dark.
import { readConfig } from "../../../core/config.ts";
import { AUTO_DARK, AUTO_LIGHT } from "../core/css/00-theme.ts";
import { themeFiles } from "./index.ts";

export function autoThemes(config: Record<string, any> = readConfig()): { light: string; dark: string } {
	const t = config?.remote?.theme ?? {}, ok = (v: unknown, d: string) => (typeof v === "string" && v in themeFiles ? v : d);
	return { light: ok(t.light, AUTO_LIGHT), dark: ok(t.dark, AUTO_DARK) };
}
