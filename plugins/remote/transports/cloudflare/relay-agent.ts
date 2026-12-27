import { quiet, quietly, quietlyVoid } from "../../../core/stale.ts";
import { singleInterval, singleTimeout } from "../../../core/single-timer.ts";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmod, mkdir, rename, writeFile } from "node:fs/promises";
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { phiHome, userAgent } from "../../../core/phi-home.ts";
import { createRequire } from "node:module";
import { readRemoteToken } from "../../../core/hub-paths.ts";
import { pluginRelayAllowed } from "../../../core/hub-plugin.ts";
import { relayPorts } from "./relay-ports.ts";
import { termRelayAllowed } from "../../hub/term-proxy.ts";

/** Turns (user messages and everything after) a phone gets per session at first; older ones load on request. */

/** Largest phone request body: text plus one resized photo (see remote-web image target). */
export const relayRequestLimit = 1_300_000;
/** Cloudflare Worker frame cap in worker/src/index.ts. */
export const relayFrameLimit = 2_000_000;
export const relayKeyPath = join(userAgent(), "phi-remote", "relay-key");
/** The relay origin: config `remote.cloudflare.origin` (the env PHI_REMOTE_RELAY_URL wins, for tests), or "" when not set up.
 * No shared relay is bundled with Phi: a self-hosted origin is an explicit local choice. */
export function relayOrigin(settings: { origin?: unknown } = {}): string {
  const origin = process.env.PHI_REMOTE_RELAY_URL ?? settings.origin;
  if (origin === undefined || origin === "") return "";
  if (typeof origin !== "string") throw Error("remote.cloudflare.origin needs an HTTPS origin");
  const url = new URL(origin);
  const loop = url.protocol === "http:" && url.hostname === "127.0.0.1";
  if (!(url.protocol === "https:" || loop) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw Error("remote.cloudflare.origin needs an HTTPS origin");
  return url.origin;
}
const digest = (prefix: string, secret: string) => createHash("sha256").update(prefix + secret).digest();
export const relayRoom = (secret: string) => digest("room:", secret).toString("hex");
export const sealRelayFrame = (secret: string, value: unknown) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", digest("key:", secret), iv);
  // Compress before encrypting (ciphertext does not compress): chat JSON shrinks ~4x on the phone link.
  const data = Buffer.concat([cipher.update(deflateRawSync(JSON.stringify(value))), cipher.final(), cipher.getAuthTag()]);
  return JSON.stringify({ iv: iv.toString("base64url"), z: 1, data: data.toString("base64url") });
};
export const openRelayFrame = (secret: string, frame: string): any => {
  const value = JSON.parse(frame);
  const iv = Buffer.from(value.iv, "base64url");
  const data = Buffer.from(value.data, "base64url");
  if (iv.length !== 12 || data.length < 16 || data.length > 2_000_000) throw Error("Invalid encrypted frame");
  const decipher = createDecipheriv("aes-256-gcm", digest("key:", secret), iv);
  decipher.setAuthTag(data.subarray(-16));
  const plain = Buffer.concat([decipher.update(data.subarray(0, -16)), decipher.final()]);
  return JSON.parse((value.z === 1 ? inflateRawSync(plain, { maxOutputLength: 20_000_000 }) : plain).toString("utf8"));
};

/** The phone's link log (brook 11-17 outage the Mac never saw): the page sends its ring of link events when it reconnects;
 * the agent itself appends them, tagged iPhone/iPad, to ~/.phi/phone-link.log (no hub route). */
const phoneLinkPath = () => join(phiHome(), "phone-link.log");
export function writePhoneLink(body: string, file = phoneLinkPath()): number {
  const v = JSON.parse(body || "{}"), device = v?.device === "iPad" ? "iPad" : "iPhone", build = String(v?.build ?? "").slice(0, 20);
  const events = (Array.isArray(v?.events) ? v.events : []).slice(-200).filter((e: any) => Number.isFinite(e?.t) && typeof e?.e === "string");
  if (!events.length) return 0;
  mkdirSync(dirname(file), { recursive: true });
  try { if (statSync(file).size > 500_000) renameSync(file, file + ".1"); } catch {}
  appendFileSync(file, events.map((e: any) => JSON.stringify({ at: new Date(e.t).toISOString(), device, build, ...Object.fromEntries(Object.entries(e).filter(([k]) => k !== "t").map(([k, x]) => [k, typeof x === "string" ? x.slice(0, 80) : x])) })).join("\n") + "\n");
  return events.length;
}

export const relayAllowed = (url: string, method: string) => { const path = String(url).split("?")[0]; return (path === "/api/ping" && method === "GET") || (path === "/api/ping/config" && method === "GET") || (path === "/api/theme" && method === "GET") || (path === "/api/ping/log" && method === "POST") || (path === "/api/usage" && method === "POST") || (path === "/api/frame-check" && method === "GET") || (path === "/api/pin-proxy" && method === "POST") || (path === "/api/web-map" && method === "GET") || path === "/api/push" && (method === "GET" || method === "POST") || path === "/api/here" && method === "GET" || method === "GET" && (path === "/api/sessions" || /^\/api\/sessions\/[a-zA-Z0-9_-]+$/.test(path) || /^\/api\/sessions\/[a-zA-Z0-9_-]+\/media\/[a-f0-9]{64}$/.test(path) || /^\/api\/sessions\/[a-zA-Z0-9_-]+\/(files|preview|file\/thumb|file\/source)$/.test(path) || /^\/api\/sessions\/[a-zA-Z0-9_-]+\/(helper|job)\/[a-zA-Z0-9_-]+$/.test(path)) || method === "POST" && /^\/api\/sessions\/[a-zA-Z0-9_-]+\/(prompt|command|abort|action|icon|file\/save|file\/create|file\/image|file\/upload|file\/chunk)$/.test(path)
  || pluginRelayAllowed(path, method) || termRelayAllowed(path, method)
  || method === "GET" && (path === "/api/folders" || path === "/api/links" || path === "/api/clipboard" || path === "/api/past" || path === "/api/memory" || path === "/api/memory/file") || method === "POST" && (path === "/api/launch" || path === "/api/resume" || path === "/api/stopped/remove" || path === "/api/learn"); };

/** Which way the relay socket goes. Two failures in a row on one route switch to the other; success keeps it. */
export function relayRouter(start: "proxy" | "direct" = process.env.https_proxy || process.env.HTTPS_PROXY ? "proxy" : "direct") {
  let route = start, fails = 0;
  return {
    pick: () => route,
    ok: () => { fails = 0; },
    fail: () => { if (++fails >= 2) { route = route === "proxy" ? "direct" : "proxy"; fails = 0; } },
  };
}
// Pi sends fetch/WebSocket through the proxy (undici's global dispatcher). A direct socket needs undici's own WebSocket with a
// plain Agent: Node's built-in WebSocket ignores a dispatcher from another undici copy.
let undici: any, agent: unknown;
const directSocket = (url: string): WebSocket => { undici ??= createRequire(import.meta.url)("undici"); agent ??= new undici.Agent(); return new undici.WebSocket(url, { dispatcher: agent }); };
export const relaySocket = (url: string, route: string): WebSocket => route === "direct" ? directSocket(url) : new WebSocket(url);
/** Pages of the Mac at an address of their own (port-tickets.ts). */
interface PageTickets { page(body: string): Promise<{ status: number; body?: unknown; error?: string }>; code<T>(answer: T): T }
export function startRemoteRelayAgent(options: { origin: string; secret: string; localBase: string; localToken: string; onState?: (state: string) => void; heartbeatMs?: number; streamQuietMs?: number; router?: ReturnType<typeof relayRouter>; slot?: string; requests?: Map<string, Promise<unknown>>; tickets?: PageTickets }) {
  const { origin, secret, localBase, localToken } = options;
  const relayRoute = options.router ?? relayRouter();
  const parsed = new URL(origin);
  if (!(parsed.protocol === "https:" || parsed.protocol === "http:" && parsed.hostname === "127.0.0.1") || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) throw Error("Phi Remote relay must be an HTTPS origin (or loopback for tests)");
  let running = true, socket: WebSocket | undefined, stream: AbortController | undefined, retry: ReturnType<typeof setTimeout> | undefined;
  let connected = false;
  const beatMs = options.heartbeatMs ?? 15_000;
  // The hub writes ": ping" every 5 s, so 20 s of silence means the local stream is stuck.
  const streamQuietMs = options.streamQuietMs ?? 20_000;
  let resolveReady!: () => void, rejectReady!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const readyTimer = setTimeout(quietly(() => { if (!connected) rejectReady(Error("Could not reach the Phi Remote relay. Check your Mac's network.")); }), 10_000);
  // Cache completed/in-flight request IDs: a replay must never submit a prompt twice.
  // Shared across the blue and green sockets: a phone that retries on the other slot gets the same answer.
  const requests = options.requests ?? new Map<string, Promise<unknown>>();
  const send = (message: unknown) => { if (socket?.readyState === WebSocket.OPEN) socket.send(sealRelayFrame(secret, message)); };
  // Terminal tabs over the relay (brook 12-11): the phone opens a stream (term-open), the agent opens the hub's tab socket on
  // loopback and forwards its output as term frames (cut to fit the Worker's frame cap); term-in is typed input.
  const terms = new Map<string, WebSocket>();
  const termFrame = (message: { kind?: string; sid?: unknown; data?: unknown; path?: unknown }) => {
    const sid = String(message.sid ?? "").slice(0, 100);
    // Input right after term-open can beat the loopback socket's open: it waits for it (a reconnect flushes typed keys at once).
    if (message.kind === "term-in") { const t = terms.get(sid); if (typeof message.data !== "string" || !t) return; if (t.readyState === WebSocket.OPEN) t.send(message.data); else if (t.readyState === WebSocket.CONNECTING) { const d = message.data; t.addEventListener("open", () => t.send(d), { once: true }); } return; }
    if (message.kind === "term-close") { terms.get(sid)?.close(); terms.delete(sid); return; }
    if (!/^\/api\/term\/ws\/\d+(\?from=-?\d+)?$/.test(String(message.path)) || terms.has(sid)) return;
    const path = String(message.path), t = new WebSocket(localBase.replace(/^http/, "ws") + path + (path.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(localToken));
    terms.set(sid, t);
    t.addEventListener("message", quietly((e: MessageEvent) => { const d = String(e.data); for (let i = 0; i < d.length || i === 0; i += 256_000) send({ kind: "term", sid, data: d.slice(i, i + 256_000) }); }));
    t.addEventListener("close", quietly((e: CloseEvent) => { if (terms.get(sid) === t) { terms.delete(sid); send({ kind: "term-close", sid, code: e.code }); } }));
  };
  const ports = relayPorts({ base: localBase, token: localToken, send });
  const closeTerms = () => { ports.close(); for (const t of terms.values()) try { t.close(); } catch {} terms.clear(); };
  const local = async (path: string, method = "GET", body?: string) => fetch(localBase + path, {
    method, body: method === "POST" ? body : undefined,
    headers: { authorization: `Bearer ${localToken}`, "content-type": "application/json" },
    // Previews may convert a document (LibreOffice, up to 90 s); everything else answers fast.
    signal: AbortSignal.timeout(/\/preview\?/.test(path) ? 120_000 : 15_000),
  });
  // On hello: the list and plugin events (4u…). The phone then asks "after <its cursor>" for the session it shows.
  const publishSessions = async () => {
    const json = async (path: string) => { try { const r = await local(path); return r.ok ? await r.json() : undefined; } catch { return undefined; } };
    const [sessions, extras] = await Promise.all([json("/api/sessions") as Promise<{ id: string }[] | undefined>, json("/api/extras") as Promise<[string, unknown][] | undefined>]);
    if (!sessions) return;
    send({ kind: "event", event: "sessions", data: sessions });
    for (const [event, data] of extras ?? []) send({ kind: "event", event, data });
  };
  // The hub's event stream can end (hub handed to a newer Pi, hub restart) or stall while the relay socket stays up.
  // Then the phone looked connected but got nothing (10-27: replies missing for an hour). So: re-listen until the socket
  // ends, abandon a stream silent for longer than 3 hub pings, and resend the list + shown session after each gap.
  const listen = async (controller: AbortController) => {
    let first = true;
    while (!controller.signal.aborted) {
      if (!first) { options.onState?.("events reconnect"); await publishSessions().catch(() => {}); }
      first = false;
      await listenOnce(controller);
      if (!controller.signal.aborted) await new Promise(r => setTimeout(r, Math.min(1000, streamQuietMs / 4)));
    }
  };
  const listenOnce = async (outer: AbortController) => {
    const controller = new AbortController();
    const stop = () => controller.abort();
    outer.signal.addEventListener("abort", stop);
    let heard = Date.now();
    const watch = singleInterval(`relay-stream:${options.origin}:${options.slot ?? ""}`, quietly(() => { if (Date.now() - heard > streamQuietMs) { options.onState?.("events stalled"); controller.abort(); } }), Math.max(20, streamQuietMs / 4));
    try {
      const res = await fetch(localBase + `/api/events?token=${encodeURIComponent(localToken)}`, { signal: controller.signal });
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = "";
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        heard = Date.now();
        buffer += decoder.decode(value, { stream: true });
        let end: number;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, end); buffer = buffer.slice(end + 2);
          const type = block.match(/^event: ([\w-]+)$/m)?.[1];
          const data = block.match(/^data: (.+)$/m)?.[1];
          if (type && data) { try { send({ kind: "event", event: type, data: JSON.parse(data) }); } catch {} }
        }
        if (buffer.length > 2_000_000) buffer = "";
      }
    } catch { /* Local stream is cancelled on disconnect. */ }
    finally { clearInterval(watch); outer.signal.removeEventListener("abort", stop); }
  };
  const connect = () => {
    if (!running) return;
    const url = origin.replace(/^https:/, "wss:").replace(/^http:/, "ws:").replace(/\/$/, "") + `/socket/${relayRoom(secret)}/agent` + (options.slot ? `?slot=${encodeURIComponent(options.slot)}` : "");
    // Route: through the system proxy (Clash) or straight out. When one keeps failing, try the other, so a broken proxy
    // (10-26: the Clash line to the relay host was down for 2 h) cannot cut brook off from his Mac.
    const route = relayRoute.pick();
    socket = relaySocket(url, route);
    options.onState?.(`route ${route}`);
    // A socket that never opened, or dropped within a minute, counts against its route.
    let openedAt = 0;
    socket.addEventListener("open", () => { openedAt = Date.now(); });
    socket.addEventListener("close", () => { if (!openedAt || Date.now() - openedAt < 60_000) relayRoute.fail(); else relayRoute.ok(); });
    let heartbeat: ReturnType<typeof setInterval> | undefined, lastPong = Date.now();
    const current = socket;
    // After sleep or a network change the socket can look open while the relay has dropped it.
    // The relay answers "ping" itself; no answer within 45 s means reconnect.
    socket.addEventListener("open", () => { lastPong = Date.now(); heartbeat = singleInterval(`relay-beat:${options.origin}:${options.slot ?? ""}`, quietly(() => {
      // close() waits for the relay's close reply, which a dead link never sends: abandon it and reconnect now.
      if (Date.now() - lastPong > beatMs * 3) { options.onState?.("stale"); abandon(); return; }
      try { current.send("ping"); } catch {}
    }), beatMs); });
    socket.addEventListener("close", () => clearInterval(heartbeat));
    socket.addEventListener("open", () => { connected = true; clearTimeout(readyTimer); resolveReady(); options.onState?.("connected"); stream = new AbortController(); void quiet(() => listen(stream!)); });
    socket.addEventListener("message", quietlyVoid(async (event: MessageEvent) => {
      try {
        if (event.data === "pong") { lastPong = Date.now(); return; }
        const message = openRelayFrame(secret, String(event.data));
        if (message.kind === "hello") { await publishSessions(); return; }
        if (message.kind === "term-open" || message.kind === "term-in" || message.kind === "term-close") { termFrame(message); return; }
        if (ports.frame(message)) return;
        if (message.kind !== "request" || typeof message.id !== "string" || message.id.length > 100 || typeof message.body !== "string") return;
        if (message.path === "/api/phone-link" && message.method === "POST") { let n = 0; try { n = writePhoneLink(message.body); } catch {} send({ kind: "response", id: message.id, status: 200, body: { ok: true, n } }); return; }
        if (options.tickets && message.path === "/api/port-ticket" && message.method === "POST") { send({ kind: "response", id: message.id, ...await options.tickets.page(message.body) }); return; }
        // Answer instead of staying silent, so an older Mac shows "reload Pi" rather than a timeout.
        if (!relayAllowed(message.path, message.method)) { send({ kind: "response", id: message.id, status: 404, error: "This Mac's Phi is older than the phone. Reload Pi on the Mac." }); return; }
        if (message.body.length > relayRequestLimit) { send({ kind: "response", id: message.id, status: 413, error: "Message and image are too large to send" }); return; }
        if (!requests.has(message.id)) {
          requests.set(message.id, (async () => {
            try {
              const response = await local(message.path, message.method, message.body);
              let body = await response.json() as { error?: string };
              if (response.ok && message.path === "/api/code") body = options.tickets?.code(body) ?? body;
              return { kind: "response", id: message.id, status: response.status, body, error: response.ok ? undefined : body.error };
            } catch { return { kind: "response", id: message.id, status: 503, error: "Mac hub unavailable" }; }
          })());
          if (requests.size > 256) requests.delete(requests.keys().next().value!);
        }
        send(await requests.get(message.id));
        // Preview pieces are up to 1.4 MB each: answer, then forget (a replay just reads the piece again).
        if (/\/preview\?/.test(message.path) || message.path === "/api/pin-proxy" && !/"method":"POST"/.test(message.body)) requests.delete(message.id);
      } catch { /* Never act on unauthenticated or malformed frames. */ }
    }));
    let ended = false;
    const ended1 = (delay: number) => { if (ended) return; ended = true; clearInterval(heartbeat); closeTerms(); options.onState?.("closed"); stream?.abort(); if (running && socket === current) retry = singleTimeout(`relay-retry:${options.origin}:${options.slot ?? ""}`, quietly(connect), delay); };
    const abandon = () => { relayRoute.fail(); ended1(0); try { (current as any).terminate?.() ?? current.close(); } catch {} };
    socket.addEventListener("close", () => ended1(1_500));
    // 11-09 21:02: after a relay deploy the sockets fired "error" and never "close", so no reconnect ever came. An error
    // ends this socket like a close does (ended1 runs once either way).
    socket.addEventListener("error", () => { options.onState?.("error"); if (!openedAt) relayRoute.fail(); ended1(1_500); try { current?.close(); } catch {} });
  };
  connect();
  // Hub handoff (brook 11-17): the socket stays open and keeps answering until the new hub's socket replaces it in the
  // relay Room, but it never reconnects (that would push the new socket out) and stops relaying the event stream.
  const retire = () => { running = false; clearTimeout(readyTimer); clearTimeout(retry); stream?.abort(); };
  return { ready, retire, up: () => socket?.readyState === WebSocket.OPEN, stop: () => { running = false; clearTimeout(readyTimer); clearTimeout(retry); stream?.abort(); socket?.close(); } };
}

/** Blue/green relay (brook 11-17): the router at the origin answers /slots. Then hold one agent socket in every slot, so a
 * phone moving to the newly live slot finds the Mac already there. An older relay (404) keeps today's single socket. */
export async function relaySlots(origin: string, fetcher: typeof fetch = fetch): Promise<string[] | undefined> {
  try {
    const r = await fetcher(origin.replace(/\/$/, "") + "/slots", { cache: "no-store", signal: AbortSignal.timeout(8_000) } as any);
    if (!r.ok) return undefined;
    const v = await r.json() as { slots?: unknown };
    return Array.isArray(v?.slots) && v.slots.length && v.slots.every(s => typeof s === "string" && /^[a-z]{1,16}$/.test(s)) ? v.slots as string[] : undefined;
  } catch { return undefined; }
}
type AgentOptions = Parameters<typeof startRemoteRelayAgent>[0];
export function startRelayAgents(options: Omit<AgentOptions, "slot" | "router" | "requests"> & { probeMs?: number; fetcher?: typeof fetch; route?: () => ReturnType<typeof relayRouter>; okMs?: number }) {
  const requests = new Map<string, Promise<unknown>>();
  const route = options.route ?? (() => relayRouter());
  let running = true, slots: string[] | undefined, probe: ReturnType<typeof setTimeout> | undefined;
  // Until /slots answers, one plain socket (the live slot, or an old single relay), exactly as before. A failed /slots
  // (proxy hiccup at hub start) is retried every 15 s, not 5 min: 11-17 20:21 the Mac sat on one socket after a restart.
  let agents: { slot?: string; agent: ReturnType<typeof startRemoteRelayAgent> }[] = [{ agent: startRemoteRelayAgent({ ...options, requests, router: route() }) }];
  const ready = agents[0].agent.ready;
  const check = async () => {
    if (!running || slots) return;
    const found = await relaySlots(options.origin, options.fetcher);
    if (!running) return;
    if (!found) { probe = singleTimeout(`relay-probe:${options.origin}`, quietlyVoid(check), options.probeMs ?? 15_000); return; }
    slots = found;
    options.onState?.(`slots ${found.join(",")}`);
    const next = found.map(slot => ({ slot, agent: startRemoteRelayAgent({ ...options, slot, requests, router: route(), onState: s => options.onState?.(`${slot} ${s}`) }) }));
    for (const n of next) n.agent.ready.catch(() => {});
    // The plain socket goes once a slot socket is up (the live slot's Room replaces it anyway).
    await Promise.any(next.map(n => n.agent.ready)).catch(() => {});
    const old = agents; agents = next;
    for (const o of old) o.agent.stop();
    if (!running) for (const n of next) n.agent.stop();
  };
  void quiet(check);
  // Every 10 min a line in relay.log naming the slots whose socket is up ("relay ok blue,green"), so a quiet log still
  // shows when the Mac side was fine (brook 11-17: the 10:58Z outage left no Mac-side trace either way).
  const okLine = () => { const up = agents.filter(a => a.agent.up()).map(a => a.slot ?? "plain"); options.onState?.(up.length ? `ok ${up.join(",")}` : "down (no slot socket open)"); };
  const okTimer = singleInterval(`relay-ok:${options.origin}`, quietly(okLine), options.okMs ?? 600_000); (okTimer as any).unref?.();
  // Every socket the Mac means to hold is open: one per slot once /slots answered.
  const allUp = () => !!slots && agents.length > 0 && agents.every(a => a.slot && a.agent.up());
  return { ready, slots: () => slots, allUp, retire: () => { running = false; clearInterval(okTimer); clearTimeout(probe); for (const a of agents) a.agent.retire(); }, stop: () => { running = false; clearInterval(okTimer); clearTimeout(probe); for (const a of agents) a.agent.stop(); } };
}

export async function readRelayKey(path = relayKeyPath) { return readRemoteToken(path); }

/** Replace the pairing secret atomically; previously scanned phones can no longer reconnect. */
export async function rotateRelayKey(path = relayKeyPath) {
  const key = randomBytes(32).toString("base64url");
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(temporary, key + "\n", { mode: 0o600 });
  await rename(temporary, path);
  await chmod(path, 0o600);
  return key;
}
