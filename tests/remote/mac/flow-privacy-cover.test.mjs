// @area ui-phone @speed pr
// @passes-on-base only the shape assertions widened for the new autoAwake / notify fields; behavior is unchanged
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readControls, writeControls, macControlsHub, macControlsRelayAllowed } from "../../../plugins/remote/mac/mac-controls.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const swift = () => readFileSync(new URL("../../../plugins/remote/mac/privacy-cover.swift", import.meta.url), "utf8");

test("privacy cover helper is only a picture: clicks pass through, capture skips it, only real input lifts it", () => {
  const src = swift();
  assert.match(src, /ignoresMouseEvents = true/);
  assert.match(src, /sharingType = \.none/);
  assert.match(src, /setActivationPolicy\(\.prohibited\)/);
  assert.match(src, /eventSourceUnixProcessID\) == 0/, "synthetic input (computer use) does not lift it");
  assert.doesNotMatch(src, /lockScreen|SACLockScreen|displaysleep/i);
  assert.match(src, /flock\(lockFd, LOCK_EX \| LOCK_NB\)/, "one helper per Mac");
});

// Rule (brook 12-29, phi under 1 GB): the full-screen windows exist only while the cover is on. Kept while off, they held 222 MB.
test("privacy cover holds no window while it is off", () => {
  const src = swift(), open = src.slice(src.indexOf("func openCover"), src.indexOf("NotificationCenter"));
  assert.equal(src.split("NSWindow(contentRect").length, 2); assert.match(open, /NSWindow\(contentRect/, "one place makes them");
  assert.deepEqual(src.match(/^.*openCover\(\).*$/gm).filter(l => !l.includes("func ")).map(l => /if (shown == true|show) \{ openCover\(\)/.test(l)), [true, true], "made only when shown");
  assert.match(src, /func closeCover\(\).*w\.close\(\).*wins = \[\]/); assert.match(src, /else \{ closeCover\(\) \}/);
});

test("privacy cover is manual only: shown from the cover toggle, never from phone activity; real Mac input turns the toggle off", () => {
  const src = swift();
  assert.match(src, /readControls\(\)\["cover"\] as\? Bool == true/);
  assert.doesNotMatch(src, /phone-active|idleNeeded/, "no phone-activity trigger");
  assert.match(src, /c\["cover"\] = false/, "Mac input clears the toggle");
  const agent = readFileSync(new URL("../../../plugins/remote/transports/cloudflare/relay-agent.ts", import.meta.url), "utf8");
  assert.doesNotMatch(agent, /markPhoneActive|phoneUse/, "phone requests no longer cover the Mac");
  assert.match(src, /class DogScene/, "a drawn sleeping dog, no network or image files");
  assert.doesNotMatch(src, /URLSession|http/);
});

test("mac controls: default off, saved, keep-awake starts and stops one caffeinate", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "mac-")), "mac-controls.json");
  const { cover, awake } = readControls(file);
  assert.deepEqual({ cover, awake }, { cover: false, awake: false }, "both off by default");
  let live = 0, started = 0;
  const caffeinate = () => { live++; started++; return { kill: () => { live--; } }; };
  const inst = macControlsHub({ file, caffeinate })({});
  assert.equal(live, 0, "keep-awake is off by default");
  const post = async b => { const { cover, awake } = (await inst.route("POST", "/api/mac", async () => b)).body; return { cover, awake }; };
  assert.deepEqual(await post({ awake: true }), { cover: false, awake: true });
  await post({ awake: true });
  assert.equal(started, 1, "one caffeinate");
  assert.deepEqual(await post({ cover: true, awake: false }), { cover: true, awake: false });
  assert.equal(live, 0);
  assert.deepEqual([readControls(file).cover, readControls(file).awake], [true, false]);
  assert.equal((await post({ cover: "yes" })).cover, true, "only booleans count");
  inst.close();
  assert.ok(macControlsRelayAllowed("/api/mac", "POST") && macControlsRelayAllowed("/api/mac", "GET"));
});

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
  test(`phone (${layout}): Settings > Mac toggles cover and keep-awake; ⌃⌥C / ⌃⌥W toggle them too`, async (t) => {
    const { chromium } = await import("playwright");
    const d = mkdtempSync(join(tmpdir(), "mac-ui-")), file = join(d, "mac-controls.json");
    const token = "m".repeat(32);
    const hub = await startRemoteHub({ token, port: 0, home: d, plugins: [macControlsHub({ file, caffeinate: () => ({ kill() {} }) })] });
    const browser = await chromium.launch();
    t.after(async () => { await browser.close(); await hub.close(); });
    const base = `http://127.0.0.1:${hub.port}`;
    await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "work", named: true, cwd: d, busy: false, messages: [{ id: "w", role: "user", text: "work chat" }] }) });
    const page = await browser.newPage({ viewport, hasTouch: layout !== "monitor" });
    page.setDefaultTimeout(8000);
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    await page.goto(`${base}/#token=${token}`);
    await page.getByText("work chat").first().waitFor();
    await page.evaluate(() => showAppearance());
    const nav = page.locator('#sheetBody [data-set-nav="mac"]');
    if (await nav.isVisible()) await nav.click(); else await page.locator("#set-mac").scrollIntoViewIfNeeded();  // iPhone: one scrolling list
    const rows = page.locator("#macRows");
    // 12-13 shared Settings restyle: each knob is one Otty toggle (role=switch), not an On/Off pair.
    await rows.locator('[data-mac="cover"][role="switch"][aria-checked="false"]').waitFor();
    assert.equal(await rows.locator('[data-mac="awake"]').getAttribute("aria-checked"), "false", "keep-awake off by default");
    assert.match(await rows.textContent(), /⌃⌥C[\s\S]*⌃⌥W/, "shortcuts shown");
    const rb = await rows.boundingBox(); assert.ok(rb.x >= 0 && rb.x + rb.width <= viewport.width + 1, "fits");
    await rows.locator('[data-mac="cover"]').click();
    await rows.locator('[data-mac="cover"][aria-checked="true"]').waitFor();
    await page.waitForFunction(() => true);
    for (let i = 0; i < 20 && !readControls(file).cover; i++) await new Promise(r => setTimeout(r, 50));
    assert.equal(readControls(file).cover, true);
    await rows.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `.shots/mac-controls-${layout}.png` });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+Alt+KeyW");
    for (let i = 0; i < 40 && !readControls(file).awake; i++) await new Promise(r => setTimeout(r, 50));
    assert.equal(readControls(file).awake, true, "⌃⌥W turns keep-awake on");
    await page.keyboard.press("Control+Alt+KeyC");
    for (let i = 0; i < 40 && readControls(file).cover; i++) await new Promise(r => setTimeout(r, 50));
    assert.equal(readControls(file).cover, false, "⌃⌥C toggles the cover off");
    assert.deepEqual(errors, []);
  });
}

// Rule (brook 11-17, simplification step 3): 'one behaviour on Mac or away; only notifications differ'. The phone sends
// no presence beacon of its own (the cover is manual); the only presence it reports is the push on-screen report.
test("11-17 brook: 'one behaviour on Mac or away': no /api/here presence beacon from the phone page", async () => {
  const { remoteAppHtml: src } = await import("../../../plugins/remote/web/build.ts");
  assert.doesNotMatch(src, /api\/here/);
});

test("/awake and /cover: on, off, no arg toggles, status prints; same file as Settings; bad arg is an error", async () => {
  const { macCommand } = await import("../../../plugins/remote/mac/mac-controls.ts");
  const file = join(mkdtempSync(join(tmpdir(), "mac-cmd-")), "mac-controls.json");
  assert.deepEqual(macCommand("awake", "", file), { ok: true, text: "Keep awake on" });
  assert.deepEqual(macCommand("awake", "", file), { ok: true, text: "Keep awake off" });
  assert.equal(macCommand("cover", "on", file).text, "Mac cover on");
  assert.equal(macCommand("cover", "toggle", file).text, "Mac cover off");
  assert.equal(macCommand("awake", "on", file).text, "Keep awake on");
  assert.equal(macCommand("awake", "status", file).text, "Keep awake on");
  assert.deepEqual([readControls(file).cover, readControls(file).awake], [false, true]);
  assert.equal(macCommand("awake", "maybe", file).ok, false);
});

test("hub follows the file: /awake from any Pi starts and stops caffeinate", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const file = join(mkdtempSync(join(tmpdir(), "mac-follow-")), "mac-controls.json");
  let live = 0;
  const inst = macControlsHub({ file, caffeinate: () => { live++; return { kill: () => { live--; } }; } })({});
  writeControls({ awake: true }, file); t.mock.timers.tick(2000);
  assert.equal(live, 1);
  writeControls({ awake: false }, file); t.mock.timers.tick(2000);
  assert.equal(live, 0);
  inst.close();
});

test("Pi registers /awake and /cover; footer shows 'awake' only while keep-awake is on", async () => {
  const src = readFileSync(new URL("../../../plugins/remote/index.ts", import.meta.url), "utf8");
  assert.match(src, /for \(const key of \["awake", "cover"\] as const\) pi\.registerCommand\(key/);
  assert.match(src, /statusSet\.set\(macUi, "phi-awake", readControls\(\)\.awake \? "awake" : undefined\)/);
});
