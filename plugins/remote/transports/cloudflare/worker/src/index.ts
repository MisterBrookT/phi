import { remoteIconPng, remoteIconSvg, remoteManifest } from "../../../../web/remote-web.ts";
import { remoteServiceWorker, pinSigninHtml } from "../../../../web/remote-sw.ts";
import { relayPage, relayV2Page, pageBuildId } from "./build-id.ts";
import { pageFor } from "../../../../web/build.ts";
import { webFrameHtml, webFrameHeaders } from "../../../../web/web-frame.ts";
import { pageUpdateScript } from "../../../../web/remote-relay-web.ts";
import { termAsset } from "../../../../web/term/assets.ts";

// Build id: the page checks /version when it comes back to the screen and reloads itself when a newer
// page is deployed, so a home-screen app that stays open never keeps running old code.
const page = relayPage();
const build = pageBuildId(page + relayV2Page());
// Blue/green (brook 11-17): this same Worker runs twice, as pix-relay-blue and pix-relay-green (worker/slot/), behind the
// router (worker/router/). The page knows its slot (PHI_SLOT) so its sockets stay on it until /version says another is live.
const withBuild = (p: string) => p.replace("<script>", `<script>\nconst PHI_BUILD=${JSON.stringify(build)};const PHI_SLOT="__PHI_SLOT__";\n${pageUpdateScript}\n`);
// brook 12-12: the device's "New page" switch (cookie phiPage) picks the page at /; /v1/ and /v2/ always serve one. The relay has
// no Mac config, so a device that never chose gets today's page.
const html = withBuild(page), htmlV2 = withBuild(relayV2Page());
const slotOf = (env: any) => /^(blue|green)$/.test(env?.PHI_SLOT ?? "") ? env.PHI_SLOT as string : "";
const text = (body: string, type: string, headers: Record<string, string> = {}) => new Response(body, { headers: {
  "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000", ...headers,
} });

export default {
  fetch(request: Request, env: any) {
    const url = new URL(request.url);
    if (/^\/(v[12]\/?)?$/.test(url.pathname)) {
      const v = url.pathname.startsWith("/v") ? url.pathname.slice(1, 3) : pageFor(request.headers.get("cookie") ?? undefined, false);
      const nonce = crypto.randomUUID().replace(/-/g, "");
      return text((v === "v2" ? htmlV2 : html).replace("__PHI_SLOT__", slotOf(env)).replace(/<script(?=[\s>])/g, `<script nonce="${nonce}"`), "text/html; charset=utf-8", {
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self' data: wss://${url.host} https://*.ts.net:*; img-src 'self' data: blob:; media-src 'self' blob:; manifest-src 'self'; worker-src 'self'; frame-src https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.replace(/'none'$/, v === "v1" && url.pathname !== "/" ? "'self'" : "'none'"),
      });
    }
    if (url.pathname === "/version") { const b = url.searchParams.get("b"), d = url.searchParams.get("d"); if (b && d) console.log(`page build=${b.slice(0, 20)} diag=${(url.searchParams.get("d") ?? "").slice(0, 300)}`); const slot = slotOf(env), live = request.headers.get("x-phi-live"); return text(JSON.stringify(slot ? { build, slot, live: live === "blue" || live === "green" ? live : slot } : { build }), "application/json"); }
    // HTML previews (brook 11-23): an empty sandboxed frame; the phone posts the Mac's self-contained bundle into it.
    if (url.pathname === "/phi-frame") return new Response(webFrameHtml, { headers: webFrameHeaders });
    if (url.pathname === "/sw.js") return text(remoteServiceWorker, "text/javascript", { "service-worker-allowed": "/" });
    if (url.pathname.startsWith("/term/")) { const a = termAsset(url.pathname); return a ? new Response(a.body, { headers: { "content-type": a.type, "cache-control": "public, max-age=86400" } }) : new Response("not found", { status: 404 }); }
    if (url.pathname === "/icon.svg") return text(remoteIconSvg, "image/svg+xml");
    if (url.pathname === "/icon.png") return new Response(remoteIconPng, { headers: { "content-type": "image/png", "cache-control": "public, max-age=3600" } });
    if (url.pathname === "/manifest.webmanifest") return text(remoteManifest, "application/manifest+json");
    // A Mac page opened directly (no service worker yet): the relay cannot open it (only pi-rc holds the key), so it serves the
    // sign-in page, which installs the worker and reloads; from then on the worker carries /pin/ through pi-rc (dashkit 11-06).
    if (/^\/pin\/\d{2,5}(\/|$)/.test(url.pathname)) return text(pinSigninHtml, "text/html; charset=utf-8", { "cache-control": "no-store", "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" });
    const route = url.pathname.match(/^\/socket\/([a-f0-9]{64})\/(agent|phone)$/);
    if (!route) return new Response("Not found", { status: 404 });
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("WebSocket required", { status: 426 });
    if (route[2] === "phone" && request.headers.get("origin") !== url.origin) return new Response("Wrong origin", { status: 403 });
    // brook 11-25 (half a second per request): a room is placed where it is first created and never moves; the old rooms
    // answered a ping in ~480 ms (up to 1.6 s) from Tokyo's edge. Phone and Mac are both in East Asia: create rooms there.
    return env.ROOMS.get(env.ROOMS.idFromName(`${route[1]}:apac`), { locationHint: "apac" }).fetch(request);
  },
};

/** Routes opaque encrypted frames only. No key, plaintext, or transcript is stored here. */
export class Room {
  private state: any;
  constructor(state: any) { this.state = state; state.setWebSocketAutoResponse?.(new WebSocketRequestResponsePair("ping", "pong")); }
  fetch(request: Request) {
    const role = new URL(request.url).pathname.split("/").pop() as "agent" | "phone";
    // A phone that slept or lost signal leaves a socket the relay still counts. Refusing new phones ("Room full") then locked
    // brook out until those died. Instead the newest phone wins: drop the least recently heard ones.
    if (role === "phone") {
      // Phones ping every 15 s. One silent for 45 s is dead (slept, lost signal): drop it. Never drop live phones for a
      // newcomer (that made open pages kick each other off in a loop); allow up to 8 live ones.
      const heard = (ws: WebSocket) => (ws as any).deserializeAttachment?.()?.heard ?? 0;
      let phones = this.state.getWebSockets("phone");
      for (const old of phones) if (Date.now() - heard(old) > 45_000) { try { old.close(4000, "silent"); } catch {} }
      phones = phones.filter((ws: WebSocket) => Date.now() - heard(ws) <= 45_000);
      if (phones.length >= 8) return new Response("Room full", { status: 429 });
    }
    if (role !== "phone") for (const old of this.state.getWebSockets(role)) old.close(1000, "replaced");
    const pair = new WebSocketPair();
    this.state.acceptWebSocket(pair[1], [role]);
    try { (pair[1] as any).serializeAttachment?.({ heard: Date.now() }); } catch {}
    if (role === "agent") this.signal("agent-online");
    else pair[1].send(JSON.stringify({ signal: this.state.getWebSockets("agent").length ? "agent-online" : "agent-offline" }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  private signal(value: string) {
    for (const phone of this.state.getWebSockets("phone")) {
      try { phone.send(JSON.stringify({ signal: value })); } catch {}
    }
  }
  webSocketClose(socket: WebSocket) {
    for (const role of ["agent"]) if (this.state.getTags(socket).includes(role) && !this.state.getWebSockets(role).some((other: WebSocket) => other !== socket && other.readyState === WebSocket.OPEN)) this.signal(`${role}-offline`);
  }
  webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    try { (socket as any).serializeAttachment?.({ heard: Date.now() }); } catch {}
    if (typeof data !== "string" || data.length > 2_000_000) { socket.close(1009, "frame too large"); return; }
    // Phone frames go to the hub agent; its frames go to the phones.
    const fromPhone = (this.state.getTags(socket) ?? []).includes("phone");
    for (const peer of fromPhone ? this.state.getWebSockets("agent") : this.state.getWebSockets("phone")) {
      try { peer.send(data); } catch { peer.close(1011, "send failed"); }
    }
  }
}
