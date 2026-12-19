// @area ui-phone @speed pr
// @passes-on-base a flake fix: fails on base only under load (reproduced with staleMs 1500); the rule is unchanged
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const token = "images-many-token-1234567890";
// quarantine-3 (12-20, "take 3 quarantined tests out"): flaky in the nightly. The session PUT once with no pid and no poll
// while 9 photos were drawn; a loaded run passed the 20 s stale clock and the hub dropped it, so the send never landed.
// A real Pi sends its pid (phi#119: kept, only marked stale, while it lives); so does this one.
// Noisy photos (incompressible, like real camera shots), drawn in the page.
const photo = (page, w, h, seed) => page.evaluate(async ([w, h, seed]) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); const d = x.createImageData(w, h); let s = seed; for (let i = 0; i < d.data.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d.data[i] = i % 4 === 3 ? 255 : s & 255; } x.putImageData(d, 0, 0); return c.toDataURL("image/png").split(",")[1]; }, [w, h, seed]);

for (const n of [1, 2, 3, 5, 9]) test(`phone: ${n} large photo(s) arrive in one message, composer clears only after the Mac accepted (up to 9, one shared 1.15 MB budget)`, async t => {
  const home = await mkdtemp(join(tmpdir(), "phi-imgn-")); t.after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));
  const hub = await startRemoteHub({ token, port: 0, home }); t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}` };
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "work", named: true, pid: process.pid, cwd: home, busy: false, messages: [] }) });
  const browser = await chromium.launch(); t.after(() => browser.close());
  const page = await browser.newPage({ ...devices["iPhone 13"] });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.locator("#input").waitFor();
  const files = [];
  for (let i = 0; i < n; i++) files.push({ name: `p${i}.png`, mimeType: "image/png", buffer: Buffer.from(await photo(page, 1800, 1350, i + 1), "base64") });
  await page.locator("#file").setInputFiles(files);
  await page.locator("#attachment .att-th").nth(n - 1).waitFor({ timeout: 30000 });
  // Each photo is a "[Image #N]" label in the text (brook 12-12); type after them, as clearing the text would drop the photos.
  await page.locator("#input").press("End"); await page.keyboard.type(`${n} photos`);
  if (n === 9) await page.screenshot({ path: ".shots/images-9-iPhone.png" });
  // /next is a 25 s long poll; under a loaded full run sending 9 photos can outlast one poll, so poll again until it lands (12-04).
  const next = (async () => { for (;;) { const { prompts } = await (await fetch(`${base}/agent/s1/next`, { headers: auth })).json(); if (prompts?.length) return prompts; } })();
  await page.locator("#send").click();
  const got = (await next)[0];
  assert.equal(got.images.length, n);
  assert.ok(got.images.reduce((s, x) => s + x.data.length, 0) <= 1_200_000);
  await page.locator("#attachment").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#composerStatus, .composer-status").first().textContent().catch(() => ""), "");
});
