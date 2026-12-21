// Cloudflare transport: the relay Worker (worker/, blue/green slots behind a router) serves the page and forwards sealed
// frames; the hub holds one agent socket per slot (relay-agent.ts) plus the share-link agents (share-links.ts).
// Pairing = `<origin>/#key=<relay key>`; the key never leaves the QR link. Settings: config `remote.cloudflare.origin`.
import { existsSync } from "node:fs";
import { readConfig } from "../../../core/config.ts";
import type { Transport } from "../types.ts";
import { readRelayKey, relayKeyPath, relayOrigin, startRelayAgents } from "./relay-agent.ts";
import { startShareAgents } from "./share-links.ts";

/** What the Worker bundles: a change here redeploys it (release --follow, post-commit). */
export const RELAY_INPUTS = /^(plugins\/remote\/transports\/cloudflare\/worker\/|plugins\/remote\/web\/|plugins\/[a-z-]+\/web\.ts$|plugins\/[a-z-]+\/web\/|plugins\/core\/installed\.ts$|plugins\/core\/(subagent-line|live-line|strip-line|hub-plugin)\.ts$|plugins\/core\/config-defaults\.json$)/;

/** The relay origin from config `remote.cloudflare.origin` (scripts, share links), "" when unset or invalid. */
export function cloudflareOrigin(config: Record<string, any> = readConfig()): string {
  try { return relayOrigin(config?.remote?.cloudflare ?? {}); } catch { return ""; }
}

export function cloudflare(settings: Record<string, unknown>, keyPath = (settings.keyPath as string | undefined) ?? relayKeyPath): Transport {
  let agents: ReturnType<typeof startRelayAgents> | undefined, shares: ReturnType<typeof startShareAgents> | undefined, last = "";
  const origin = () => { try { return relayOrigin(settings); } catch { return ""; } };
  return {
    name: "cloudflare", label: "encrypted relay",
    async start(hub) {
      const o = relayOrigin(settings);
      if (!o) { hub.log("cloudflare: no remote.cloudflare.origin; relay off"); return; }
      if (!existsSync(keyPath)) { hub.log("cloudflare: no relay key yet (run /rc pair); relay off"); return; }
      agents = startRelayAgents({ origin: o, secret: await readRelayKey(keyPath), localBase: `http://127.0.0.1:${hub.port}`, localToken: hub.token, onState: s => { last = s; hub.log(`relay ${s}`); } });
      agents.ready.catch(() => {});
      shares = startShareAgents({ origin: o, log: hub.log });
    },
    retire: () => agents?.retire(),
    stop: () => { agents?.stop(); shares?.stop(); agents = shares = undefined; },
    async linked(maxMs = 15_000) { if (!agents) return; const end = Date.now() + maxMs; while (Date.now() < end && !agents.allUp()) await new Promise(r => setTimeout(r, 100)); },
    async status() {
      const o = origin();
      if (!o) return { state: "off", detail: "no remote.cloudflare.origin in ~/.phi/config.json" };
      if (!existsSync(keyPath)) return { state: "off", detail: "not paired (run /rc pair)", url: o };
      if (!agents) return { state: "up", detail: "the phi-hub service holds the relay link", url: o };
      return { state: agents.allUp() ? "up" : "down", detail: last || "connecting", url: o };
    },
    url: async () => origin(),
    async pairUrl() {
      const o = relayOrigin(settings);
      if (!o) throw Error("No relay configured. Set remote.cloudflare.origin in ~/.phi/config.json.");
      return `${o}/#key=${encodeURIComponent(await readRelayKey(keyPath))}`;
    },
    paired: () => !!origin() && existsSync(keyPath),
    cors: page => !!origin() && page === origin(),
    // The page probes the relay over its own paired socket (relayApi); no origin to fetch.
    probe: async () => origin() ? { path: "relay" } : undefined,
    deploy: { inputs: RELAY_INPUTS, script: "scripts/deploy-relay.mjs", kv: "relay" },
  };
}
