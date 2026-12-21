import { readConfig } from "../../../core/config.ts";
import { relayOrigin } from "./relay-agent.ts";
export function cloudflareOrigin(config: Record<string, any> = readConfig()): string {
  try { return relayOrigin(config?.remote?.cloudflare ?? {}); } catch { return ""; }
}
