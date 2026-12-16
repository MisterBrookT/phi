// @area ui-phone @speed pr
// @passes-on-base repo split 3b (2026-12-10): personal-plugin cases moved to phi-personal; the base cases are unchanged; 12-17: waits for the drawer slide to end (a race: red in the loaded nightly, can pass on an idle base)
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { remoteIconSvg } from "../../../plugins/remote/web/remote-web.ts";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";

const serve = () => new Promise(resolve => { const server = createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end(req.url === "/" ? remoteAppHtml : ""); }); server.listen(0, "127.0.0.1", () => resolve(server)); });

test("composer is a two-row dock and appearance is the sidebar's top icon", () => {
  const box = remoteAppHtml.match(/<div class="box">[\s\S]*?<\/form>/)[0];
  const [input, controls] = [box.match(/^[\s\S]*?class="box-controls"/)[0], box.match(/class="box-controls">[\s\S]*$/)[0]];
  assert.match(input, /id="input"/, "text area is the top row");
  for (const id of ["attach", "stop", "send"]) assert.match(controls, new RegExp(`id="${id}"`));
  assert.doesNotMatch(controls, /id="actionsButton"/, "quick actions live under +, no separate bolt button");
  assert.doesNotMatch(box, /[⚡■↑＋]/, "controls use drawn icons, not glyphs");
  assert.doesNotMatch(box, /appearanceButton/);
  // brook 11-23 (sidebar v2): Settings is a small icon at the top of the sidebar, no "Settings" text; device actions stay in the sheet.
  assert.match(remoteAppHtml, /<div class="list-head"[^>]*><button type="button" class="head-btn" id="appearanceButton"[^>]*aria-label="Settings"[^>]*><svg/, "Settings is the sidebar's top icon");
  const list = remoteAppHtml.match(/<aside class="list">[\s\S]*?<div id="deviceSettings"/)[0];
  assert.doesNotMatch(list, />Settings</, "no visible Settings label");
  assert.doesNotMatch(list, /id="notify"/, "device actions live in Settings, not the session list");
  assert.doesNotMatch(remoteAppHtml.match(/function renderList[^\n]*/)[0], /class="dot/, "sessions have no status dots");
  assert.doesNotMatch(remoteAppHtml.match(/const fileIcons=[^;]*;/)[0], /[\u{1F300}-\u{1FAFF}]/u, "file icons are drawn, not emoji");
});

// brook 2026-12-03: one theme like Otty (core/css/00-theme.ts); the Color and Font choices are gone, Settings keeps Text size.
test("Settings: the drawer's top icon opens it; Appearance has Theme, Light or dark, Font size; the dock fits; light and dark", async t => {
  const server = await serve(); t.after(() => server.close());
  const browser = await chromium.launch({ headless: true, ...(process.env.PHI_TEST_BROWSER_PATH ? { executablePath: process.env.PHI_TEST_BROWSER_PATH } : {}) });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(() => { document.getElementById("login").hidden = true; });
  await page.evaluate(() => setDrawer(true)); // no top bar since brook 11-17 (swipe or ⌘⇧L)
  // brook 2026-12-17 (nightly 12-16 red): the drawer slides in over .32 s; probing mid-slide hit-tests a button still off screen.
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== "running"));
  const open = page.getByRole("button", { name: "Settings" });
  await open.waitFor();
  const btn = await open.boundingBox();
  // brook 12-16: the visible box is Otty's 26x24; the 44px touch area is its ::before (flow-side-plain.test.mjs).
  const reach = await page.evaluate(() => { const r = document.getElementById("appearanceButton").getBoundingClientRect(); return [r.top - 9, r.bottom + 9].every(y => document.elementFromPoint(r.left + r.width / 2, y)?.closest("#appearanceButton")); });
  assert.ok(reach && btn.y < 120, "top of the drawer with a 44px target (sidebar v2, 11-23)");
  await open.click();
  const sheet = page.getByRole("dialog", { name: "Settings" });
  await sheet.waitFor();
  assert.equal(await sheet.getByRole("combobox", { name: "Font size" }).count(), 1, "12-13: a select pill like Otty's");
  assert.equal(await sheet.getByRole("radio", { name: "Aurora" }).count(), 0, "no palette choice");
  for (const r of await sheet.getByRole("radio").all()) assert.ok((await r.boundingBox()).height >= 44);
  await page.evaluate(() => { document.getElementById("notify").hidden = false; document.getElementById("notify").textContent = "Turn on notifications"; });
  await page.keyboard.press("Escape"); await sheet.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Settings" }).click(); await sheet.waitFor();
  assert.equal(await sheet.getByRole("button", { name: "Turn on notifications" }).count(), 1, "notifications toggle is in Settings");
  await page.keyboard.press("Escape"); await sheet.waitFor({ state: "hidden" });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "dock fits narrow screens");
  await page.evaluate(() => { document.getElementById("stop").hidden = false; document.getElementById("send").hidden = true; });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "dock fits with stop visible");
  const row = await page.evaluate(() => ["attach", "stop"].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top)));
  assert.equal(row[0], row[1], "controls share one row under the text");
  await page.evaluate(() => { document.getElementById("stop").hidden = true; document.getElementById("send").hidden = false; });
  const dock = await page.evaluate(() => ["attach", "input", "send"].map(id => document.getElementById(id).getBoundingClientRect().height));
  for (const h of dock.filter((_, i) => i !== 1)) assert.ok(h >= 32 && h <= 36, "compact round buttons (brook 12-04, ChatGPT-like pill)");
  assert.match(await page.evaluate(() => getComputedStyle(document.querySelector(".box")).boxShadow), /rgba/, "composer floats on a soft shadow");
  await page.emulateMedia({ colorScheme: "dark" });
  const login = await page.evaluate(() => { const l = document.getElementById("login"); l.hidden = false; const b = getComputedStyle(document.getElementById("save")); const r = [b.color, b.backgroundColor]; l.hidden = true; return r; });
  assert.notEqual(login[0], login[1], "Connect text contrasts with its accent background");
  assert.deepEqual(errors, []);
});

// brook 12-06: "New phi icon ... a white macOS squircle, a charcoal disc, a thin white φ, a small orange dot", one source assets/phi-icon.svg.
test("app icon is the phi icon from assets/phi-icon.svg", async () => {
  const { readFileSync } = await import("node:fs");
  assert.equal(remoteIconSvg, readFileSync(new URL("../../../assets/phi-icon.svg", import.meta.url), "utf8").trim());
});

test("question card mirrors the Mac picker: numbered options and Something else", () => {
  const html = askCardHtml();
  assert.match(html, /Question/); assert.match(html, /1\.<\/span><span><b>A<\/b>/);
  assert.match(html, /2\.<\/span><span><b>Something else<\/b><small>Type your own answer/);
  assert.doesNotMatch(remoteAppHtml.match(/\.ask\{[^}]*\}/)[0], /10,132,255/);
});

test("question card offers an Other option that opens an inline answer box", async () => {
  const server = await serve(); const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(() => { document.getElementById("messages").innerHTML = askCard({ id: "q1", question: "Pick?", options: [{ label: "A" }] }); });
    const box = page.locator(".ask-write textarea");
    assert.equal(await box.isVisible(), false);
    await page.locator("[data-ask-other]").dispatchEvent("click");
    assert.equal(await box.isVisible(), true);
    assert.equal(await page.evaluate(() => document.activeElement?.closest(".ask-write") !== null), true);
  } finally { await browser.close(); server.close(); }
});

function askCardHtml() {
  const src = remoteAppHtml.match(/function askCtx\(c\)\{[\s\S]*?\n/)[0] + remoteAppHtml.match(/function askCard\(q\)\{[\s\S]*?\n/)[0];
  const esc = x => String(x);
  return new Function("esc", src + "return askCard;")(esc)({ id: "q", question: "Pick?", options: [{ label: "A" }] });
}

test("regression: the + menu opens right above the input box, even when the todo bar makes the composer taller", async t => {
  const server = await serve(); t.after(() => server.close());
  const browser = await chromium.launch({ headless: true, ...(process.env.PHI_TEST_BROWSER_PATH ? { executablePath: process.env.PHI_TEST_BROWSER_PATH } : {}) });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(() => { document.getElementById("todoBar").hidden = false; document.getElementById("todoNow").textContent = "4/6 a long running todo"; document.getElementById("login").hidden = true; document.getElementById("app").hidden = false; document.getElementById("attach").disabled = false; });
  await page.locator("#attach").click();
  const menu = await page.locator("#actions").boundingBox(), box = await page.locator("#form .box").boundingBox(), bar = await page.locator("#todoBar").boundingBox();
  assert.ok(menu.y + menu.height <= box.y, "menu sits above the input box");
  assert.ok(box.y - (menu.y + menu.height) <= 16, "and right next to it");
});

test("phone: several questions stack on one card; Submit sends one JSON array once all are answered", async () => {
  const server = await serve(); const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(() => {
      window.__sent = []; document.getElementById("login").hidden = true; document.getElementById("login").style.display = "none";
      current = { id: "s1", question: { id: "q2" } };
      window.fetch = async (url, o) => { window.__sent.push(JSON.parse(o.body)); return new Response("{}"); };
      document.getElementById("messages").innerHTML = askCard({ id: "q2", question: "How much?", options: [], questions: [
        { header: "Scope", question: "How much?", options: [{ label: "Small" }, { label: "Full" }] },
        { header: "Deploy", question: "When?", options: [{ label: "Now" }, { label: "Later" }] },
      ] });
    });
    assert.equal(await page.locator(".ask-many").count(), 1, "one card");
    assert.match(await page.locator(".mq-nav").innerText(), /1\/2, Scope/);
    assert.equal(await page.locator('[data-mq="1"]').first().isVisible(), false, "one question at a time");
    const submit = page.locator("[data-mq-submit]");
    await page.locator('[data-mq="0"][data-mv="Full"]').click();
    assert.equal(await submit.isDisabled(), true, "waits for every answer");
    await page.waitForFunction(() => /2\/2, Deploy/.test(document.querySelector(".mq-nav").innerText), null, { timeout: 2000 });
    await page.locator('[data-mq-other="1"]').fill("Friday");
    // Regression: going back and forward again must not wipe the typed answer or the pick.
    await page.locator('[data-mq-go="-1"]').click();
    assert.match(await page.locator(".mq-nav").innerText(), /1\/2/);
    assert.equal(await page.locator('[data-mq="0"][data-mv="Full"]').getAttribute("class"), "picked");
    await page.locator('[data-mq-go="1"]').click();
    assert.equal(await page.locator('[data-mq-other="1"]').inputValue(), "Friday");
    // ...and survives a full re-render of the card (the page re-renders on every poll).
    await page.evaluate(() => { const q = { id: "q2", question: "How much?", options: [], questions: [
        { header: "Scope", question: "How much?", options: [{ label: "Small" }, { label: "Full" }] },
        { header: "Deploy", question: "When?", options: [{ label: "Now" }, { label: "Later" }] }] };
      document.getElementById("messages").innerHTML = askCard(q); });
    assert.equal(await page.locator('[data-mq-other="1"]').inputValue(), "Friday");
    assert.equal(await submit.isDisabled(), false);
    await submit.click();
    await submit.click({ force: true }).catch(() => {});
    await page.waitForFunction(() => window.__sent.length);
    assert.deepEqual(await page.evaluate(() => window.__sent[0]), { action: "answer", value: '["Full","Friday"]' });
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.__sent.length), 1, "submits once");
  } finally { await browser.close(); server.close(); }
});

test("regression: a failed send shows once (in the message box), not also as a chat bubble; the top dot reads Reconnecting…", async () => {
  const server = await serve(); const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const r = await page.evaluate(() => {
      current = { id: "s", messages: [] };
      pendingPrompts = [{ id: 7, session: "s", text: "lost one", known: new Set(), failed: true, failedAt: Date.now() }];
      const rows = promptRows(current);
      // It did reach the Mac: the box copy goes away too.
      $("input").value = "lost one";
      reconcilePrompts({ id: "s", messages: [{ id: "m1", role: "user", text: "lost one" }] });
      $("connection").classList.add("offline");
      return { rows, box: $("input").value, dot: getComputedStyle($("connection"), "::before").content };
    });
    assert.equal(r.rows, "", "no bubble for an unsent message");
    assert.equal(r.box, "", "arrived after all: no second copy");
    assert.equal(r.dot, '"Reconnecting…"');
  } finally { await browser.close(); server.close(); }
});

test("phone: an image that fails during a reconnect is retried before showing 'Image unavailable'; switching agents fades in", () => {
  const script = remoteAppHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
  const load = script.split("\n").find(l => l.startsWith("function loadImages()"));
  assert.match(load, /dataset\.tries/, "failed images retry");
  assert.match(load, /if\(n<=4\)setTimeout/, "a few tries, then give up");
  assert.match(script, /seenSessions\.get\(id\)/, "switching shows the last copy of that agent at once");
  assert.match(remoteAppHtml, /#messages\.swap\{animation:phiSwap/);
});

test("⌘, opens and closes Settings, laid out as Otty-style cards", async (t) => {
  const { chromium } = await import("playwright");
  const { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
  const tk = "c".repeat(32);
  const hub = await startRemoteHub({ token: tk, port: 0 });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" }, body: JSON.stringify({ name: "phi", cwd: "/tmp", messages: [{ id: "a", role: "user", text: "hi" }] }) });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${tk}`);
  await page.waitForSelector("#messages .msg");
  await page.keyboard.press("Meta+Comma");
  await page.waitForSelector("#sheet.appearance-sheet:not([hidden])");
  assert.ok(await page.locator("#sheet .set-card .set-row").count() >= 4);
  // Otty layout on wide screens (12-13, shared with the new page): a section sidebar, 44px rows (48 with a 28px control), 22px section title.
  assert.ok(await page.locator("#sheet .set-nav button").count() >= 3);
  assert.ok(await page.locator("#sheet .set-nav").isVisible());
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#sheet .set-row")).minHeight), "44px", "a row with a description grows, like Otty's");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#set-look .set-h")).fontSize), "22px", "Otty's section title");
  await page.keyboard.press("Meta+Comma");
  await page.waitForSelector("#sheet", { state: "hidden" });
});
