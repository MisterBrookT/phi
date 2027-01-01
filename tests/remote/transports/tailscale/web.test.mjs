// @area relay/pins @speed pr
// @passes-on-base 2027-01-02 only the order of the clean-up changed: the browser closes before the hub
import test from "node:test";
import assert from "node:assert/strict";
import { startRemoteHub } from "../../../../plugins/remote/hub/remote-hub.ts";
import { tailnetWebFrom, mapLocalUrl } from "../../../../plugins/remote/transports/tailscale/web.ts";

const host = "mac.tail1.ts.net";
test("tailnet routes: only tailnet-only Serve ports that proxy to the same loopback port; never Funnel or the hub's 443", () => {
  const status = { BackendState: "Running", Self: { DNSName: host + "." } };
  const serve = { Web: {
    [`${host}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:8787" } } },
    [`${host}:3300`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3300" } } },
    [`${host}:4000`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:4000" } } },
    [`${host}:5000`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:9999" } } },
  }, AllowFunnel: { [`${host}:4000`]: true } };
  const web = { ...tailnetWebFrom(status, serve), local: ["localhost", "127.0.0.1", "192.0.2.10"] };
  assert.deepEqual(web.ports, [3300]);
  for (const u of ["http://localhost:3300/docs?a=1#x", "http://127.0.0.1:3300/docs?a=1#x", "http://192.0.2.10:3300/docs?a=1#x"])
    assert.equal(mapLocalUrl(u, web), `https://${host}:3300/docs?a=1#x`);
  for (const u of ["http://localhost:4000/", "http://example.com:3300/", "https://localhost:3300/", "http://8.8.8.8:3300/"]) assert.equal(mapLocalUrl(u, web), u);
  assert.equal(tailnetWebFrom({ BackendState: "Stopped", Self: { DNSName: host } }, serve), undefined);
});

for (const viewport of [{ width: 402, height: 874 }, { width: 1180, height: 820 }, { width: 1920, height: 1080 }]) test(`phone: a localhost/LAN dev link opens in the pane at the Mac's tailnet https name (${viewport.width}px)`, async t => {
  const { chromium } = await import("playwright"); let browser; // closed before the hub: a request of the page while the hub was gone failed the test (2027-01-02)
  const token = "tailnet-token-1234567890abcdef";
  const hub = await startRemoteHub({ token, port: 0, devPages: async () => ({ host, ports: [3300], local: ["localhost", "127.0.0.1", "192.0.2.10"] }), webPreviews: () => ({ "3300": "https://kairos.example/?token=tk1" }) }); t.after(async () => { await browser?.close(); await hub.close(); });
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "w", named: true, cwd: "/tmp", busy: false, messages: [{ id: "m", role: "assistant", text: "hi" }] }) });
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport, hasTouch: true });
  await page.route("https://rc.test/**", async r => { const u = new URL(r.request().url()); const res = await fetch(base + u.pathname + u.search, { method: r.request().method(), headers: { authorization: r.request().headers().authorization ?? "" } });
    await r.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain", body: Buffer.from(await res.arrayBuffer()) }); });
  await page.route(`https://${host}:3300/**`, r => r.fulfill({ status: 200, contentType: "text/html", body: "kairos" }));
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`https://rc.test/#token=${token}`);
  await page.waitForFunction(() => typeof openWebTab === "function" && tailnetWeb);
  const opened = await page.evaluate(async () => { let got = null; window.newTab = (...a) => { got = a; return null; }; await openWebTab("http://192.0.2.10:3300/docs/kairos", "Kairos local"); return got; });
  assert.equal(opened, null, "no new tab");
  await page.waitForFunction(h => document.querySelector("#wsPane iframe.ws-web")?.getAttribute("src") === `https://${h}:3300/docs/kairos`, host);
  
  // The same link tapped in the chat opens as a tab too.
  await page.evaluate(() => { document.getElementById("messages").insertAdjacentHTML("beforeend", '<a id="kl" href="http://localhost:3300/x">Kairos local</a>'); });
  await page.evaluate(() => document.getElementById("kl").click());
  await page.waitForFunction(h => document.querySelector("#wsPane iframe.ws-web")?.getAttribute("src") === `https://${h}:3300/x`, host);
  // This device is not on Tailscale: silently switch to the public preview (same path, preview token kept), never a note.
  await page.unroute(`https://${host}:3300/**`);
  await page.route(`https://${host}:3300/**`, r => r.abort("addressunreachable"));
  await page.route("https://kairos.example/**", r => r.fulfill({ status: 200, contentType: "text/html", body: "<h1>Kairos docs</h1>" }));
  await page.evaluate(() => openWebTab("http://192.0.2.10:3300/docs/kairos?x=1", "Kairos local"));
  await page.waitForFunction(() => document.querySelector("#wsPane iframe.ws-web")?.getAttribute("src") === "https://kairos.example/docs/kairos?token=tk1&x=1", null, { timeout: 8000 });
  
  if (viewport.width !== 1920) await page.screenshot({ path: `.shots/kairos-preview-${viewport.width}.png` });
  await page.evaluate(() => { });
  // A link the tailnet does not serve keeps the new-tab fallback.
  const other = await page.evaluate(async () => { let got = null; window.newTab = (...a) => { got = a; return null; }; await openWebTab("http://192.0.2.10:4100/", "x"); return got?.[0]; });
  assert.equal(other, "http://192.0.2.10:4100/");
});

test("phone with no tailnet route: a Kairos local link opens its public preview in a tab, no note", async t => {
  const { chromium } = await import("playwright"); let browser; // closed before the hub: a request of the page while the hub was gone failed the test (2027-01-02)
  const token = "tailnet-token-1234567890abcdef";
  const hub = await startRemoteHub({ token, port: 0, devPages: async () => undefined, webPreviews: () => ({ "3300": "https://kairos.example/?token=tk1" }) }); t.after(async () => { await browser?.close(); await hub.close(); });
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "w", named: true, cwd: "/tmp", busy: false, messages: [{ id: "m", role: "assistant", text: "hi" }] }) });
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  await page.route("https://rc.test/**", async r => { const u = new URL(r.request().url()); const res = await fetch(base + u.pathname + u.search, { headers: { authorization: r.request().headers().authorization ?? "" } });
    await r.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain", body: Buffer.from(await res.arrayBuffer()) }); });
  await page.route("https://kairos.example/**", r => r.fulfill({ status: 200, contentType: "text/html", body: "ok" }));
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`https://rc.test/#token=${token}`);
  await page.waitForFunction(() => typeof tailnetWeb !== "undefined" && tailnetWeb);
  const opened = await page.evaluate(async () => { let got = null; window.newTab = (...a) => { got = a; return null; }; await openWebTab("http://localhost:3300/docs/kairos", "Kairos"); return got; });
  assert.equal(opened, null);
  await page.waitForFunction(() => document.querySelector("#wsPane iframe.ws-web")?.getAttribute("src") === "https://kairos.example/docs/kairos?token=tk1");
});
