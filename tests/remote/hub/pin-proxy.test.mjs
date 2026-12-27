// @area relay/pins @speed commit
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { pinProxy } from "../../../plugins/remote/hub/pin-proxy.ts";
import { relayAllowed } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { remoteServiceWorker } from "../../../plugins/remote/web/remote-sw.ts";

// brook 2026-11-24: the artifact pins (pins.json) are gone; only ports the caller grants (a share link) or sessions posted are proxied.
test("only granted loopback ports are proxied; no pins.json default", async t => {
  const srv = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<h1>Experiments ${req.url}</h1>`); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r)); t.after(() => srv.close());
  const port = srv.address().port;
  const ports = () => new Set([port]);
  const ok = await pinProxy({ port, path: "/runs?x=1" }, { ports });
  assert.equal(ok.status, 200); assert.equal(ok.body.status, 200); assert.match(ok.body.type, /html/);
  assert.equal(Buffer.from(ok.body.data, "base64").toString(), "<h1>Experiments /runs?x=1</h1>");
  assert.equal((await pinProxy({ port: 8787, path: "/" }, { ports })).status, 403, "hub port is not granted");
  assert.equal((await pinProxy({ port, path: "/" })).status, 403, "nothing granted: no access");
  assert.equal((await pinProxy({ port, path: "//evil" }, { ports })).status, 400);
  assert.ok(relayAllowed("/api/pin-proxy", "POST"));
  assert.match(remoteServiceWorker, /phiPin/);
});

test("pin pages are never cached: each fetch reaches the Mac page, and the worker answers no-store (brook 11-06, old Exp 112)", async t => {
  let n = 0;
  const srv = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" }); res.end(`v${++n}`); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r)); t.after(() => srv.close());
  const port = srv.address().port, ports = () => new Set([port]);
  const a = await pinProxy({ port, path: "/x112" }, { ports }), b = await pinProxy({ port, path: "/x112" }, { ports });
  assert.deepEqual([a, b].map(r => Buffer.from(r.body.data, "base64").toString()), ["v1", "v2"]);
  // What the worker may keep (12-27: files marked unchanging for a month, never a page): tests/remote/web/flow-pin-sockets.test.mjs
  assert.match(remoteServiceWorker, /"cache-control":"no-store"/);
});

test("regression (brook 11-09, deploy gate 'page too large for the phone link'): a 3 MB pinned page travels gzipped and the phone worker unzips it", async t => {
  const { gunzipSync } = await import("node:zlib");
  const big = "<main><table>" + "<tr><td>exp</td><td>0.123</td></tr>".repeat(100_000) + "</table></main>";
  const srv = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(big); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r)); t.after(() => srv.close());
  const port = srv.address().port;
  const r = await pinProxy({ port, path: "/", gz: 1 }, { ports: () => new Set([port]) });
  assert.equal((await pinProxy({ port, path: "/" }, { ports: () => new Set([port]) })).status, 413, "an old worker without gz:1 never gets zipped bytes");
  assert.ok(big.length > 3_000_000);
  assert.equal(r.status, 200, r.body.error);
  assert.equal(r.body.enc, "gzip");
  assert.equal(gunzipSync(Buffer.from(r.body.data, "base64")).toString(), big);
  assert.match(remoteServiceWorker, /body,gz:1,/);
  assert.match(remoteServiceWorker, /r\.enc==="gzip"[^;]*DecompressionStream\("gzip"\)/);
  const small = await pinProxy({ port: 1, path: "/" }, { ports: () => new Set([1]) });
  assert.notEqual(small.body.enc, "gzip");
});

// brook 11-13: a localhost link one of his sessions posted opens on the iPad with no pin step.
test("session links: a recent localhost link opens read-only; old links, the hub, system ports and other hosts do not", async t => {
  const { sessionPorts } = await import("../../../plugins/remote/hub/pin-proxy.ts");
  const srv = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(req.method); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r)); t.after(() => srv.close());
  const port = srv.address().port, now = Date.now(), H = 3600_000;
  const msgs = [
    { text: `Dev server: http://localhost:${port}/app and http://127.0.0.1:${port}`, timestamp: now - H },
    { text: "old http://localhost:4111", timestamp: now - 25 * H },
    { text: "hub http://localhost:8787 low http://localhost:80 tls https://localhost:4222 lan http://192.168.1.5:4333 other http://example.com:4444 trick http://localhost:4555.evil.com http://127.0.0.1:45556666", timestamp: now },
    { text: "no time http://localhost:4666" },
  ];
  assert.deepEqual([...sessionPorts(msgs, now)], [port]);
  const autoPorts = () => sessionPorts(msgs, now), none = () => new Set();
  const get = await pinProxy({ port, path: "/app" }, { ports: none, autoPorts });
  assert.equal(get.status, 200); assert.equal(Buffer.from(get.body.data, "base64").toString(), "GET");
  assert.equal((await pinProxy({ port, path: "/", method: "HEAD" }, { ports: none, autoPorts })).status, 200);
  assert.equal((await pinProxy({ port, path: "/", method: "POST", body: "x" }, { ports: none, autoPorts })).status, 405, "session links are read-only");
  assert.equal((await pinProxy({ port, path: "/", method: "POST", body: "x" }, { ports: () => new Set([port]), autoPorts })).status, 200, "a pinned port keeps POST");
  const old = await pinProxy({ port: 4111, path: "/" }, { ports: none, autoPorts });
  assert.equal(old.status, 403); assert.match(old.body.error, /link expired/);
  // Refused whoever lists them, pins included.
  for (const p of [8787, 80, 1023]) assert.equal((await pinProxy({ port: p, path: "/" }, { ports: () => new Set([p]), autoPorts: () => new Set([p]) })).status, 403, `port ${p}`);
  assert.equal((await pinProxy({ port, path: "/" }, { ports: () => new Set([port]), blocked: [port] })).status, 403, "the hub's own port, wherever it listens");
});

test("session links: at most 8 ports, newest win; 24 hours", async () => {
  const { sessionPorts, AUTO_LINK_HOURS, AUTO_LINK_MAX } = await import("../../../plugins/remote/hub/pin-proxy.ts");
  assert.deepEqual([AUTO_LINK_HOURS, AUTO_LINK_MAX], [24, 8]);
  const now = Date.now(), msgs = Array.from({ length: 12 }, (_, i) => ({ text: `http://localhost:${5000 + i}`, timestamp: now - i * 60_000 }));
  assert.deepEqual([...sessionPorts(msgs, now)], [5000, 5001, 5002, 5003, 5004, 5005, 5006, 5007]);
});

test("a dev server that listens only on IPv6 (::1) is reached too", async t => {
  const srv = createServer((req, res) => res.end("v6"));
  try { await new Promise((r, j) => { srv.once("error", j); srv.listen(0, "::1", r); }); } catch { return t.skip("no IPv6 loopback here"); }
  t.after(() => srv.close());
  const port = srv.address().port, r = await pinProxy({ port, path: "/" }, { ports: () => new Set([port]) });
  assert.equal(r.status, 200); assert.equal(Buffer.from(r.body.data, "base64").toString(), "v6");
});
