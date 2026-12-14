// @area relay/pins @speed pr
import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { remoteRelayWebScript } from "../../../plugins/remote/web/remote-relay-web.ts";

// A fake browser: sockets record what they send; the test controls pongs, visibility and time.
function phone() {
  const sockets = [], docListeners = new Map(), winListeners = new Map();
  class WebSocket {
    static OPEN = 1; static CLOSED = 3;
    constructor() { this.readyState = 0; this.sent = []; sockets.push(this); }
    send(x) { this.sent.push(x); }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  const document = { hidden: false, addEventListener: (n, f) => docListeners.set(n, f) };
  const ctx = runInNewContext(`${remoteRelayWebScript};({relayConnect, setKey:k=>{relayKey=k}})`, {
    WebSocket, document, location: { origin: "https://relay.test" }, crypto: globalThis.crypto, TextEncoder, TextDecoder,
    btoa, atob, setTimeout, clearTimeout, setInterval, clearInterval, EventTarget, MessageEvent, Response, Blob, DecompressionStream,
    addEventListener: (n, f) => winListeners.set(n, f), console, active: "s1",
  });
  return { ctx, sockets, document, docListeners, winListeners };
}
const tick = ms => new Promise(r => setTimeout(r, ms));
const hellos = s => s.sent.filter(x => x !== "ping").length;

test("returning to the page asks the Mac for fresh state at once and replaces a dead socket within ~1 s", async () => {
  const p = phone();
  const events = p.ctx.relayConnect("k".repeat(43));
  for (let i = 0; i < 50 && !p.sockets.length; i++) await tick(10);
  const s = p.sockets[0]; s.readyState = 1; s.onopen();
  await tick(30);
  events.online = true;
  const before = hellos(s);
  // Live socket: one return to the page sends a hello right away, not after a 3 s ping timeout.
  s.onmessage({ data: "pong" });
  p.docListeners.get("visibilitychange")();
  await tick(30);
  assert.equal(hellos(s), before + 1, "a hello goes out immediately so the shown session is re-sent");
  // pageshow/focus also wake (iOS can restore a frozen page without visibilitychange); repeated wakes are coalesced.
  assert.ok(p.winListeners.has("pageshow") && p.winListeners.has("focus"));
  p.winListeners.get("focus")();
  await tick(30);
  assert.equal(hellos(s), before + 1, "a second wake right after the first does not send again");
  // Dead socket (no pong): a new one opens in about a second.
  await tick(1600);
  p.winListeners.get("pageshow")();
  await tick(1400);
  assert.equal(p.sockets.length, 2, "a frozen socket is replaced quickly");
  events.close();
});

test("a socket that pongs but carries nothing from the Mac is probed and rebuilt (phone looked connected, replies never came)", async () => {
  const p = phone();
  const events = p.ctx.relayConnect("k".repeat(43));
  for (let i = 0; i < 50 && !p.sockets.length; i++) await tick(10);
  const s = p.sockets[0]; s.readyState = 1; s.onopen();
  await tick(30);
  events.online = true;
  events.heard = Date.now() - 30000; // Mac silent for 30 s, relay still answers pings
  let offline = 0; events.onerror = () => offline++;
  const sent = s.sent.length;
  const check = events.check();
  await tick(30);
  assert.ok(s.sent.length > sent, "asks the Mac a small question");
  await check; // no answer within 8 s
  assert.ok(offline >= 1, "says it is reconnecting");
  assert.equal(p.sockets.length, 2, "and rebuilds the link");
  events.close();
});

// brook 11-30: "while chatting on the phone page I switch to WeChat, come back, and new messages don't appear until I close
// and reopen the page." On resume the heartbeat finds the frozen socket dead and starts its reconnect; the page's Wake
// then replaces the whole link (close + relayConnect). The old link's pending reconnect must stay dead: before, it saw the
// shared relayClosed flag reset by the new link, opened its own socket and took the global relaySocket, so the new link
// never went online and every read failed "Mac is not connected" until a reload.
test("a closed link's pending reconnect does not steal the socket from the link that replaced it (resume after WeChat)", async () => {
  const p = phone();
  const old = p.ctx.relayConnect("k".repeat(43));
  for (let i = 0; i < 50 && !p.sockets.length; i++) await tick(10);
  const s = p.sockets[0]; s.readyState = 1; s.onopen();
  s.close = () => { s.readyState = 2; }; // a browser fires onclose a moment later, not inside close()
  old.close(); // page Wake on a link it no longer trusts: connect() closes the old link ...
  const fresh = p.ctx.relayConnect("k".repeat(43)); // ... and opens a new one
  s.readyState = 3; s.onclose({ code: 1006 }); // the old socket's onclose lands while the new link derives its key
  for (let i = 0; i < 50 && p.sockets.length < 2; i++) await tick(10);
  // the old link's reconnect fires 150 ms after its close: give it 600 ms to (wrongly) open a third socket
  for (let i = 0; i < 60 && p.sockets.length < 3; i++) await tick(10);
  assert.equal(p.sockets.length, 2, "only the new link opens a socket");
  fresh.close();
});
