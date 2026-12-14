// Tailscale transport: `tailscale serve` (tailnet only, never Funnel) proxies https://<mac>.<tailnet>.ts.net to the hub.
// Settings: config `remote.tailscale.{socket, owner}` (docs/tailscale.md).
// Tailnet identity instead of the token (brook 12-04): a request that came through `tailscale serve` carries
// Tailscale-User-Login, set by tailscaled. The hub accepts it without the token only when the connection is from loopback
// (the serve proxy), it is not a Funnel request, and the login is the owner's (`remote.tailscale.owner`, else the Self user
// of `tailscale status --json`). A local process could forge the header on 127.0.0.1, but it can already read the token
// file, so that adds no power. Non-loopback connections never get the header trusted.
import type { IncomingMessage } from "node:http";
import type { Transport } from "../index.ts";
import { remoteTokenPath } from "../../../core/hub-paths.ts";
import { existsSync } from "node:fs";
import { serveUrl, tailscaleJson, tailscaleSocket, type Command } from "./cli.ts";
import { readTailnetWeb } from "./web.ts";

const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** True when this request is the tailnet owner coming through tailscale serve. */
export function tailnetTrusted(req: Pick<IncomingMessage, "headers" | "socket">, owner: string | undefined): boolean {
  if (!owner || !loopback.has(req.socket.remoteAddress ?? "")) return false;
  if (req.headers["tailscale-funnel-request"] !== undefined) return false;
  const login = req.headers["tailscale-user-login"];
  return typeof login === "string" && login.toLowerCase() === owner.toLowerCase();
}

/** A value of `tailscale status --json` for a minute (no tailscale: undefined). */
function cachedStatus(socket: string, command?: Command) {
  let cached: { at: number; v?: any } | undefined;
  return async (now = Date.now()) => {
    if (cached && now - cached.at < 60_000) return cached.v;
    const v = await tailscaleJson(socket, ["status", "--json"], command).catch(() => undefined);
    cached = { at: now, v };
    return v;
  };
}

export function tailscale(settings: Record<string, unknown>, opts: { command?: Command; tokenPath?: string } = {}): Transport {
  const socket = tailscaleSocket(settings), status = cachedStatus(socket, opts.command);
  let port = 0;
  const owner = async () => {
    if (typeof settings.owner === "string" && settings.owner.includes("@")) return settings.owner;
    const s = await status(), login = s?.User?.[String(s?.Self?.UserID)]?.LoginName;
    return typeof login === "string" && login.includes("@") ? login : undefined;
  };
  const host = async () => { const s = await status(); const h = String(s?.Self?.DNSName ?? "").replace(/\.$/, "").toLowerCase(); return h && s?.BackendState === "Running" ? `https://${h}` : ""; };
  return {
    name: "tailscale", label: "private tailnet",
    // The serve check: is the hub behind a private Serve route? Logged once at start; /rc status asks again.
    async start(hub) { port = hub.port; try { hub.log(`tailscale: serving ${await serveUrl(port, socket, { command: opts.command })}`); } catch (e) { hub.log(`tailscale: ${(e as Error).message}`); } },
    stop() { port = 0; },
    async status() {
      try { const url = await serveUrl(port || 8787, socket, { command: opts.command }); return { state: "up", url }; }
      catch (e) { return { state: "down", detail: (e as Error).message }; }
    },
    url: host,
    async pairUrl(hub) { return `${await serveUrl(hub.port, socket, { setup: true, command: opts.command })}#token=${encodeURIComponent(hub.token)}`; },
    paired: () => existsSync(opts.tokenPath ?? remoteTokenPath),
    async auth(req) { return !!req.headers["tailscale-user-login"] && tailnetTrusted(req, await owner()); },
    cors: page => /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(:\d+)?$/.test(page),
    probe: async () => { const origin = await host(); return origin ? { path: "tailnet", origin } : undefined; },
    devPages: () => readTailnetWeb(socket),
  };
}
