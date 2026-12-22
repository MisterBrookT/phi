#!/usr/bin/env node
// Remote drill over the LIVE relay (brook 11-26, "is remote robust enough to take the iPad outside?"). Manual, not in CI:
// it needs the real relay and this Mac's hub. Usage: node scripts/remote-drill.mjs. Prints JSON; kills = [ms to online+api, result].
// Outside-network drill: iPad 1180, slow 4G (150 ms RTT, 1.5 Mb/s), then a 20 s offline drop.
// Checks: page opens, session list loads, a session paints, link comes back after the drop, no reload, errors logged.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { cloudflareOrigin } from "../plugins/remote/transports/cloudflare/origin.ts";
const key = readFileSync(process.env.HOME + "/.pi/agent/phi-remote/relay-key", "utf8").trim();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
await ctx.addInitScript(() => { localStorage.phiRemoteSession = "phi-foryou"; });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
const net = o => cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.5e6 / 8, uploadThroughput: 0.75e6 / 8, ...o });
await cdp.send("Network.enable"); await net({});
let loads = 0; page.on("load", () => loads++);
const t0 = Date.now(), r = {};
const origin = cloudflareOrigin();
if (!origin) throw Error("Set remote.cloudflare.origin in ~/.phi/config.json");
await page.goto(`${origin}/#key=${key}`);
await page.waitForFunction(() => document.querySelectorAll("#sessions .session, #sessions [data-id]").length > 0, null, { timeout: 60000 }); r.list = Date.now() - t0;
await page.waitForFunction(() => (document.getElementById("messages")?.innerText.trim().length || 0) > 40, null, { timeout: 60000 }); r.paint = Date.now() - t0;
const up = () => page.evaluate(() => !!(relaySocket?.readyState === 1 && relayEvents?.online));
r.upBefore = await up();
await net({ offline: true }); await page.waitForTimeout(20000);
r.upDuring = await up();
const t1 = Date.now(); await net({});
await page.waitForFunction(() => relaySocket?.readyState === 1 && relayEvents?.online, null, { timeout: 60000 }).catch(() => {});
r.backMs = Date.now() - t1; r.upAfter = await up();
// a real read after the drop (session list API through the relay)
const t2 = Date.now(); r.apiAfter = await page.evaluate(() => relayApi("/api/sessions").then(x => Array.isArray(x?.sessions ?? x) ? "ok" : "odd").catch(e => "ERR " + e.message)); r.apiMs = Date.now() - t2;
// Real drop: kill the socket (what a Wi-Fi -> 4G switch does), 3 times; time until online and an API answers.
r.kills = [];
for (let k = 0; k < 3; k++) { const t = Date.now(); await page.evaluate(() => relaySocket.close()); await page.waitForTimeout(50);
  await page.waitForFunction(() => relaySocket?.readyState === 1 && relayEvents?.online, null, { timeout: 60000 }).catch(() => {});
  const ok = await page.evaluate(() => relayApi("/api/sessions").then(() => "ok").catch(e => "ERR " + e.message)); r.kills.push([Date.now() - t, ok]); }
r.reloads = loads - 1;
r.linkLog = await page.evaluate(() => JSON.parse(localStorage.phiLinkLog || "[]").map(x => x.e).join(" "));
console.log(JSON.stringify(r, null, 1));
await browser.close();
