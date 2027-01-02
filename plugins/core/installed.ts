// The installed plugins' parts, found, not listed (brook 12-10, repo split step 3): every package Pi loads (the base
// itself plus the local packages in Pi's settings.json `packages`, e.g. ~/.phi/live/personal) may ship, per plugin folder,
// `web.ts`, `hub.ts` and `host.ts` (an optional adapter for one Pi session). The base names none of them.
// PHI_PACKAGES (colon-separated package roots) replaces the settings list: tests set it ("" = the base alone).
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { agentHome } from "./phi-home.ts";

export const baseRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const real = (p: string) => { try { return realpathSync(p); } catch { return p; } };

/** Local package sources in Pi's settings (npm/git sources hold no phi plugin parts), resolved from the settings dir. */
export function settingsPackages(dir = agentHome()): string[] {
	let list: unknown[] = [];
	try { list = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).packages ?? []; } catch {}
	return list.flatMap(p => {
		const src = typeof p === "string" ? p : (p as { source?: unknown })?.source;
		if (typeof src !== "string" || /^(npm|git|https?|ssh):/.test(src)) return [];
		return [resolve(dir, src.replace(/^~(?=\/)/, homedir()))];
	});
}

/** phi's own package under its old and its new name, until no release or rollback target has the old one. */
const PHI_NAMES = ["@brooktang/pi-x", "@brooktang/phi"];
const pkgName = (r: string) => { try { const n = JSON.parse(readFileSync(join(r, "package.json"), "utf8")).name as string; return PHI_NAMES.includes(n) ? "phi" : n; } catch { return undefined; } };
/** The versions of an add-on's interface phi can use (package.json `pixInterface.version`, described in that package's
 *  docs/interface.md). None named = a package from before it had one, which works like version 1. */
const KNOWN = [1];
function interfaceVersion(root: string): unknown {
	try {
		const { pixInterface: i } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { pixInterface?: { version?: unknown } };
		return i === undefined ? 1 : i?.version;
	} catch { return 1; }
}
const usable = (root: string) => KNOWN.includes(interfaceVersion(root) as number);
/** The packages phi leaves out, one line each for the log: phi hides what it does not know and never guesses. */
export const hiddenPackages = (roots = settingsPackages()): string[] =>
	roots.filter(r => !usable(r)).map(r => `${pkgName(r) ?? r}: interface version ${JSON.stringify(interfaceVersion(r)) ?? "missing"} is not one phi knows (${KNOWN.join(", ")}); its parts are hidden`);

/** The base root first, then every other installed package root. Another copy of the base (the dev checkout loading
 *  while settings name ~/.phi/live) is the same package, so it is left out, like Pi identifies packages by name. */
export function packageRoots(env = process.env.PHI_PACKAGES): string[] {
	const extra = env !== undefined ? env.split(":").filter(Boolean) : settingsPackages();
	const out: string[] = [baseRoot], names = [pkgName(baseRoot)];
	for (const r of extra) {
		const n = pkgName(r);
		if (n && usable(r) && !names.includes(n) && !out.some(o => real(o) === real(r))) { out.push(r); names.push(n); }
	}
	return out;
}

/** Every `plugins/<name>/<file>` in the installed packages. A symlinked folder (a package linking the base's core) is
 *  the base's, so it is skipped. */
export function pluginFiles(file: "web.ts" | "hub.ts" | "host.ts" | "api.ts", roots = packageRoots()): string[] {
	return roots.flatMap(root => {
		const dir = join(root, "plugins");
		let names: string[] = [];
		try { names = readdirSync(dir).sort(); } catch {}
		return names.filter(n => n !== "core" && !lstatSync(join(dir, n)).isSymbolicLink()).map(n => join(dir, n, file)).filter(f => existsSync(f));
	});
}

const load = createRequire(import.meta.url);
/** One file of a package, loaded now, by its real path (see `installed`). */
export const loadPart = (file: string): unknown => load(real(file));

/** Resolve the current release at registration, but only load host code when a plugin asks for it. */
export function hostParts(roots?: string[]) {
	return pluginFiles("host.ts", roots).map(file => {
		const path = real(file);
		return { name: basename(dirname(file)), load: (): unknown => (load(path) as { host?: unknown }).host };
	});
}
/** The inspector tabs the add-ons name (package.json `pixInterface.inspectorTabs`), unchecked. Data, not code: every session reads it. */
export const addonInspectorTabs = (roots = packageRoots().slice(1)): unknown[] => roots.flatMap(r => {
	try { const t: unknown = JSON.parse(readFileSync(join(r, "package.json"), "utf8")).pixInterface?.inspectorTabs; return Array.isArray(t) ? t : []; } catch { return []; }
});
/** The `web` export of each found web.ts, loaded synchronously. require gets the real path: its realpath cache lives for the
 *  whole process, so after an in-place reload onto a new release it still mapped ~/.phi/live to the old one and every
 *  plugin loading a part moved since then failed (12-11 18:40Z). */
export const installed = <T>(file: "web.ts", key: string, roots?: string[]): T[] =>
	pluginFiles(file, roots).flatMap(f => {
		try { return (load(real(f)) as Record<string, T>)[key] ?? []; }
		catch (e) {
			// An add-on updates without phi: its broken page part is left out, the page itself still loads.
			console.error(`[phi] page part skipped: ${f}: ${(e as Error)?.message ?? e}`);
			return [];
		}
	});
