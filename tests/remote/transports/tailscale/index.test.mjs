// @area relay/pins @speed commit
// brook 12-04: "the phi page over Tailscale asks for an access token; that is redundant, the tailnet already authenticates
// the device and user." The hub trusts the Tailscale-User-Login header from tailscale serve (loopback only, owner only,
// never Funnel); the relay path keeps the token.
import test from "node:test";
import assert from "node:assert/strict";
import { startRemoteHub } from "../../../../plugins/remote/hub/remote-hub.ts";
import { tailnetTrusted, tailscale } from "../../../../plugins/remote/transports/tailscale/index.ts";

const owner = "owner@example.com", token = "tailnet-auth-token-1234567890abcdef";
const start = async t => { const hub = await startRemoteHub({ token, port: 0, transports: [tailscale({ owner })] }); t.after(() => hub.close()); return `http://127.0.0.1:${hub.port}`; };

test("loopback + owner header: page, API, event stream and push open without the token", async t => {
  const base = await start(t), h = { "tailscale-user-login": owner, "tailscale-user-name": "Owner" };
  const page = await fetch(base + "/", { headers: h });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /window\.phiTrusted=1/);
  assert.equal((await fetch(base + "/api/sessions", { headers: h })).status, 200);
  assert.notEqual((await fetch(base + "/api/push", { headers: h })).status, 401);
  const ac = new AbortController(); const ev = await fetch(base + "/api/events", { headers: h, signal: ac.signal });
  assert.equal(ev.status, 200); ac.abort();
});

test("wrong login, Funnel header, or no header: 401; the token still works (relay path)", async t => {
  const base = await start(t);
  assert.equal((await fetch(base + "/api/sessions", { headers: { "tailscale-user-login": "other@example.com" } })).status, 401);
  assert.equal((await fetch(base + "/api/sessions", { headers: { "tailscale-user-login": owner, "tailscale-funnel-request": "?1" } })).status, 401);
  assert.equal((await fetch(base + "/api/sessions")).status, 401);
  assert.equal((await fetch(base + "/api/sessions", { headers: { authorization: `Bearer ${token}` } })).status, 200);
  assert.doesNotMatch(await (await fetch(base + "/")).text(), /window\.phiTrusted=1/);
});

test("the header is never trusted on a non-loopback connection, nor without a known owner", () => {
  const headers = { "tailscale-user-login": owner };
  assert.equal(tailnetTrusted({ headers, socket: { remoteAddress: "100.64.0.5" } }, owner), false);
  assert.equal(tailnetTrusted({ headers, socket: { remoteAddress: "192.168.1.9" } }, owner), false);
  assert.equal(tailnetTrusted({ headers, socket: { remoteAddress: "127.0.0.1" } }, undefined), false);
  assert.equal(tailnetTrusted({ headers, socket: { remoteAddress: "::1" } }, owner), true);
});
