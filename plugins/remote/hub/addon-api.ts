// Data an add-on owns (who leads which session, the text index, ...) is read and written through its functions, never its files:
// `plugins/<name>/api.ts`, listed in its package.json under `pixInterface.api` (its docs/interface.md). So it may move the data.
// Not listed (no add-on, or an older one) = undefined, and the caller keeps phi's own way. Listed but broken is an error, not
// a reason to use phi's own way: that could write to a place the add-on has left. Tests: tests/remote/hub/addon-api.test.mjs.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadPart, packageRoots } from "../../core/installed.ts";
import { phiHome } from "../../core/phi-home.ts";

type Functions = Record<string, unknown>;
/** Asked again after this long when there was none: the add-on can be installed or updated while phi runs. */
const LOOK_AGAIN_MS = 10_000;
const found = new Map<string, { at: number; api?: Functions }>();

function lookUp(plugin: string, names: readonly string[], roots: string[]): Functions | undefined {
	for (const root of roots) {
		let listed: unknown;
		try { listed = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { pixInterface?: { api?: Record<string, unknown> } }).pixInterface?.api?.[plugin]; } catch { continue; }
		if (!Array.isArray(listed) || !names.every(n => listed.includes(n))) continue;
		const api = loadPart(join(root, "plugins", plugin, "api.ts")) as Functions;
		const missing = names.filter(n => typeof api[n] !== "function");
		if (missing.length) throw new Error(`plugins/${plugin}/api.ts lists ${missing.join(", ")} but has no such function`);
		return api;
	}
	return undefined;
}
/** The add-on's functions when it lists all of `names`. `roots` is for tests. */
export function addonApi<T>(plugin: string, names: readonly (keyof T & string)[], roots?: string[]): T | undefined {
	if (roots) return lookUp(plugin, names, roots) as T | undefined;
	const key = `${plugin}:${names.join()}`, had = found.get(key);
	if (had && (had.api || Date.now() - had.at < LOOK_AGAIN_MS)) return had.api as T | undefined;
	const api = lookUp(plugin, names, packageRoots().slice(1));
	found.set(key, { at: Date.now(), api });
	return api as T | undefined;
}
/** The `home` to hand on: only a test's own. The add-on knows its real one, which need not be phi's. */
export const testHome = (home: string | undefined): string | undefined => home === phiHome() ? undefined : home;
