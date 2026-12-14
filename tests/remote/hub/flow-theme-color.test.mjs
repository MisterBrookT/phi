// @area ui-phone @speed pr
// @passes-on-base the Otty look (12-03) removed the palettes, so the warm case is gone
// brook 11-02 (iPadOS windowed): a white strip above the dark header. The window top takes theme-color, which was fixed light.
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

for (const scheme of ["dark", "light"]) {
  test(`theme-color is the page background (${scheme})`, async t => {
    const token = "t".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
    t.after(async () => { await browser.close(); await hub.close(); });
    const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, colorScheme: scheme, hasTouch: true });
    await page.goto(`http://127.0.0.1:${hub.port}/#token=${token}`);
    await page.waitForTimeout(500);
    const [meta, body, html, bar] = await page.evaluate(() => [document.querySelector('meta[name="theme-color"]').content, getComputedStyle(document.body).backgroundColor, getComputedStyle(document.documentElement).backgroundColor, document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]').content]);
    assert.equal(meta, body, "window top matches the page");
    assert.equal(html, body, "no other colour behind the page");
    if (scheme === "dark") assert.notEqual(body, "rgb(245, 245, 247)");
    assert.equal(bar, "black-translucent", "the page draws under the status bar; headers pad the safe area");
  });
}
