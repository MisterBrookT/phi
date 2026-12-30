// brook 11-20: "Hand-edited -> one config file." ~/.phi/config.json is the one file a person edits. brook 12-06 (PR 2):
// one schema (config-schema.ts), one defaults file (config-defaults.json, plus each installed plugin's config part), strict loading: a wrong value, an unknown key inside a known one or
// unreadable JSON is refused with the problem named (never a silent "no accounts"). A key left out takes the default.
// Code writes the file only through writeKey: `accounts` (accounts-cli and the phone's Remove) and `inspector` (Settings > Inspector).
// Code-written state is in phi.db (core/phidb.ts). Cached by mtime, so a hand edit applies within seconds.
import crypto from "node:crypto";
import { lstatSync, realpathSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { phiHome } from "./phi-home.ts";
import DEFAULTS from "./config-defaults.json" with { type: "json" };
import { SCHEMA, type PLACES } from "./config-schema.ts";
import { check, keepGood, merge, obj, str, unknownKeys, type DAYS, type ModelRef } from "./config-nodes.ts";
import { installedConfig } from "./installed-config.ts";

type Day = typeof DAYS[number];
export type { ModelRef };
export interface AccountEntry { id: string; label: string; email?: string; provider?: "claude" | "codex"; configDir?: string; dir?: string; disabled?: boolean }
export interface InspectorTab { name: string; icon: string; sections: string[] }
export interface InspectorCron { running: boolean; finished: boolean }
export interface PhiConfig {
	knobs: {
		health: { evening: { from: string; until: string }; days: Day[] };
		ui: { aboveInput: typeof PLACES[number][]; footer: typeof PLACES[number][] };
		reload: { afterDeploy: "idle" | "now" | "off" };
	};
	models: Record<string, ModelRef>;
	accounts: AccountEntry[];
	sidebar?: { layout?: string };
	inspector: { cron: InspectorCron; tabs: InspectorTab[] };
	sleep: { on: boolean; minutes: number; only: string[] };
	sessions: { perFolder: number };
	density: "concise" | "verbose";
	lightHistory: boolean;
	release: { packages: { name: string; repo: string }[]; comparePackage: boolean; follow: "main" | "live"; publishers: string[]; alerts: { on: boolean; session: string }; loadPerCpu: number };
	remote: { transports: ("cloudflare" | "tailscale")[]; cloudflare: { origin?: string }; tailscale: { socket?: string; owner?: string }; theme: { light: string; dark: string } };
}

const home = phiHome;
export const configPath = (h = home()) => join(h, "config.json");
/** The base defaults file with every installed config part's defaults and model roles merged in. */
const ALL_DEFAULTS = installedConfig.reduce((d, p) => {
	const { inspector, ...rest } = (p.defaults ?? {}) as { inspector?: { tabs?: InspectorTab[] } };
	const out = merge(d, { ...rest, models: p.roles ?? {} }) as { inspector: { tabs: InspectorTab[] } };
	out.inspector.tabs = addInspectorTabs(out.inspector.tabs, inspector?.tabs ?? []);
	return out;
}, DEFAULTS as unknown);
/** brook 12-18 (inspector split): a plugin's defaults add only its own inspector parts, never repeat the base tabs. A tab
 * named like an existing one appends its sections there (4u adds `foryou` to Info); a new name adds a tab at the end
 * (4u's Feed). config.json inspector.tabs, when set, replaces the whole list (Settings > Inspector saves it). */
export function addInspectorTabs(base: InspectorTab[], add: InspectorTab[]): InspectorTab[] {
	const out = structuredClone(base);
	for (const t of add) {
		const same = out.find(x => x.name === t.name);
		if (same) same.sections.push(...t.sections.filter(k => !same.sections.includes(k)));
		else out.push(structuredClone(t));
	}
	return out;
}
/** The defaults, as typed config (a copy). */
export const configDefaults = (): PhiConfig => structuredClone(ALL_DEFAULTS) as PhiConfig;
/** A section a plugin's config part added (a top-level key or a knob), typed by that plugin. */
export const configSection = <T>(key: string, c: object = readConfig()): T => (c as Record<string, T>)[key]!;

/** A raw config object checked against the schema and merged over the defaults. Throws naming the first bad key. */
export function parseConfig(raw: unknown): PhiConfig {
	check(SCHEMA, raw, "");
	const accounts = (raw as { accounts?: unknown[] }).accounts ?? [];
	accounts.forEach((a, i) => { if (!("id" in (a as object))) throw new Error(`config.json accounts[${i}].id: missing`); });
	const c = merge(ALL_DEFAULTS, raw) as PhiConfig;
	c.accounts = c.accounts.map(a => ({ ...a, label: a.label ?? a.id }));
	return c;
}

const uiNames = ["settings", "inspector", "sidebar"] as const;
const inspectorPath = (h: string) => join(h, "config", "inspector.json");
const uiPath = (h: string, name: typeof uiNames[number]) => name === "inspector" ? inspectorPath(h) : join(h, "config", `${name}.json`);
const fields = SCHEMA.t === "obj" ? SCHEMA.fields : {};
const remote = fields.remote;
const uiSchemas = {
	settings: obj({ theme: remote.t === "obj" ? remote.fields.theme : obj({}), density: fields.density }),
	inspector: fields.inspector,
	sidebar: obj({ layout: str(/^[a-z0-9][a-z0-9_-]*$/, "layout ID", "the default sidebar layout") }),
};

let cache: { path: string; stamp: string; file: Record<string, unknown>; config?: PhiConfig; error?: string; warnings: string[] } | undefined;
/** The last config that loaded per path: a typo made while Phi runs keeps it (the health check names the problem). */
const lastGood = new Map<string, PhiConfig>();
function load(h: string) {
	const p = configPath(h);
	const paths = [p, ...uiNames.map(name => uiPath(h, name))];
	const inputs = paths.map(path => { try { return { text: readFileSync(path, "utf8") }; } catch (e) {
		const error = e as NodeJS.ErrnoException;
		if (error.code === "ENOENT") { try { lstatSync(path); } catch { return {}; } }
		return { error: `${path}: ${error.code ?? error.message}` };
	} });
	const stamp = JSON.stringify(inputs);
	if (cache?.path === p && cache.stamp === stamp) return cache;
	let file: Record<string, unknown> = {}, config: PhiConfig | undefined, error: string | undefined;
	const warnings: string[] = [];
	try {
		const raw = inputs.map((input, i) => {
			if (input.error) throw new Error(input.error);
			try { return JSON.parse(input.text ?? "{}"); } catch { throw new Error(`${paths[i]} is not valid JSON`); }
		});
		file = raw[0];
		const legacy = parseConfig(file);
		// The look files are lenient: a value of another release must not take the accounts down with it.
		const [settings, inspector, sidebar]: typeof raw = uiNames.map((name, i) => keepGood(uiSchemas[name], raw[i + 1], "", w => warnings.push(`${paths[i + 1]} ${w}`)) ?? {});
		config = { ...legacy, remote: { ...legacy.remote, theme: merge(legacy.remote.theme, settings.theme) as PhiConfig["remote"]["theme"] }, density: settings.density ?? legacy.density, inspector: merge(legacy.inspector, inspector) as PhiConfig["inspector"], sidebar };
	} catch (e) { error = (e as Error).message; }
	if (config) lastGood.set(p, config);
	cache = { path: p, stamp, file, config, error, warnings };
	return cache;
}
/** The config, typed and complete. A file that is unreadable or breaks the schema throws, unless this process already
 * loaded a good one (then that one holds until the file is fixed; configProblem() names the problem). */
export function readConfig(h = home()): PhiConfig {
	const c = load(h);
	if (!c.error) return c.config!;
	const good = lastGood.get(c.path);
	if (good) return good;
	throw new Error(c.error);
}
/** The problem with config.json, or undefined when it loads. */
export const configProblem = (h = home()): string | undefined => load(h).error;

/** The wrong values and unknown keys in the look files, each named; their defaults are used. */
export const configLookWarnings = (h = home()): string[] => load(h).warnings;

/** Keys phi had once. A file that still has one is fine: nothing reads it and nothing names it. */
const REMOVED = ["knobs.page"];
/** Keys in config.json that no installed plugin knows: kept, without effect. */
export const configUnknown = (h = home()): string[] => unknownKeys(SCHEMA, load(h).file).filter(k => !REMOVED.includes(k));

/** brook 12-06: a clean edit of one top-level key (checked first), keeping every other key as brook wrote it. */
function writeKey(key: "accounts", value: unknown, h: string): void {
	const c = load(h);
	if (c.error) throw new Error(`${c.error}; fix it, nothing was changed`);
	const next = { ...c.file, [key]: value };
	parseConfig(next);
	writeConfigFile(configPath(h), next);
}
function writeConfigFile(path: string, next: unknown) {
	mkdirSync(dirname(path), { recursive: true });
	let p = path;
	let link;
	try { link = lstatSync(path); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
	if (link?.isSymbolicLink()) p = realpathSync(path);
	const tmp = `${p}.${process.pid}.${crypto.randomUUID()}.tmp`;
	try { writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { mode: 0o600, flag: "wx" }); renameSync(tmp, p); }
	finally { try { unlinkSync(tmp); } catch { /* renamed */ } }
	cache = undefined;
}
export const writeAccounts = (list: AccountEntry[], h = home()) => writeKey("accounts", list, h);
/** One key of config/settings.json or config/inspector.json, the rest of the file as it was. `value` is asked only once the config is
 * known to be good; undefined = nothing to write. Reading and writing go in one go (no await between), so two changes at the same
 * moment are both kept. True when the file was written. */
function writeUiKey(name: "settings" | "inspector", key: string, value: () => unknown, h: string): boolean {
	const problem = configProblem(h);
	if (problem) throw new Error(problem);
	const v = value();
	if (v === undefined) return false;
	const p = uiPath(h, name);
	let current = {};
	try { current = JSON.parse(readFileSync(p, "utf8")); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
	const next = { ...current, [key]: v };
	check(uiSchemas[name], { [key]: v }, "");
	writeConfigFile(p, next);
	return true;
}
/** brook 12-27: one change to the saved inspector tabs, so nobody can save an old list. `change` gives back the list it got when
 * nothing changes. */
export const writeInspectorTabs = (change: (tabs: InspectorTab[]) => InspectorTab[], h = home()): boolean =>
	writeUiKey("inspector", "tabs", () => { const had = readConfig(h).inspector.tabs, tabs = change(had); return tabs === had ? undefined : tabs; }, h);
/** Settings > Appearance > Density; the check refuses anything but a known value. */
export const writeDensity = (density: unknown, h = home()) => writeUiKey("settings", "density", () => density ?? null, h);
