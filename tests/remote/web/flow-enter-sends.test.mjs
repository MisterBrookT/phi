// @area ui-phone @speed pr
// brook 2026-12-08: "Enter sends consistently. Today returnSends() guesses a hardware keyboard from 'a key typed in the
// last 30 s', so after a pause or a paste, Enter makes a newline and only Cmd+Enter sends. New rule, with no timer: a
// hardware keyboard means Enter sends and Shift+Enter makes a newline. On-screen keyboard: Return makes a newline, and
// the send button sends. Cmd+Enter always sends." One case per layout: iPhone 402, iPad 1180, monitor 1920.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

async function open(t, viewport, touch) {
  const server = await new Promise(r => { const s = createServer((q, res) => { res.setHeader("content-type", "text/html"); res.end(q.url === "/" ? remoteAppHtml : ""); }); s.listen(0, "127.0.0.1", () => r(s)); });
  t.after(() => server.close());
  const browser = await chromium.launch({ headless: true, ...(process.env.PHI_TEST_BROWSER_PATH ? { executablePath: process.env.PHI_TEST_BROWSER_PATH } : {}) });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch });
  await page.clock.install();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(() => {
    document.getElementById("login").hidden = true;
    window.submits = 0; document.getElementById("form").addEventListener("submit", e => { e.preventDefault(); window.submits++; });
    window.fakeKeyboard = 0; Object.defineProperty(window.visualViewport, "height", { get: () => innerHeight - window.fakeKeyboard });
  });
  return { page, input: page.getByPlaceholder("Message Pi") };
}

test("iPad 1180 with a hardware keyboard: Enter sends after 60 s idle and after a paste; Shift+Enter breaks a line", async t => {
  const { page, input } = await open(t, { width: 1180, height: 820 }, true);
  await input.pressSequentially("hi");
  await page.clock.fastForward(60_000);
  await input.press("Enter");
  assert.equal(await page.evaluate(() => submits), 1, "Enter sends after a minute idle");
  await input.fill("pasted text");
  await page.clock.fastForward(120_000);
  await input.press("Enter");
  assert.equal(await page.evaluate(() => submits), 2, "Enter sends after a paste");
  await input.fill("one"); await input.press("Shift+Enter");
  assert.equal(await input.inputValue(), "one\n");
});

test("iPhone 402 on-screen keyboard: Return is a newline, ⌘Return sends", async t => {
  const { page, input } = await open(t, { width: 402, height: 874 }, true);
  await page.evaluate(() => { window.fakeKeyboard = 336; });
  await input.pressSequentially("draft");
  await input.press("Enter");
  assert.equal(await input.inputValue(), "draft\n");
  assert.equal(await page.evaluate(() => submits), 0);
  await input.press("Meta+Enter");
  assert.equal(await page.evaluate(() => submits), 1);
});

test("monitor 1920 (fine pointer): Enter sends without typing first", async t => {
  const { page, input } = await open(t, { width: 1920, height: 1080 }, false);
  await input.fill("pasted");
  await input.press("Enter");
  assert.equal(await page.evaluate(() => submits), 1);
});
