// Blue/green router (brook 11-17: "when blue one is okay, then switch the old one to green one like within 1 seconds").
// It keeps the old worker name and domain and almost never changes. The page and sockets live in two slot Workers
// (pix-relay-blue, pix-relay-green: worker/src/index.ts deployed twice). KV `live` names the slot that serves new requests;
// a socket may ask for a slot (?slot=) so the Mac can hold one in each and the phone can move over without a gap.
import { Passkeys, passkeyRoute } from "./passkeys.ts";
import { pagesOf, portHost } from "../src/port-name.ts";
// The Durable Object class must be exported from the entry file (wrangler.jsonc binds it by name).
export { Passkeys };
const SLOTS = ["blue", "green"] as const;
export type Slot = typeof SLOTS[number];
const isSlot = (v: unknown): v is Slot => v === "blue" || v === "green";

/** Live slot from KV, cached 1 s per isolate. KV itself may lag a flip by up to ~60 s at some edges; that only delays the
 * move (both slots keep running), it never drops a link. */
let cache: { at: number; live: Slot } | undefined;
export async function liveSlot(env: any, now = Date.now()): Promise<Slot> {
  if (cache && now - cache.at < 1000) return cache.live;
  let v: unknown; try { v = await env.LIVE.get("live"); } catch {}
  const live = isSlot(v) ? v : cache?.live ?? "blue";
  cache = { at: now, live };
  return live;
}
export const resetLiveCache = () => { cache = undefined; };

/** Which slot serves this request: ?slot= when valid (sockets; the deploy also previews the new slot's page), else the live one. */
const pickSlot = (url: URL, live: Slot): Slot => { const s = url.searchParams.get("slot"); return isSlot(s) ? s : live; };

export default {
  async fetch(request: Request, env: any) {
    const url = new URL(request.url);
    const live = await liveSlot(env), forward = (slot: Slot) => { const headers = new Headers(request.headers); headers.set("x-phi-live", live); return env[slot === "blue" ? "BLUE" : "GREEN"].fetch(new Request(request, { headers })); };
    // An address of a Mac page (src/port-host.ts) has no /slots and no passkeys here; its ?slot= is the page's own.
    if (portHost(url, env) !== undefined) return forward(live);
    if (url.pathname === "/slots") return new Response(JSON.stringify({ live, slots: SLOTS, pages: pagesOf(env)?.pages }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    if (url.pathname.startsWith("/socket/")) {
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("WebSocket required", { status: 426 });
      if (/\/phone$/.test(url.pathname) && request.headers.get("origin") !== url.origin) return new Response("Wrong origin", { status: 403 });
    }
    // Passkeys live here, not in a slot: one store on the relay domain that a deploy never touches (brook 12-07).
    if (url.pathname.startsWith("/passkey/")) return passkeyRoute(request, env);
    return forward(pickSlot(url, live));
  },
};
