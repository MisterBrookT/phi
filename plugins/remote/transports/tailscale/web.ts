/**
 * Local dev pages on the iPad (brook 11-02): a link the agent wrote for the Mac (localhost:3300, 127.0.0.1:3300, the LAN IP)
 * maps to the Mac's tailnet https name for that port, so the phone page can show it in the side pane.
 * Only ports Tailscale Serve already proxies tailnet-only to a loopback http port count; never Funnel, never the hub's own 443.
 */
import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { userAgent } from "../../../core/phi-home.ts";
import { tailscaleJson, tailscaleSocket } from "./cli.ts";

export type TailnetWeb = { host?: string; ports: number[]; local: string[]; previews?: Record<string, string> };

/** Public previews for Mac-local ports (~/.pi/agent/phi-remote/web-previews.json, {"3300": "https://x/?token=…"}). Kept on the Mac, sent to the paired page only. */
export function readPreviews(file = join(userAgent(), "phi-remote/web-previews.json")): Record<string, string> {
  try { const o = JSON.parse(readFileSync(file, "utf8")); return Object.fromEntries(Object.entries(o).filter(([k, v]) => /^\d+$/.test(k) && typeof v === "string" && /^https:\/\//.test(v as string))) as Record<string, string>; } catch { return {}; }
}

export function tailnetWebFrom(status: any, serve: any): TailnetWeb | undefined {
  const host = String(status?.Self?.DNSName ?? "").replace(/\.$/, "").toLowerCase();
  if (!host || status?.BackendState !== "Running") return;
  const ports: number[] = [];
  for (const [hp, web] of Object.entries(serve?.Web ?? {}) as [string, any][]) {
    const [h, p] = hp.toLowerCase().split(":"), port = Number(p);
    if (h !== host || !port || port === 443 || serve?.AllowFunnel?.[hp]) continue;
    const proxy = String(web?.Handlers?.["/"]?.Proxy ?? "");
    if (proxy === `http://127.0.0.1:${port}` || proxy === `http://localhost:${port}`) ports.push(port);
  }
  return ports.length ? { host, ports: ports.sort((a, b) => a - b), local: [] } : undefined;
}

/** The Mac's own names for itself: loopback and its private LAN addresses. */
export function localHosts(): string[] {
  const out = ["localhost", "127.0.0.1"];
  for (const list of Object.values(networkInterfaces())) for (const a of list ?? [])
    if (a.family === "IPv4" && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) out.push(a.address);
  return out;
}

/** http://<local host>:<served port>/x → https://<tailnet host>:<port>/x; anything else unchanged. */
export function mapLocalUrl(url: string, web: TailnetWeb | undefined): string {
  if (!web) return url;
  let u: URL; try { u = new URL(url); } catch { return url; }
  if (u.protocol !== "http:" || !web.local.includes(u.hostname) || !web.ports.includes(Number(u.port))) return url;
  return `https://${web.host}:${u.port}${u.pathname}${u.search}${u.hash}`;
}

let cached: { at: number; socket: string; v?: TailnetWeb } | undefined;
export async function readTailnetWeb(socket = tailscaleSocket(), now = Date.now()): Promise<TailnetWeb | undefined> {
  if (cached && cached.socket === socket && now - cached.at < 60_000) return cached.v;
  let v: TailnetWeb | undefined;
  try { v = tailnetWebFrom(await tailscaleJson(socket, ["status", "--json"]), await tailscaleJson(socket, ["serve", "status", "--json"])); if (v) v.local = localHosts(); } catch {}
  cached = { at: now, socket, v };
  return v;
}
