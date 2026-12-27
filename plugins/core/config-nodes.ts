// brook 12-10 (repo split, PR 2): the config building blocks a plugin needs to add its own keys: node types, builders,
// check and merge. A plugin's config part (plugins/<name>/config.ts, found by plugins/core/installed.ts) imports only
// this file; config-schema.ts assembles the base keys and the installed parts into one schema.

export type Node =
	| { t: "obj"; fields: Record<string, Node>; what?: string; complete?: boolean; unit?: boolean; open?: boolean }
	| { t: "list"; of: Node; what: string; unique?: boolean; min?: number }
	| { t: "enum"; values: readonly string[]; what: string }
	| { t: "num"; lo: number; hi: number; int?: boolean; what: string }
	| { t: "bool"; what: string }
	| { t: "str"; re: RegExp; like: string; what: string };

export const obj = (fields: Record<string, Node>, what?: string, complete = false): Node => ({ t: "obj", fields, what, complete });
/** An object plugins add keys to: a key this program does not know may be another one's, so it is kept and reported (unknownKeys), not refused. */
export const open = (fields: Record<string, Node>): Node => ({ t: "obj", fields, open: true });
export const list = (of: Node, what: string, o: { unique?: boolean; min?: number } = {}): Node => ({ t: "list", of, what, ...o });
export const oneOf = (values: readonly string[], what: string): Node => ({ t: "enum", values, what });
export const num = (lo: number, hi: number, what: string, int = false): Node => ({ t: "num", lo, hi, int, what });
export const bool = (what: string): Node => ({ t: "bool", what });
export const str = (re: RegExp, like: string, what: string): Node => ({ t: "str", re, like, what });

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const hhmm = (what: string) => str(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM", what);

export interface ModelRef { provider: string; family: string; version: string }
export interface CatalogModel { provider: string; id: string }
/** What a plugin adds to the base config: top-level keys, knobs, model roles (with their defaults), the models it
 * serves (for version "newest") and providers that take fast mode. */
export interface ConfigPart {
	fields?: Record<string, Node>;
	knobs?: Record<string, Node>;
	defaults?: Record<string, unknown>;
	roles?: Record<string, ModelRef>;
	catalog?: () => CatalogModel[];
	fastProviders?: Record<string, "anthropic" | "google" | "openai">;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export const want = (n: Node): string => n.t === "obj" && n.unit ? `{${Object.keys(n.fields).join(", ")}}` : n.t === "enum" ? `one of ${n.values.join(", ")}` : n.t === "num" ? `${n.int ? "a whole number" : "a number"} ${n.lo}-${n.hi}`
	: n.t === "bool" ? "true or false" : n.t === "str" ? n.like : n.t === "list" ? `a list of ${want(n.of)}${n.unique ? " without repeats" : ""}` : "an object";

const fail = (path: string, why: string): never => { throw new Error(`config.json ${path || "(top)"}: ${why}`); };
const at = (path: string, k: string) => path ? `${path}.${k}` : k;
function checkObj(n: Extract<Node, { t: "obj" }>, v: unknown, path: string) {
	if (!isObj(v)) fail(path, "must be an object");
	if (!n.open) for (const k of Object.keys(v as object)) if (!(k in n.fields)) fail(at(path, k), "unknown key");
	for (const [k, f] of Object.entries(n.fields)) {
		if (k in (v as object)) check(f, (v as any)[k], at(path, k)); else if (n.complete) fail(at(path, k), "missing");
	}
}
function checkList(n: Extract<Node, { t: "list" }>, v: unknown, path: string) {
	if (!Array.isArray(v)) fail(path, `must be ${want(n)}`);
	const a = v as unknown[];
	if (a.length < (n.min ?? 0)) fail(path, `must have at least ${n.min} item`);
	a.forEach((x, i) => check(n.of, x, `${path}[${i}]`));
	if (n.unique && new Set(a.map(x => JSON.stringify(x))).size !== a.length) fail(path, "has a repeat");
}
const leafOk = (n: Node, v: unknown) => n.t === "enum" ? n.values.includes(v as string) : n.t === "bool" ? typeof v === "boolean"
	: n.t === "num" ? typeof v === "number" && Number.isFinite(v) && v >= n.lo && v <= n.hi && (!n.int || Number.isInteger(v))
	: n.t === "str" && typeof v === "string" && n.re.test(v);

/** Throws `config.json <path>: <problem>` for the first bad key. */
export function check(n: Node, v: unknown, path: string): void {
	if (n.t === "obj") return checkObj(n, v, path);
	if (n.t === "list") return checkList(n, v, path);
	if (!leafOk(n, v)) fail(path, `must be ${want(n)}`);
}

/** The value without its bad parts: a wrong value (a list counts as one) or an unknown key is left out and named to `warn`. */
export function keepGood(n: Node, v: unknown, path: string, warn: (problem: string) => void): unknown {
	if (n.t === "obj" && isObj(v)) return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => {
		const f = n.fields[k];
		if (!f) { warn(`${at(path, k)}: unknown key`); return []; }
		const good = keepGood(f, x, at(path, k), warn);
		return good === undefined ? [] : [[k, good]];
	}));
	try { check(n, v, path); return v; } catch (e) { warn((e as Error).message.replace(/^config\.json /, "")); return undefined; }
}

/** The paths of the unknown keys that were kept (in `open` objects), sorted. */
export function unknownKeys(n: Node, v: unknown, path = ""): string[] {
	if (n.t !== "obj" || !isObj(v)) return [];
	return Object.entries(v).flatMap(([k, x]) => k in n.fields ? unknownKeys(n.fields[k]!, x, at(path, k)) : [at(path, k)]).sort();
}

/** Defaults under the file: objects merge key by key, lists and values replace. */
export function merge(d: unknown, f: unknown): unknown {
	if (!isObj(d) || !isObj(f)) return f === undefined ? structuredClone(d) : structuredClone(f);
	const out: Record<string, unknown> = structuredClone(d);
	for (const [k, v] of Object.entries(f)) out[k] = merge(d[k], v);
	return out;
}

