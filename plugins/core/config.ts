// brook 11-20: "Hand-edited -> one config file." ~/.phi/config.json is the one file a person edits. brook 12-06 (PR 2):
// one schema (config-schema.ts), one defaults file (config-defaults.json, plus each installed plugin's config part), strict loading: an unknown key, a wrong value or
// unreadable JSON is refused with the problem named (never a silent "no accounts"). A key left out takes the default.
// Code writes the file only through writeKey: `accounts` (accounts-cli and the phone's Remove) and `inspector` (Settings > Inspector).
// Code-written state is in phi.db (core/phidb.ts). Cached by mtime, so a hand edit applies within seconds.
import crypto from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { phiHome } from "./phi-home.ts";
import DEFAULTS from "./config-defaults.json" with { type: "json" };
import { SCHEMA, type PLACES } from "./config-schema.ts";
import { check, merge, type DAYS, type ModelRef } from "./config-nodes.ts";
import { installedConfig } from "./installed-config.ts";

type Day = typeof DAYS[number];
export type { ModelRef };
export interface AccountEntry { id: string; label: string; email?: string; provider?: "claude" | "codex"; configDir?: string; dir?: string; disabled?: boolean }
export interface InspectorTab { name: string; icon: string; sections: string[] }
export interface PhiConfig {
	knobs: {
		health: { evening: { from: string; until: string }; days: Day[] };
		ui: { aboveInput: typeof PLACES[number][]; footer: typeof PLACES[number][] };
		page: { v2: boolean };
		reload: { afterDeploy: "idle" | "now" | "off" };
	};
	models: Record<string, ModelRef>;
	accounts: AccountEntry[];
	inspector: { tabs: InspectorTab[] };
	release: { packages: { name: string; repo: string }[]; everyMin: number; activeMin: number; night: { from: string; until: string }; loadPerCpu: number };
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

let cache: { path: string; mtime: number; file: Record<string, unknown>; config?: PhiConfig; error?: string } | undefined;
/** The last config that loaded per path: a typo made while Phi runs keeps it (the health check names the problem). */
const lastGood = new Map<string, PhiConfig>();
function load(h: string) {
	const p = configPath(h);
	let mtime = -1; try { mtime = statSync(p).mtimeMs; } catch { /* absent: the defaults */ }
	if (cache && cache.path === p && cache.mtime === mtime) return cache;
	let file: Record<string, unknown> = {}, config: PhiConfig | undefined, error: string | undefined;
	try {
		if (mtime >= 0) { try { file = JSON.parse(readFileSync(p, "utf8")); } catch (e) { const at = /position \d+/.exec((e as Error).message)?.[0]; throw new Error(`${p} is not valid JSON${at ? ` (at ${at})` : ""}`); } }
		config = parseConfig(file);
	} catch (e) { error = (e as Error).message; }
	if (config) lastGood.set(p, config);
	cache = { path: p, mtime, file, config, error };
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

/** brook 12-06: a clean edit of one top-level key (checked first), keeping every other key as brook wrote it. */
function writeKey(key: "accounts" | "inspector", value: unknown, h: string): void {
	const c = load(h);
	if (c.error) throw new Error(`${c.error}; fix it, nothing was changed`);
	const next = { ...c.file, [key]: value };
	parseConfig(next);
	mkdirSync(h, { recursive: true });
	const p = configPath(h), tmp = `${p}.${process.pid}.${crypto.randomUUID()}.tmp`;
	try { writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { mode: 0o600, flag: "wx" }); renameSync(tmp, p); }
	finally { try { unlinkSync(tmp); } catch { /* renamed */ } }
	cache = undefined;
}
export const writeAccounts = (list: AccountEntry[], h = home()) => writeKey("accounts", list, h);
/** brook 12-13: Settings > Inspector saves the tabs. */
export const writeInspectorTabs = (tabs: InspectorTab[], h = home()) => writeKey("inspector", { tabs }, h);
