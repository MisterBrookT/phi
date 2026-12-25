// @area ui-phone @speed nightly
// brook 11-02 (iPad): the chat kept jumping during busy turns. Recorded on the live hub (.private/jump): every new message
// slid the hub's 200-message window by one, the page's patcher matched rows by position, so it rebuilt the whole chat
// (tool images reloaded at a placeholder height, then grew) and the view jumped up by 20-350px per message.
// This soak replays that real session shape (tests/fixtures/live-session-shape.json: 200 messages, tool calls, 15 tool
// images, text scrubbed) as the hub sends it: a sliding window, streaming, tool calls, todo changes, waits that come and go,
// a steer, status heartbeats. Every painted frame is checked.
// Pass: following the end, the view never moves up and never leaves the bottom; read higher up, the row in view stays put
// (no shift > 2px) while new content lands at the end.
// Never tagged real: it then ran on the user's own ~/.phi when started by hand, where a saved web tab hid the chat and its
// hub started the live terminal host (2026-12-26).
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { todoPart } from "../../../plugins/core/screen-state.ts";

const shape = JSON.parse(readFileSync(new URL("../../fixtures/live-session-shape.json", import.meta.url), "utf8"));
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR42mP8z8DwnwEJMAIAKVQD/XcGFiYAAAAASUVORK5CYII=", "base64").toString("base64");
const media = "a".repeat(64);
const steps = 70;

const record = () => { window.__f = []; window.__rows = new Map([...document.querySelectorAll('#messages > [data-key]')].map(e => [e.dataset.key, e])); const c = document.getElementById("chat"), m = document.getElementById("messages");
  const anchor = () => { const r = c.getBoundingClientRect(); for (const el of m.children) { const b = el.getBoundingClientRect(); if (b.bottom > r.top + 1 && el.dataset.key) return [el.dataset.key, b.top - r.top]; } return null; };
  const tick = () => setTimeout(() => { window.__f.push({ follow0: follow, sh: c.scrollHeight, ch: c.clientHeight, fh: document.getElementById('form').offsetHeight, tb: document.getElementById('todoBar')?.offsetHeight, th: document.getElementById('thinking').offsetHeight, top: c.scrollTop, gap: c.scrollHeight - c.scrollTop - c.clientHeight, follow, a: anchor() }); if (!window.__stop) requestAnimationFrame(tick); }, 0);
  requestAnimationFrame(tick); };

async function soak(engine, viewport, reading) {
  const token = "k".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await engine.launch();
  try {
    const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
    const all = shape.map(m => ({ ...m, tools: m.tools?.map(t => t.images ? { ...t, images: t.images.map(() => ({ id: media, mimeType: "image/png" })) } : t) }));
    await fetch(`${base}/agent/s1/media/${media}`, { method: "PUT", headers: h, body: JSON.stringify({ mimeType: "image/png", data: png }) });
    let win = all.slice(0, 180), n = 0;
    const put = b => fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "phi-ui", named: true, cwd: "/tmp", footer: { right: "opus", status: "" }, messages: win, ...b }) });
    await put({ busy: true });
    // Playwright's headless WebKit stalls the page when the service worker registers; the soak is about the chat, so no SW.
    const page = await browser.newPage({ viewport, hasTouch: viewport.width < 1900, serviceWorkers: "block" });
    await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
    await page.goto(`${base}/#token=${token}`);
    if (process.env.PHI_SOAK_LOG) console.error('loaded');
    await page.waitForFunction(() => document.querySelectorAll("#messages > [data-key]").length > 50);
    if (process.env.PHI_SOAK_LOG) console.error('rendered');
    await page.waitForTimeout(800); if (process.env.PHI_SOAK_LOG) console.error('w1');
    if (reading) await page.evaluate(() => { const c = document.getElementById("chat"); userScrolling(); c.scrollTop = c.scrollHeight / 3; });
    await page.waitForTimeout(300); if (process.env.PHI_SOAK_LOG) console.error('w2');
    if (process.env.PHI_SOAK_LOG) console.error('ping', await page.evaluate(() => 1 + 1));
    await page.evaluate(record); if (process.env.PHI_SOAK_LOG) console.error('rec');
    for (let i = 0; i < steps; i++) {
      const next = all[(180 + i) % all.length], id = "live-" + i;
      const waits = i % 9 < 4 ? "Waiting for news-running: hold, check 21:09" : "";
      const todos = [{ id: "1", text: "Record", status: i > 20 ? "done" : "active" }, { id: "2", text: "Fix", status: i > 40 ? "done" : "pending" }].slice(0, 1 + (i % 2));
      // The todo bar is drawn from the core todo part of the screen model (core/screen-state.ts).
      const todo = todoPart(todos), screen = todo && todo.done < todo.total ? [{ kind: "todo", todo }] : [];
      // Streaming text grows, a tool runs, then the message lands and the window slides by one (exactly what the hub sends).
      const said = "x".repeat(40 + (i % 5) * 60);
      await put({ busy: true, streaming: said.slice(0, said.length / 2), screen, footer: { right: "opus", status: waits } });
      await page.waitForTimeout(30);
      await put({ busy: true, streaming: said, screen, footer: { right: "opus", status: waits } });
      await page.waitForTimeout(30);
      // As Pi does: the streamed reply lands as the message (same text, plus its tool calls); the window drops the oldest.
      win = [...win.slice(1), { ...next, id, role: "assistant", text: said }];
      await put({ busy: true, screen, footer: { right: "opus", status: waits } });
      // brook 12-01: the steer at step 30 follows again; under full-run load rAF slows, so collect enough reading frames first.
      if (i === 30 && reading) await page.waitForFunction(() => window.__f.filter(x => !x.follow).length > 110, null, { timeout: 60_000 });
      if (i === 30) await page.evaluate(() => { document.getElementById("input").value = "steer it"; document.getElementById("form").requestSubmit(); });
      await page.waitForTimeout(60);
      n++; if (process.env.PHI_SOAK_LOG && i % 10 === 0) console.error('step', i);
    }
    // brook 12-01: under full-run load rAF slows; wait for enough frames rather than a fixed time (the asserts need > 100).
    await put({ busy: false }); await page.waitForTimeout(600); await page.waitForFunction(() => window.__f.length > 120, null, { timeout: 60_000 }); if (process.env.PHI_SOAK_LOG) console.error('done steps');
    const f = await page.evaluate(() => { window.__stop = true; return window.__f; });
    f.rebuilt = await page.evaluate(() => { let n = 0, kept = 0; for (const e of document.querySelectorAll('#messages > [data-key]')) { const o = window.__rows.get(e.dataset.key); if (!o) continue; kept++; if (o !== e && o.outerHTML === e.outerHTML) { n++; (window.__why ||= []).push(e.dataset.key + ' ' + (o.outerHTML === e.outerHTML ? 'SAMEHTML' : (() => { const A = o.outerHTML, B = e.outerHTML; let i = 0; while (A[i] === B[i]) i++; return A.slice(i - 60, i + 100) + ' || ' + B.slice(i - 60, i + 100); })())); } } return { n, kept, why: (window.__why || []).slice(0, 4) }; });
    return f;
  } finally { /* WebKit can hang in close() on this Mac; never let that hold the result. */ await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]); await hub.close(); if (process.env.PHI_SOAK_LOG) console.error('closed'); }
}

const layouts = [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]];
const engines = [["chromium", chromium], ...(process.env.PHI_SKIP_WEBKIT ? [] : [["webkit", webkit]])];
for (const [ename, engine] of engines) for (const [layout, viewport] of (ename === "webkit" ? layouts.slice(0, 2) : layouts)) {
  test(`soak (${ename}, ${layout}), following: never moves up, never leaves the bottom`, { timeout: 120_000 }, async () => {
    const f = await soak(engine, viewport, false);
    if (process.env.PHI_SOAK_DUMP) (await import('node:fs')).writeFileSync(`${process.env.PHI_SOAK_DUMP}-${ename}-${layout}-${f === f ? (f.some(x => !x.follow) ? 'read' : 'follow') : ''}.json`, JSON.stringify(f));
    assert.ok(f.length > 100, `frames ${f.length}`);
    // A jump the reader sees: the rows in view move down (the view went up the chat). New content at the end moves them up;
    // trimming the oldest message at the top lowers scrollTop but moves nothing on screen.
    let ups = 0, worst = 0; for (let i = 1; i < f.length; i++) { const a = f[i - 1].a, b = f[i].a; if (a && b && a[0] === b[0] && b[1] - a[1] > 2) { ups++; worst = Math.max(worst, b[1] - a[1]); } }
    // Turn end (busy:false hides the Thinking line) is the last change; it must not move the view either (brook 11-09).
    const last = f.findLastIndex(x => x.th === 0), end = f.findLastIndex(x => x.th > 0);
    assert.ok(end < 0 || last < end || f.slice(end).every(x => x.a?.[0] === f[end].a?.[0] && Math.abs(x.a[1] - f[end].a[1]) <= 2), "turn end moved the view");
    assert.equal(ups, 0, `the view moved up the chat ${ups} times (worst ${Math.round(worst)}px)`);
    // Root cause on the live hub: the 200-message window slides by one per message and the old patcher rebuilt every row.
    assert.ok(f.rebuilt.kept > 30, `rows kept ${f.rebuilt.kept}`);
    assert.ok(f.rebuilt.n <= 2, `${f.rebuilt.n} of ${f.rebuilt.kept} unchanged rows were rebuilt\n${f.rebuilt.why.join('\n')}`);
    const off = f.filter(x => x.follow && x.gap > 4);
    assert.ok(off.length <= 2, `left the bottom while following in ${off.length} frames`);
  });
  test(`soak (${ename}, ${layout}), reading higher up: the row in view stays put while the chat updates`, { timeout: 120_000 }, async () => {
    const f = await soak(engine, viewport, true);
    if (process.env.PHI_SOAK_DUMP) (await import('node:fs')).writeFileSync(`${process.env.PHI_SOAK_DUMP}-${ename}-${layout}-${f === f ? (f.some(x => !x.follow) ? 'read' : 'follow') : ''}.json`, JSON.stringify(f));
    let shifts = 0, worst = 0;
    const read = f.filter(x => !x.follow);
    assert.ok(read.length > 100, `reading frames ${read.length}`);
    for (let i = 1; i < read.length; i++) { const a = read[i - 1].a, b = read[i].a; if (!a || !b || a[0] !== b[0]) continue; const d = Math.abs(b[1] - a[1]); if (d > 2) { shifts++; worst = Math.max(worst, d); } }
    assert.equal(shifts, 0, `the row in view moved ${shifts} times (worst ${Math.round(worst)}px)`);
  });
}
