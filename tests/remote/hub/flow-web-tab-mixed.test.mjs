// @area relay/pins @speed pr
// @passes-on-base public prep 2026-12-11: only the fixture names/IPs changed (made-up name, doc IP); behavior is the same
// @passes-on-base 12-10 CI flake: teardown order only; same behaviour checked
// @passes-on-base 12-10 CI timing flakes: waits on conditions instead of fixed times; same behaviour checked
// @passes-on-base brook 12-09 prepare for public: the example host replaces brook's real one; same behaviour checked
// @passes-on-base only the /rc call and option names changed for phi-rc transports (tests/remote/transports/index.test.mjs carries the rule)
import test from "node:test";
import assert from "node:assert/strict";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const token = "mixed-token-1234567890abcdef";
// The phone page is served over https (the relay origin). The browser blocks an http:// page inside it (mixed content),
// so a web tab for an http link would be blank. It must open as the restricted-site fallback with a note.
for (const viewport of [{ width: 402, height: 874 }, { width: 1180, height: 820 }, { width: 1920, height: 1080 }]) {
  test(`web tab: an http link on the https page opens straight away in a normal tab, an https pin frames (${viewport.width}px)`, async t => {
    const { chromium } = await import("playwright");
    let browser;
    // 12-10 CI flake (ECONNREFUSED): t.after runs in order, so the hub closed while the page's routed fetches still ran.
    // Close the browser first, and a fetch to a closed hub aborts the request instead of failing the test.
    const hub = await startRemoteHub({ token, port: 0, devPages: async () => undefined }); t.after(async () => { await browser?.close(); await hub.close(); });
    const base = `http://127.0.0.1:${hub.port}`;
    await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "w", named: true, cwd: "/tmp", busy: false,
      messages: [{ id: "m", role: "assistant", text: "hi" }],
      pinned: [{ kind: "link", url: "http://192.0.2.10:3300/docs/kairos", title: "Kairos local" }, { kind: "link", url: "https://docs.example/x", title: "Docs" }] }) });
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport, hasTouch: true });
    // Serve the hub as if it were the https relay origin.
    await page.route("https://rc.test/**", async r => { const u = new URL(r.request().url()); const res = await fetch(base + u.pathname + u.search, { method: r.request().method(), headers: { authorization: r.request().headers().authorization ?? "", "content-type": "application/json" }, body: r.request().postData() ?? undefined }).catch(() => null);
      if (!res) return r.abort().catch(() => {});
      await r.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain", body: Buffer.from(await res.arrayBuffer()) }).catch(() => {}); });
    // 12-10 CI flake: /api/frame-check made the hub resolve docs.example over real DNS (slow or hung on CI runners);
    // the rule here is the page's http/https choice, so the check answers "frames fine" without the network.
    await page.route("https://rc.test/api/frame-check**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }));
    await page.route("https://docs.example/**", r => r.fulfill({ status: 200, contentType: "text/html", body: "ok" }));
    await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
    await page.goto(`https://rc.test/#token=${token}`);
    await page.waitForFunction(() => typeof openWebTab === "function" && !!current?.id); // 2026-12-30 flake: without an open session a link does nothing
    // brook 11-02: no pane that only says "Open normally": an http link opens straight away as a normal tab.
    const opened = await page.evaluate(async () => { let got; window.newTab = (...a) => { got = a; return null; }; await openWebTab("http://192.0.2.10:3300/docs/kairos", "Kairos local"); return got; });
    assert.deepEqual(opened?.slice(0, 2), ["http://192.0.2.10:3300/docs/kairos", "_blank"], "opened as a normal tab");
    assert.equal(await page.locator("#wsPane iframe").count(), 0, "no tab for http");
    await page.evaluate(() => openWebTab("https://docs.example/x", "Docs"));
    await page.waitForFunction(() => document.querySelector("#wsPane iframe.ws-web")?.getAttribute("src") === "https://docs.example/x");
  });
}
