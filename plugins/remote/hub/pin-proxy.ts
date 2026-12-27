// Mac-local pages on the phone (brook 11-05): the phone page's service worker turns /pin/<port>/<path> into
// POST /api/pin-proxy, which fetches http://127.0.0.1:<port><path> here. Only ports of links brook's sessions posted in
// the last day (sessionPorts), or a share link's own port (share-links.ts, `ports`), are reachable, so the phone cannot
// use this to probe other local services. ("pin" here is the URL prefix only; the artifact pins were removed 11-24.)
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { quietly } from "../../core/stale.ts";

const pinProxyLimit = 1_200_000;
const pinGzipFrom = 200_000;
/** A bigger file goes in pieces (VS Code's main script is 14 MB, 3.9 MB zipped); the rest waits here for a minute. */
const PIECE = 1_000_000, pinMost = 40_000_000;
const rest = new Map<string, { port: number; bytes: Buffer }>();

// The two limits of session links, fixed in code: brook 11-09 keeps the knobs (config.json) at 10 (tests/core/flow-decisions.test.mjs).
export const AUTO_LINK_HOURS = 24, AUTO_LINK_MAX = 8;
/** Why a port is never proxied, whoever asks: the hub itself (it holds every session) and system ports. */
const HUB_PORT = 8787;
const refused = (port: number, blocked: number[] = []) => port < 1024 || port === HUB_PORT || blocked.includes(port);
const LOCAL_LINK = /\bhttp:\/\/(?:localhost|127\.0\.0\.1):(\d{2,5})(?![\d.])/g;

/**
 * Ports of localhost links that brook's own sessions wrote recently (brook 11-13: a link a session posts should just
 * open on the iPad, no pin step). Only http on localhost/127.0.0.1, only messages newer than AUTO_LINK_HOURS, at
 * most AUTO_LINK_MAX ports (newest win). These ports are read-only: GET and HEAD.
 * Known limit: the page loads on the phone page's own origin (/pin/<port>/), so its scripts could read the pairing key.
 * That is accepted for pages brook's sessions serve on his Mac; a sandboxed origin is a later item.
 */
export function sessionPorts(messages: { text?: string; timestamp?: number }[], now = Date.now(), blocked: number[] = []): Set<number> {
  const max = AUTO_LINK_MAX, from = now - AUTO_LINK_HOURS * 3600_000, seen = new Map<number, number>();
  for (const m of messages) {
    const at = Number(m?.timestamp);
    if (!Number.isFinite(at) || at < from || at > now + 60_000 || typeof m.text !== "string") continue;
    for (const hit of m.text.matchAll(LOCAL_LINK)) { const port = Number(hit[1]); if (port <= 65535 && !refused(port, blocked)) seen.set(port, Math.max(seen.get(port) ?? 0, at)); }
  }
  return new Set([...seen].sort((x, y) => y[1] - x[1]).slice(0, max).map(([port]) => port));
}

export async function pinProxy(input: any, opts: { ports?: () => Set<number>; autoPorts?: () => Set<number>; blocked?: number[]; fetcher?: typeof fetch } = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  const port = Number(input?.port), path = String(input?.path ?? "/"), method = String(input?.method ?? "GET").toUpperCase();
  // `ports`: full access (GET, HEAD, POST) to exactly these ports, e.g. one an action opened.
  const granted = Number.isInteger(port) && !refused(port, opts.blocked) && !!opts.ports?.().has(port);
  const auto = !granted && Number.isInteger(port) && !refused(port, opts.blocked) && !!opts.autoPorts?.().has(port);
  if (!granted && !auto) return { status: 403, body: { error: "link expired: no session posted this Mac page in the last day" } };
  if (!path.startsWith("/") || path.startsWith("//") || !["GET", "HEAD", "POST"].includes(method)) return { status: 400, body: { error: "bad request" } };
  if (auto && method === "POST") return { status: 405, body: { error: "read-only link" } };
  if (input?.piece) {
    const held = rest.get(String(input.piece.id)), i = Number(input.piece.i);
    if (!held || held.port !== port || !Number.isInteger(i) || i < 1) return { status: 410, body: { error: "this file is no longer held; load it again" } };
    return { status: 200, body: { data: held.bytes.subarray(i * PIECE, (i + 1) * PIECE).toString("base64") } };
  }
  // A dev server that listens only on IPv6 (vite, next) refuses 127.0.0.1: try ::1 once.
  const base = opts.fetcher ?? fetch;
  const fetcher: typeof fetch = async (url, init) => { try { return await base(url, init); } catch (e) { if (opts.fetcher) throw e; return base(String(url).replace("127.0.0.1", "[::1]"), init); } };
  try {
    const r = await fetcher(`http://127.0.0.1:${port}${path}`, { method, cache: "no-store", body: method === "POST" ? String(input?.body ?? "") : undefined, redirect: "manual", signal: AbortSignal.timeout(12_000) });
    let bytes = Buffer.from(await r.arrayBuffer()), enc: string | undefined;
    // A big page (an experiments table, 3 MB of HTML) travels gzipped; the phone's service worker unzips it (brook 11-09).
    // Only workers that say gz:1 can unzip; an older one keeps the plain bytes (or the 413).
    if (input?.gz && bytes.length > pinGzipFrom) { bytes = await promisify(gzip)(bytes); enc = "gzip"; }
    const cache = r.headers.get("cache-control") ?? "", about = { status: r.status, type: r.headers.get("content-type") ?? "", ...(cache ? { cache } : {}), ...(enc ? { enc } : {}) };
    if (input?.pieces && bytes.length > pinProxyLimit && bytes.length <= pinMost) {
      const id = randomUUID(); rest.set(id, { port, bytes }); setTimeout(quietly(() => rest.delete(id)), 60_000).unref();
      return { status: 200, body: { ...about, data: bytes.subarray(0, PIECE).toString("base64"), more: { id, n: Math.ceil(bytes.length / PIECE) } } };
    }
    if (bytes.length > pinProxyLimit) return { status: 413, body: { error: "page too large for the phone link" } };
    return { status: 200, body: { ...about, data: bytes.toString("base64") } };
  } catch { return { status: 502, body: { error: "the Mac page is not running" } }; }
}
