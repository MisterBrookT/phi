// @area relay/pins @speed commit
// @passes-on-base brook 12-09 prepare for public: the example host replaces brook's real one; same behaviour checked
// brook 2026-12-04: "measure Cloudflare relay vs Tailscale from the real phone, speed and stability, over a day."
// brook 12-05 (phi-rc transports): the page probes every enabled transport's path, as /api/ping/config lists them.
// The phone pings the Mac hub over each path every 30 s (GET /api/ping, no token, Mac time only), posts the results
// (POST /api/ping/log) into phi.db path_probe; failures are rows with ok=0; scripts/path-report.mjs summarizes them.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { probeCors } from "../../../plugins/remote/transports/index.ts";
import { cloudflare } from "../../../plugins/remote/transports/cloudflare/index.ts";
import { tailscale } from "../../../plugins/remote/transports/tailscale/index.ts";
import { relayAllowed } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import probeScript from "../../../plugins/remote/web/features/path-probe/js/37-path-probe.ts";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";
import { pageRouteScript, sessionRouteScript } from "../../../plugins/remote/api/session-routes.ts";

test("hub: /api/ping answers without a token with only the time; CORS only for the relay and tailnet origins; /api/ping/log stores rows", async t => {
  const phiHome = mkdtempSync(join(tmpdir(), "probe-")), token = "probe-token-1234567890abcdef";
  const both = [cloudflare({ origin: "https://rc.example" }), tailscale({})];
  const hub = await startRemoteHub({ token, port: 0, phiHome, transports: both }); t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  const r = await fetch(`${base}/api/ping`, { headers: { origin: "https://x.tail0000.ts.net" } });
  assert.equal(r.status, 200); assert.deepEqual(Object.keys(await r.json()), ["t"]);
  assert.equal(r.headers.get("access-control-allow-origin"), "https://x.tail0000.ts.net"); assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal((await fetch(`${base}/api/ping`, { headers: { origin: "https://evil.example" } })).headers.get("access-control-allow-origin"), null);
  assert.equal(probeCors(both, "https://rc.example")["access-control-allow-origin"], "https://rc.example");
  assert.equal(probeCors([tailscale({})], "https://rc.example")["access-control-allow-origin"], undefined, "cloudflare off: its page may not read it");
  assert.equal((await fetch(`${base}/api/ping/log`, { method: "POST", body: "{}" })).status, 401, "the log needs the token");
  const log = await fetch(`${base}/api/ping/log`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ device: "iPhone", origin: "https://rc.example", rows: [
    { ts: 1000, path: "relay", ok: true, ms: 120, network: "wifi" }, { ts: 1000, path: "tailnet", ok: false, ms: 5000 }, { ts: "x", path: "relay", ok: true } ] }) });
  assert.deepEqual(await log.json(), { ok: true, n: 2 });
  const db = new DatabaseSync(join(phiHome, "phi.db"));
  assert.deepEqual(db.prepare("SELECT ts, device, path, network, origin, ok, ms FROM path_probe ORDER BY path").all().map(x => ({ ...x })), [
    { ts: 1000, device: "iPhone", path: "relay", network: "wifi", origin: "https://rc.example", ok: 1, ms: 120 },
    { ts: 1000, device: "iPhone", path: "tailnet", network: null, origin: "https://rc.example", ok: 0, ms: 5000 }]);
  for (const [p, m] of [["/api/ping", "GET"], ["/api/ping/config", "GET"], ["/api/ping/log", "POST"]]) assert.ok(relayAllowed(p, m), p);
});

const page = ({ relayOk = true, tailOk = true, paths = [{ path: "relay" }, { path: "tailnet", origin: "https://mac.tail.ts.net" }], host = "rc.example" } = {}) => {
  const posted = [], fetched = [], store = {};
  const ctx = { localStorage: store, navigator: { userAgent: "iPhone", maxTouchPoints: 5, connection: { type: "cellular" } }, location: { origin: "https://rc.example", hostname: host }, document: { hidden: false, addEventListener() {} }, performance, setTimeout, clearTimeout, setInterval() {}, JSON, Promise, Object, Math, Date, Error, paired: true,
    relayApi: async p => { if (!relayOk) throw Error("Mac did not respond"); return { t: 1 }; },
    fetch: async u => { fetched.push(u); if (!tailOk) throw TypeError("Load failed"); return { ok: true, json: async () => ({ t: 1 }) }; },
    api: async (p, o) => { if (p === "/api/ping/config") return { paths }; posted.push([p, JSON.parse(o.body)]); return { ok: true }; } };
  vm.createContext(ctx); vm.runInContext(pageRouteScript + sessionRouteScript + probeScript + ";this.probeOnce=probeOnce;this.probeOn=probeOn", ctx);
  return { ctx, posted, fetched, store };
};

test("page: one probe hits both paths and posts both rows with device, origin and network", async () => {
  const { ctx, posted, fetched, store } = page();
  await ctx.probeOnce();
  assert.deepEqual(fetched, ["https://mac.tail.ts.net/api/ping"]);
  const [path, b] = posted[0]; assert.equal(path, "/api/ping/log");
  assert.equal(b.device, "iPhone"); assert.equal(b.origin, "https://rc.example");
  assert.deepEqual(b.rows.map(r => [r.path, r.ok, r.network]).sort(), [["relay", true, "cellular"], ["tailnet", true, "cellular"]]);
  assert.equal(store.phiProbeQueue, "[]");
});

test("page: a failed path is a row with ok=false; the toggle off stops probing", async () => {
  const { ctx, posted } = page({ tailOk: false });
  await ctx.probeOnce();
  assert.deepEqual(posted[0][1].rows.map(r => [r.path, r.ok]).sort(), [["relay", true], ["tailnet", false]]);
  const off = page(); off.store.phiPathProbe = "0"; await off.ctx.probeOnce(); assert.equal(off.posted.length, 0);
  const js = remoteAppHtml.match(/<script>([\s\S]*)<\/script>/)[1]; assert.doesNotThrow(() => new vm.Script(js), "the whole page script parses (no name clash)");
  assert.match(remoteAppHtml, /function probeRow\(/); assert.match(remoteAppHtml, /append\(probeRow\(\)\)/);
});

test("page: probes exactly the paths the hub lists (only tailscale enabled: no relay row; a fake third transport: its row)", async () => {
  const only = page({ paths: [{ path: "tailnet", origin: "https://mac.tail.ts.net" }] });
  await only.ctx.probeOnce();
  assert.deepEqual(only.posted[0][1].rows.map(r => r.path), ["tailnet"]);
  const three = page({ paths: [{ path: "relay" }, { path: "tailnet", origin: "https://mac.tail.ts.net" }, { path: "carrier", origin: "https://pigeon.example" }] });
  await three.ctx.probeOnce();
  assert.deepEqual(three.posted[0][1].rows.map(r => r.path).sort(), ["carrier", "relay", "tailnet"]);
  assert.deepEqual(three.fetched.sort(), ["https://mac.tail.ts.net/api/ping", "https://pigeon.example/api/ping"]);
});

// brook 2026-12-05: "the nightly is red" - flow-document-browser's page on 127.0.0.1 pinged the real tailnet Mac
// (ERR_CONNECTION_RESET). A page on loopback is the Mac or a test, not the phone: it never probes.
test("page: on a loopback origin nothing is probed", async () => {
  for (const host of ["127.0.0.1", "localhost"]) { const { ctx, posted, fetched } = page({ host }); await ctx.probeOnce(); assert.deepEqual([posted.length, fetched.length], [0, 0], host); }
});
