// @area ui-phone @speed pr
// brook 2026-12-18 (otty top 5, item 4): "per-event agent notifications with toggles, plus automatic keep-awake while an agent works."
// Rules: Settings > Notifications has one toggle per agent event (working / task complete / awaiting input), saved with the
// Mac controls (phi.db kv "mac-controls" notify), and each gates its own push in the hub's one push path. Keep-awake gains
// an auto mode: the hub holds its caffeinate while any live session is busy and releases it when none is; manual still works.
// Writes ~/.phi/shots/otty-top5/notify.png (1920) and notify-phone.png (402) when PHI_SHOTS=1.
import "../../helpers/hermetic.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { readControls, writeControls, macControlsHub } from "../../../plugins/remote/mac/mac-controls.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";

const wait = async f => { for (let i = 0; i < 60 && !f(); i++) await new Promise(r => setTimeout(r, 25)); return f(); };

test("auto keep-awake holds one caffeinate while any session works, releases when none does; manual still holds", async () => {
  const file = mkdtempSync(join(tmpdir(), "awake-"));
  let live = 0, started = 0; const sessions = [{ id: "a", busy: false }, { id: "b", busy: false }];
  const inst = macControlsHub({ file, followMs: 20, caffeinate: () => { live++; started++; return { kill: () => { live--; } }; } })({ liveSessions: () => sessions });
  try {
    assert.equal(readControls(file).autoAwake, false, "auto is off by default");
    assert.equal((await inst.route("POST", "/api/mac", async () => ({ autoAwake: true }))).body.autoAwake, true);
    assert.equal(live, 0, "nobody works: no caffeinate");
    sessions[0].busy = true; sessions[1].busy = true;
    assert.ok(await wait(() => live === 1), "a session works: held");
    sessions[0].busy = false; await new Promise(r => setTimeout(r, 80));
    assert.equal(live, 1, "one still works: still held, once");
    sessions[1].busy = false;
    assert.ok(await wait(() => live === 0), "none works: released");
    writeControls({ awake: true }, file);
    assert.ok(await wait(() => live === 1), "manual awake holds with nobody working");
    assert.equal(started, 2);
  } finally { inst.close(); }
});

// tools 2026-12-26: a setting "After a Mac restart": reopen the last sessions (default) or start empty, kept in config.json.
test("POST /api/mac afterRestart writes config.json's knobs.restart.sessions and keeps the other keys", async () => {
  const file = mkdtempSync(join(tmpdir(), "restart-")), config = () => JSON.parse(readFileSync(join(file, "config.json"), "utf8"));
  writeFileSync(join(file, "config.json"), JSON.stringify({ knobs: { reload: { afterDeploy: "off" } }, mine: 1 }));
  const inst = macControlsHub({ file, caffeinate: () => ({ kill() {} }) })({ liveSessions: () => [] }), post = b => inst.route("POST", "/api/mac", async () => b);
  try {
    assert.equal((await inst.route("GET", "/api/mac")).body.afterRestart, "reopen", "default");
    assert.equal((await post({ afterRestart: "empty" })).body.afterRestart, "empty");
    assert.deepEqual(config(), { knobs: { reload: { afterDeploy: "off" }, restart: { sessions: "empty" } }, mine: 1 });
    assert.equal((await post({ afterRestart: "maybe" })).body.afterRestart, "empty", "an unknown value changes nothing");
  } finally { inst.close(); }
});

test("each notification toggle gates its own event in the hub's push path", async t => {
  const home = mkdtempSync(join(tmpdir(), "ntf-")), notes = [];
  const push = { publicKey: async () => "k", count: async () => 1, subscribe: async () => {}, notify: async m => { notes.push(m.body); } };
  const token = "n".repeat(40);
  const hub = await startRemoteHub({ token, port: 0, push, phiHome: home, macIdleMs: () => Infinity }); t.after(() => hub.close());
  const put = body => fetch(`http://127.0.0.1:${hub.port}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ id: "s1", name: "w", cwd: "/w", messages: [], ...body }) });
  const turn = async q => { await put({ busy: false }); await put({ busy: true }); await put({ busy: false, ...(q ? { question: { id: q, question: "ok?", options: [] } } : {}) }); await put({ busy: false }); };
  assert.deepEqual(readControls(home).notify, { working: false, done: true, ask: true }, "defaults: today's two events on, working off");
  await turn(); assert.deepEqual(notes.splice(0), ["Pi finished"]);
  writeControls({ notify: { working: true, done: false } }, home);
  await turn(); assert.deepEqual(notes.splice(0), ["Pi is working"]);
  writeControls({ notify: { working: false, ask: false } }, home);
  await turn("q1"); assert.deepEqual(notes.splice(0), [], "question off, done off");
  writeControls({ notify: { ask: true } }, home);
  await turn("q2"); assert.deepEqual(notes.splice(0), ["Pi has a question"]);
});

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
  test(`phone (${layout}): Settings > Notifications toggles each event; Mac has the auto keep-awake toggle`, async t => {
    const { chromium } = await import("playwright");
    const d = mkdtempSync(join(tmpdir(), "ntf-ui-")), token = "u".repeat(32);
    const hub = await startRemoteHub({ token, port: 0, home: d, plugins: [macControlsHub({ file: d, caffeinate: () => ({ kill() {} }) })] });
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
    const nav = page.locator('#sheetBody [data-set-nav="notify"]');
    if (await nav.isVisible()) await nav.click(); else await page.locator("#set-notify").scrollIntoViewIfNeeded();
    const rows = page.locator("#notifyRows");
    await rows.locator('[data-notify="done"][role="switch"][aria-checked="true"]').waitFor();
    assert.equal(await rows.locator('[data-notify="ask"]').getAttribute("aria-checked"), "true");
    assert.equal(await rows.locator('[data-notify="working"]').getAttribute("aria-checked"), "false");
    assert.match(await rows.textContent(), /Agent starts working[\s\S]*Task complete[\s\S]*Awaiting input/);
    const rb = await rows.boundingBox(); assert.ok(rb.x >= 0 && rb.x + rb.width <= viewport.width + 1, "fits");
    await rows.locator('[data-notify="working"]').click();
    await rows.locator('[data-notify="working"][aria-checked="true"]').waitFor();
    assert.ok(await wait(() => readControls(d).notify.working), "saved on the Mac");
    assert.equal(readControls(d).notify.done, true, "other events unchanged");
    if (process.env.PHI_SHOTS === "1" && layout !== "iPad") {
      const dir = process.env.PHI_SHOTS_DIR || join(homedir(), ".phi", "shots", "otty-top5"); mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: join(dir, layout === "monitor" ? "notify.png" : "notify-phone.png") });
    }
    if (await page.locator('#sheetBody [data-set-nav="mac"]').isVisible()) await page.locator('#sheetBody [data-set-nav="mac"]').click(); else await page.locator("#set-mac").scrollIntoViewIfNeeded();
    const auto = page.locator('#macRows [data-mac="autoAwake"]');
    assert.equal(await auto.getAttribute("aria-checked"), "false");
    await auto.click();
    await page.locator('#macRows [data-mac="autoAwake"][aria-checked="true"]').waitFor();
    assert.ok(await wait(() => readControls(d).autoAwake), "auto keep-awake saved");
    const restart = page.locator("#macRows select[data-after-restart]");
    assert.equal(await restart.inputValue(), "reopen");
    await restart.selectOption({ label: "Start empty" });
    assert.ok(await wait(() => { try { return JSON.parse(readFileSync(join(d, "config.json"), "utf8")).knobs.restart.sessions === "empty"; } catch { return false; } }), "saved in config.json");
    const mb = await page.locator("#macRows").boundingBox(); assert.ok(mb.x >= 0 && mb.x + mb.width <= viewport.width + 1, "the Mac rows fit");
    if (process.env.PHI_SHOTS === "1") await page.screenshot({ path: `/tmp/phi-scratch/restart-${layout}.png` });
    assert.deepEqual(errors, []);
  });
}
