// @area relay/pins @speed pr
// @passes-on-base 12-26 gate flake: the test drives the clock and waits for the encryption; same behaviour checked
import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { remoteRelayWebScript } from "../../../plugins/remote/web/remote-relay-web.ts";

// A fake browser: sockets record what they send; the test controls pongs, visibility and time.
// brook 2026-12-26 ("fix two flaky page tests ... Fix the cause"): every hello is encrypted off-thread first, and a fixed
// 30 ms sleep lost to that on a busy runner. So the clock is the test's own (it moves only in pass()), and sealed() waits
// for the encryption itself: "at once" now means with no time passed at all.
function phone(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1_800_000_000_000 });
  const sockets = [], docListeners = new Map(), winListeners = new Map(), working = new Set();
  class WebSocket {
    static OPEN = 1; static CLOSED = 3;
    constructor() { this.readyState = 0; this.sent = []; sockets.push(this); }
    send(x) { this.sent.push(x); }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  const track = p => { working.add(p); const done = () => working.delete(p); p.then(done, done); return p; };
  const subtle = Object.fromEntries(["digest", "importKey", "encrypt", "decrypt"].map(k => [k, (...a) => track(crypto.subtle[k](...a))]));
  const document = { hidden: false, addEventListener: (n, f) => docListeners.set(n, f) };
  const ctx = runInNewContext(`${remoteRelayWebScript};({relayConnect, setKey:k=>{relayKey=k}})`, {
    WebSocket, document, location: { origin: "https://relay.test" }, TextEncoder, TextDecoder,
    crypto: { subtle, getRandomValues: a => crypto.getRandomValues(a), randomUUID: () => crypto.randomUUID() },
    btoa, atob, setTimeout, clearTimeout, setInterval, clearInterval, Date, EventTarget, MessageEvent, Response, Blob, DecompressionStream,
    addEventListener: (n, f) => winListeners.set(n, f), console, active: "s1",
  });
  // All crypto the page started is done, and so is the code that awaited it.
  const sealed = async () => { do { await Promise.allSettled(working); await new Promise(r => setImmediate(r)); } while (working.size); };
  const pass = async ms => { await sealed(); t.mock.timers.tick(ms); await sealed(); };
  return { ctx, sockets, document, docListeners, winListeners, sealed, pass };
}
const hellos = s => s.sent.filter(x => x !== "ping").length;

test("returning to the page asks the Mac for fresh state at once and replaces a dead socket within ~1 s", async t => {
  const p = phone(t);
  const events = p.ctx.relayConnect("k".repeat(43));
  await p.sealed();
  const s = p.sockets[0]; s.readyState = 1; s.onopen();
  await p.sealed();
  events.online = true;
  const before = hellos(s);
  assert.equal(before, 1, "opening the socket says hello");
  // Live socket: one return to the page sends a hello right away, not after a 3 s ping timeout.
  p.docListeners.get("visibilitychange")();
  await p.sealed();
  assert.equal(hellos(s), before + 1, "a hello goes out immediately so the shown session is re-sent");
  s.onmessage({ data: "pong" });
  // pageshow/focus also wake (iOS can restore a frozen page without visibilitychange); repeated wakes are coalesced.
  assert.ok(p.winListeners.has("pageshow") && p.winListeners.has("focus"));
  p.winListeners.get("focus")();
  await p.sealed();
  assert.equal(hellos(s), before + 1, "a second wake right after the first does not send again");
  await p.pass(1600);
  assert.equal(p.sockets.length, 1, "a socket that answered is kept");
  // Dead socket (no pong): a new one opens in about a second.
  p.winListeners.get("pageshow")();
  await p.pass(1400);
  assert.equal(p.sockets.length, 2, "a frozen socket is replaced quickly");
  events.close();
});

test("a socket that pongs but carries nothing from the Mac is probed and rebuilt (phone looked connected, replies never came)", async t => {
  const p = phone(t);
  const events = p.ctx.relayConnect("k".repeat(43));
  await p.sealed();
  const s = p.sockets[0]; s.readyState = 1; s.onopen();
  await p.sealed();
  events.online = true;
  events.heard = Date.now() - 30000; // Mac silent for 30 s, relay still answers pings
  let offline = 0; events.onerror = () => offline++;
  const sent = s.sent.length;
  void events.check();
  await p.sealed();
  assert.ok(s.sent.length > sent, "asks the Mac a small question");
  await p.pass(8000); // no answer within 8 s
  assert.ok(offline >= 1, "says it is reconnecting");
  assert.equal(p.sockets.length, 2, "and rebuilds the link");
  events.close();
});

// brook 11-30: "while chatting on the phone page I switch to WeChat, come back, and new messages don't appear until I close
// and reopen the page." On resume the heartbeat finds the frozen socket dead and starts its reconnect; the page's Wake
// then replaces the whole link (close + relayConnect). The old link's pending reconnect must stay dead: before, it saw the
// shared relayClosed flag reset by the new link, opened its own socket and took the global relaySocket, so the new link
// never went online and every read failed "Mac is not connected" until a reload.
test("a closed link's pending reconnect does not steal the socket from the link that replaced it (resume after WeChat)", async t => {
  const p = phone(t);
  const old = p.ctx.relayConnect("k".repeat(43));
  await p.sealed();
  const s = p.sockets[0]; s.readyState = 1; s.onopen();
  s.close = () => { s.readyState = 2; }; // a browser fires onclose a moment later, not inside close()
  old.close(); // page Wake on a link it no longer trusts: connect() closes the old link ...
  const fresh = p.ctx.relayConnect("k".repeat(43)); // ... and opens a new one
  s.readyState = 3; s.onclose({ code: 1006 }); // the old socket's onclose lands while the new link derives its key
  // the old link's reconnect fires 150 ms after its close: give it 600 ms to (wrongly) open a third socket
  await p.pass(600);
  assert.equal(p.sockets.length, 2, "only the new link opens a socket");
  fresh.close();
});
