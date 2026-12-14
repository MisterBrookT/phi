// @area ui-phone @speed pr
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const token = "images-token-1234567890";

// A real PNG of the given size, drawn in the page so it decodes like a phone photo.
const png = (page, w, h, color) => page.evaluate(async ([w, h, color]) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); for (let i = 0; i < 4000; i++) { x.fillStyle = `hsl(${(i * 37) % 360},70%,50%)`; x.fillRect(Math.random() * w, Math.random() * h, 40, 40); } x.fillStyle = color; x.fillRect(0, 0, 20, 20); return c.toDataURL("image/png").split(",")[1]; }, [w, h, color]);

test("phone: attach several photos at once; each shows as a thumbnail, any can be removed, all are sent in one message", async t => {
  const home = await mkdtemp(join(tmpdir(), "phi-img-")); t.after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));
  const hub = await startRemoteHub({ token, port: 0, home }); t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}` };
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "work", named: true, cwd: home, busy: false, messages: [] }) });
  const browser = await chromium.launch(); t.after(() => browser.close());
  const page = await browser.newPage({ ...devices["iPhone 13"] });
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
  await page.goto(`${base}/#token=${token}`);
  await page.locator("#input").waitFor();
  assert.equal(await page.locator("#file").getAttribute("multiple"), "", "the picker allows several photos");
  const files = [];
  for (const [i, color] of ["red", "green", "blue"].entries()) files.push({ name: `p${i}.png`, mimeType: "image/png", buffer: Buffer.from(await png(page, 2400, 1800, color), "base64") });
  await page.locator("#file").setInputFiles(files);
  await page.locator("#attachment .att-th").nth(2).waitFor({ timeout: 15000 });
  assert.equal(await page.locator("#attachment .att-th img").count(), 3, "a thumbnail per photo");
  await page.locator('#attachment [data-rm-img="1"]').click();
  assert.equal(await page.locator("#attachment .att-th").count(), 2, "remove one, keep the rest");
  assert.equal(await page.locator("#input").inputValue(), "[Image #1] [Image #2] ", "each photo has a label in the text; removing one renumbers the rest (brook 12-12)");
  await page.locator("#input").press("End"); await page.keyboard.type("two photos");
  const next = fetch(`${base}/agent/s1/next`, { headers: auth }).then(r => r.json());
  await page.locator("#send").click();
  const got = (await next).prompts[0];
  assert.equal(got.text, "[Image #1] [Image #2] two photos", "the labels stay in the sent text");
  assert.equal(got.images.length, 2, "both photos arrive in one message");
  assert.ok(got.images.reduce((n, x) => n + x.data.length, 0) <= 1_200_000, "together they fit one relay frame");
  await page.locator("#attachment").waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
});

test("hub: up to 9 images per message; a tenth is refused", async t => {
  const home = await mkdtemp(join(tmpdir(), "phi-img-")); t.after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));
  const hub = await startRemoteHub({ token, port: 0, home }); t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}` };
  await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "w", named: true, cwd: home, busy: false, messages: [] }) });
  const img = { mimeType: "image/jpeg", data: "/9j/4AAQSkZJRgABAQ==" };
  const post = n => fetch(`${base}/api/sessions/s1/prompt`, { method: "POST", headers: auth, body: JSON.stringify({ text: "x", images: Array(n).fill(img) }) });
  assert.ok((await post(5)).ok);
  assert.ok((await post(9)).ok);
  assert.equal((await post(10)).status, 400);
});

// brook 12-12: a pasted or attached image puts "[Image #N]" at the cursor; the thumbnail strip stays. Deleting the label drops
// the image, removing the thumbnail drops the label, the rest renumber so #N is the Nth thumbnail, and the sent text keeps them.
for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
  test(`phone (${layout}): image labels in the text follow the attached images`, async t => {
    const home = await mkdtemp(join(tmpdir(), "phi-img-")); t.after(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));
    const hub = await startRemoteHub({ token, port: 0, home }); t.after(() => hub.close());
    const base = `http://127.0.0.1:${hub.port}`, auth = { authorization: `Bearer ${token}` };
    await fetch(`${base}/agent/s1`, { method: "PUT", headers: auth, body: JSON.stringify({ name: "work", named: true, cwd: home, busy: false, messages: [] }) });
    const browser = await chromium.launch(); t.after(() => browser.close());
    const page = await browser.newPage({ viewport, hasTouch: layout !== "monitor" });
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
    await page.goto(`${base}/#token=${token}`);
    const input = page.locator("#input"); await input.waitFor();
    const value = () => input.inputValue(), names = () => page.evaluate(() => selectedImages.map(x => x.name));
    const thumbs = n => page.waitForFunction(n => document.querySelectorAll("#attachment .att-th").length === n && selectedImages.length === n, n, { timeout: 15000 });
    const paste = (name, color) => page.evaluate(async ([name, color]) => {
      const c = document.createElement("canvas"); c.width = 40; c.height = 30; const x = c.getContext("2d"); x.fillStyle = color; x.fillRect(0, 0, 40, 30);
      const blob = await new Promise(r => c.toBlob(r, "image/png")), dt = new DataTransfer(); dt.items.add(new File([blob], name, { type: "image/png" }));
      document.getElementById("input").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, [name, color]);

    // Paste in the middle: the label goes at the cursor, with a space on each side where needed.
    await input.fill("look at please");
    await input.evaluate(el => el.setSelectionRange(8, 8));
    await paste("a.png", "red"); await thumbs(1);
    assert.equal(await value(), "look at [Image #1] please");
    // Two more from the picker, at the end.
    await input.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await paste("b.png", "green"); await thumbs(2);
    await paste("c.png", "blue"); await thumbs(3);
    assert.equal(await value(), "look at [Image #1] please [Image #2] [Image #3] ");
    assert.deepEqual(await names(), ["a.png", "b.png", "c.png"]);

    // One Backspace right after a label removes the whole label and its image; the later labels renumber.
    await input.evaluate(el => { const at = el.value.indexOf("[Image #1]") + "[Image #1]".length; el.setSelectionRange(at, at); });
    await input.press("Backspace"); await thumbs(2);
    assert.equal(await value(), "look at  please [Image #1] [Image #2] ");
    assert.deepEqual(await names(), ["b.png", "c.png"], "the deleted label's image left the strip");

    // Removing a thumbnail removes its label; the rest renumber.
    await page.locator('#attachment [data-rm-img="0"]').click(); await thumbs(1);
    assert.equal(await value(), "look at  please [Image #1] ");
    assert.deepEqual(await names(), ["c.png"]);

    // Selecting and cutting text that holds a label also drops that image.
    await input.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await paste("d.png", "black"); await thumbs(2);
    assert.equal(await value(), "look at  please [Image #1] [Image #2] ");
    await input.evaluate(el => { const s = el.value.indexOf("[Image #1]"); el.setSelectionRange(s, s + "[Image #1] ".length); });
    await input.press("Delete"); await thumbs(1);
    assert.equal(await value(), "look at  please [Image #1] ");
    assert.deepEqual(await names(), ["d.png"]);

    // Sent: the text keeps the label, the image follows it, as Pi gets text plus images.
    const next = fetch(`${base}/agent/s1/next`, { headers: auth }).then(r => r.json());
    await page.locator("#send").click();
    const got = (await next).prompts[0];
    assert.equal(got.text, "look at  please [Image #1]");
    assert.equal(got.images.length, 1);
    await page.locator("#attachment").waitFor({ state: "hidden" });
    assert.equal(await value(), "");
    assert.deepEqual(errors, []);
  });
}
