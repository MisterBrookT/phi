// phi-rc transports (brook 12-05: "make remote control general: one remote-control unit with pluggable transports,
// Cloudflare and Tailscale both supported, chosen by config"). The hub (page, API, SSE, push, sessions) knows nothing
// transport-specific: it starts the enabled transports, asks them who is trusted, what to probe and what to report.
// A transport is self-contained in its own folder here; adding one is registerTransport(name, factory), no hub change.
// Config: ~/.phi/config.json `remote.transports` (enabled, in order; the first is the primary shown by /rc pair), plus
// per-transport settings under `remote.<name>` (docs/data-model.md). Default: ["cloudflare", "tailscale"].
import type { IncomingMessage } from "node:http";
import { configDefaults, readConfig } from "../../core/config.ts";
import { cloudflare } from "./cloudflare/index.ts";
import { tailscale } from "./tailscale/index.ts";

/** What the hub lends a transport when it starts it. */
export interface TransportHub { port: number; token: string; log(line: string): void }
/** One line of state for /rc status and the phone. */
interface TransportStatus { state: "up" | "down" | "off"; detail?: string; url?: string }
/** What the phone page pings for the path probe: an `origin` it fetches `/api/ping` on, or none = the page's own relay link. */
export interface TransportProbe { path: string; origin?: string }
/** A transport's deploy step (release --follow and the post-commit hook run it when `inputs` changed). */
export interface TransportDeploy { inputs: RegExp; script: string; kv: string }

export interface Transport {
  name: string;
  /** Plain words for /rc ("encrypted relay"). */
  label: string;
  /** Hub process: bring the link up (agents, serve check). */
  start?(hub: TransportHub): Promise<void> | void;
  /** Hub process: stop everything it started. */
  stop?(): void;
  /** Hub handoff: stop taking new work but keep live sockets answering until the new hub replaces them. */
  retire?(): void;
  /** Resolves once the link is fully up (or after maxMs). */
  linked?(maxMs?: number): Promise<void>;
  status(): Promise<TransportStatus>;
  /** The public address without any secret, or "" when not set up. */
  url(): Promise<string>;
  /** The private pairing link (secret in the fragment). Throws an Error whose message says what to fix. */
  pairUrl(hub: { port: number; token: string }): Promise<string>;
  /** A device was paired before (its secret exists). */
  paired(): boolean;
  /** Trust this request without the token (the transport authenticated it). */
  auth?(req: Pick<IncomingMessage, "headers" | "socket">): Promise<boolean>;
  /** CORS for /api/ping: may this page origin read it. */
  cors?(origin: string): boolean;
  probe?(): Promise<TransportProbe | undefined>;
  /** Mac-local dev pages this transport can show on the phone (localhost:<port> -> its https name). */
  devPages?(): Promise<{ host?: string; ports: number[]; local: string[] } | undefined>;
  deploy?: TransportDeploy;
}

export type TransportFactory = (settings: Record<string, unknown>) => Transport;
const registry = (): Map<string, TransportFactory> => ((globalThis as any).__phiTransports ??= new Map<string, TransportFactory>([["cloudflare", cloudflare], ["tailscale", tailscale]]));
/** Plug a transport in (or replace one, in tests). */
export function registerTransport(name: string, factory: TransportFactory) { registry().set(name, factory); }

export const DEFAULT_TRANSPORTS: string[] = configDefaults().remote.transports;
/** `remote` from config.json (schema-checked, merged over config-defaults.json): the enabled names in order and each one's settings. */
export function remoteConfig(config: { remote?: Record<string, any> } = readConfig()): { transports: string[]; settings: (name: string) => Record<string, unknown> } {
  const remote = config?.remote && typeof config.remote === "object" ? config.remote : {};
  const list: string[] = Array.isArray(remote.transports) ? remote.transports : DEFAULT_TRANSPORTS;
  const transports = [...new Set(list)].filter(n => registry().has(n));
  return { transports, settings: name => remote[name] && typeof remote[name] === "object" ? remote[name] : {} };
}
/** The enabled transports, primary first; `given` (tests, scripts) wins over config. */
export function enabledTransports(config?: Record<string, any>, given?: Transport[]): Transport[] {
  if (given) return given;
  const c = remoteConfig(config);
  return c.transports.map(n => registry().get(n)!(c.settings(n)));
}
/** The deploy steps of the enabled transports (release --follow, post-commit). */
export function enabledDeploys(config?: Record<string, any>): (TransportDeploy & { name: string })[] {
  return enabledTransports(config).flatMap(t => t.deploy ? [{ name: t.name, ...t.deploy }] : []);
}

/** Hub process: start each transport; a failing one only logs. Returns the hub's handle on all of them. */
export async function startTransports(list: Transport[], hub: TransportHub) {
  for (const t of list) try { await t.start?.(hub); } catch (e) { hub.log(`${t.name} did not start: ${(e as Error)?.message ?? e}`); }
  return {
    list,
    retire: () => { for (const t of list) try { t.retire?.(); } catch {} },
    stop: () => { for (const t of list) try { t.stop?.(); } catch {} },
    linked: (maxMs?: number) => Promise.all(list.map(t => t.linked?.(maxMs))).then(() => {}),
  };
}
/** The name of the transport that vouches for this request, if any. */
export async function trustedBy(list: Transport[], req: Pick<IncomingMessage, "headers" | "socket">): Promise<string | undefined> {
  for (const t of list) if (await t.auth?.(req).catch(() => false)) return t.name;
}
/** CORS headers for /api/ping: only page origins of an enabled transport may read it. */
export function probeCors(list: Transport[], origin: unknown): Record<string, string> {
  if (typeof origin !== "string" || !list.some(t => t.cors?.(origin))) return { vary: "origin" };
  return { "access-control-allow-origin": origin, "access-control-allow-methods": "GET", vary: "origin" };
}
/** What the page probes: one entry per enabled transport that offers a path. */
export async function probePaths(list: Transport[]): Promise<TransportProbe[]> {
  return (await Promise.all(list.map(t => t.probe?.().catch(() => undefined)))).filter((p): p is TransportProbe => !!p);
}
