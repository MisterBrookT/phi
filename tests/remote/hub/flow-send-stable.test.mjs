// @area chat @speed pr
// brook 11-02 (iPad): sending a message made the chat jump up and down (after waits moved onto the Thinking line).
// Drive the real page through a send as Pi does it (user message, busy, streaming, done), with and without a wait,
// and record every animation frame: the chat must stay at the bottom, with one Thinking line and no duplicates.
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { screenRows, statusPart, todoPart } from "../../../plugins/core/screen-state.ts";
// brook 11-10 (core step 4e): the wait has one source, the screen model's status row (core/live-line.ts liveWait); the
// old `peerWait` and `footer.status` fields are not read any more, so these cases ship the wait as that row.
const waitRow = (text, busy) => screenRows({ status: statusPart(text, busy) });

const record = () => { window.__f = []; const c = document.getElementById("chat"); const tick = () => { const m = document.getElementById("messages");
  window.__f.push({ t: performance.now(), top: Math.round(c.scrollTop), gap: Math.round(c.scrollHeight - c.scrollTop - c.clientHeight), think: [...document.querySelectorAll("#thinking:not([hidden]) .bubble.typing")].filter(b => getComputedStyle(b).visibility !== "hidden").length, users: [...m.querySelectorAll(".msg.user .bubble")].filter(b => b.textContent.includes("SENT-ME")).length, h: Math.round(c.scrollHeight), order: (() => { const rows = [...m.children]; const u = rows.findIndex(r => r.textContent.includes("SENT-ME")), k = (document.querySelector("#thinking").hidden ? -1 : rows.length); return u < 0 || k < 0 ? "" : u < k ? "user-first" : "think-first"; })(), uy: (() => { const b = [...m.querySelectorAll(".bubble")].find(b => b.textContent.includes("SENT-ME")); return b ? Math.round(b.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop) : -1; })() }); if (!window.__stop) requestAnimationFrame(tick); }; requestAnimationFrame(tick); };

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) for (const wait of [true, false]) {
  test(`send (${layout}, ${wait ? "with" : "without"} a wait): the chat stays at the bottom, one Thinking line, no duplicates`, async t => {
    const token = "s".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
    t.after(async () => { await browser.close(); await hub.close(); });
    const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
    const msgs = Array.from({ length: 30 }, (_, i) => ({ id: "m" + i, role: i % 2 ? "assistant" : "user", text: `msg ${i} ` + "word ".repeat(50) }));
    const put = b => fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "w", named: true, cwd: "/tmp", messages: msgs, ...(wait ? { screen: waitRow("Waiting on news-running", !!b.busy) } : {}), ...b }) });
    await put({ busy: false });
    const page = await browser.newPage({ viewport, hasTouch: viewport.width < 1900 });
    await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
    await page.goto(`${base}/#token=${token}`);
    await page.getByText("msg 29").waitFor(); await page.waitForTimeout(400);
    await page.evaluate(record);
    await page.fill("#input", "SENT-ME please check"); await page.evaluate(() => document.getElementById("form").requestSubmit()); await page.waitForFunction(() => !document.getElementById("input").value);
    // Pi: the message lands, the turn starts (busy), text streams in, the turn ends. Each step is a separate state push.
    const user = { id: "u1", role: "user", text: "SENT-ME please check" };
    // Pi takes a moment to pick the message up (the iPad saw the pending message sit there first).
    await page.waitForTimeout(900); await put({ busy: true, messages: [...msgs, user] });
    await page.waitForTimeout(300); await put({ busy: true, messages: [...msgs, user], streaming: "Checking now" });
    await page.waitForTimeout(300); await put({ busy: true, messages: [...msgs, user], streaming: "Checking now, " + "more ".repeat(40) });
    await page.waitForTimeout(300); await put({ busy: false, messages: [...msgs, user, { id: "a1", role: "assistant", text: "Checking now, " + "more ".repeat(40) + " ENDLINE" }] });
    await page.getByText("ENDLINE").waitFor(); await page.waitForTimeout(500);
    const f = await page.evaluate(() => { window.__stop = true; return window.__f; });
    const off = f.filter(x => x.gap > 4);
    assert.ok(off.length <= 1, `left the bottom in ${off.length} frames: ${JSON.stringify(off.slice(0, 6))}`);
    let ups = 0; for (let i = 1; i < f.length; i++) if (f[i].top < f[i - 1].top - 8) ups++;
    // Never: at agent_end the Thinking line goes blank but keeps its height while following (brook 11-09, remote-soak).
    assert.ok(ups === 0, `the chat scrolled up by itself ${ups} times`);
    assert.ok(f.every(x => x.think <= 1), "at most one Thinking line");
    assert.ok(f.every(x => x.users <= 1), "the sent message never shows twice");
    assert.ok(f.every(x => x.order !== "think-first"), `the sent message never sits below the Thinking line: ${JSON.stringify(f.filter(x => x.order === "think-first").slice(0, 2))}`);
    // Its place in the chat never moves once shown (no reflow above it).
    const ys = [...new Set(f.filter(x => x.uy >= 0).map(x => x.uy))];
    assert.ok(ys.length <= 1 || Math.max(...ys) - Math.min(...ys) <= 4, "sent message moved: " + ys.join(","));
    assert.equal(f.at(-1).users, 1);
    assert.equal(f.at(-1).think, 0, "after the turn: no Thinking line (brook 12-03: a wait rides the strip, not the spinner)");
  });
}

for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
  test(`wait line (${layout}): stays shown, same node, across busy and idle updates, whatever the footer says`, async t => {
    const token = "w".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
    t.after(async () => { await browser.close(); await hub.close(); });
    const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
    const msgs = Array.from({ length: 20 }, (_, i) => ({ id: "m" + i, role: i % 2 ? "assistant" : "user", text: `msg ${i} ` + "word ".repeat(40) }));
    const status = "Waiting on news-running: hold, check 21:09";
    const put = b => fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "w", named: true, cwd: "/tmp", messages: msgs, screen: waitRow(status, !!b.busy), ...b }) });
    await put({ busy: false, footer: { right: "opus", status } });
    const page = await browser.newPage({ viewport, hasTouch: viewport.width < 1900 });
    await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
    await page.goto(`${base}/#token=${token}`);
    // brook 12-03: the wait rides the one strip under the messages, not the Thinking line.
    await page.locator('#wsStrip [data-insp-go="waits"]').getByText("news-running").waitFor();
    await page.evaluate(() => { document.querySelector('#wsStrip [data-insp-go="waits"]').__mark = 1; window.__seen = []; const c = document.getElementById("chat");
      const tick = () => { const b = [...document.querySelectorAll('#wsStrip:not([hidden]) [data-insp-go="waits"]')]; window.__seen.push({ n: b.length, same: b[0]?.__mark === 1, text: b[0]?.textContent ?? "", gap: Math.round(c.scrollHeight - c.scrollTop - c.clientHeight) }); if (!window.__stop) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    // The wait row stays in the screen model while a turn runs (statusPart keeps a wait when working); the footer's own
    // status text comes and goes, and changes nothing.
    const steps = [{ busy: true, footer: { right: "opus" } }, { busy: true, footer: { right: "opus", status } }, { busy: true, footer: { right: "opus" } }, { busy: false, footer: { right: "opus", status } }, { busy: false, footer: { right: "opus", status } }];
    for (const s of steps) { await put(s); await page.waitForTimeout(250); }
    await page.waitForFunction(() => window.__seen.length > 20, null, { timeout: 30_000 }); // frames, not time: rAF slows under load
    const seen = await page.evaluate(() => { window.__stop = true; return window.__seen; });
    assert.ok(seen.length > 20);
    assert.ok(seen.every(x => x.n === 1), "the line never disappears or doubles");
    assert.ok(seen.every(x => x.same), "the same row the whole time (no remount)");
    assert.ok(seen.every(x => x.text.includes("news-running")), "the wait text never flips to something else");
    assert.ok(seen.every(x => x.gap <= 4), "the chat stays at the bottom");
  });
}

// Pi's Mac dock order (chat-viewport.js): chat, queued "Steering: …" rows, the Working line, widgets (todo), input.
// A steer waits as a Steering row above the Thinking line until Pi takes it, then shows once as a normal message.
for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
  test(`steer while busy (${layout}): a Steering row above the Thinking line, then one normal message when Pi takes it, chat stays at the bottom`, async t => {
    const token = "q".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
    t.after(async () => { await browser.close(); await hub.close(); });
    const base = `http://127.0.0.1:${hub.port}`, h = { authorization: `Bearer ${token}` };
    const msgs = Array.from({ length: 20 }, (_, i) => ({ id: "m" + i, role: i % 2 ? "assistant" : "user", text: `msg ${i} ` + "word ".repeat(40) }));
    const put = b => fetch(`${base}/agent/s1`, { method: "PUT", headers: h, body: JSON.stringify({ name: "w", named: true, cwd: "/tmp", footer: { right: "opus", status: "" }, ...b }) });
    await put({ busy: true, messages: msgs, streaming: "Working on it" });
    const page = await browser.newPage({ viewport, hasTouch: viewport.width < 1900 });
    await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
    await page.goto(`${base}/#token=${token}`);
    await page.getByText("Working on it").waitFor(); await page.waitForTimeout(300);
    await page.evaluate(() => { window.__s = []; const c = document.getElementById("chat"); const tick = () => {
      const hits = [...document.querySelectorAll("#chat .bubble, #chat .steer-line")].filter(b => b.textContent.includes("STEER-ME"));
      const pos = !hits.length ? "" : hits[0].closest("#steers") ? "queued" : "chat";
      window.__s.push({ n: hits.length, pos, gap: Math.round(c.scrollHeight - c.scrollTop - c.clientHeight) }); if (!window.__stop) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    await page.fill("#input", "STEER-ME also lint"); await page.evaluate(() => document.getElementById("form").requestSubmit());
    await page.waitForFunction(() => !document.getElementById("input").value);
    await page.waitForTimeout(600);
    // Pi takes the steer: it becomes a user message after the reply so far; the turn goes on.
    await put({ busy: true, messages: [...msgs, { id: "a1", role: "assistant", text: "Working on it" }, { id: "u1", role: "user", text: "STEER-ME also lint" }] });
    await page.waitForTimeout(600);
    const s = await page.evaluate(() => { window.__stop = true; return window.__s; });
    const seq = s.map(x => x.pos).filter((p, i, a) => p && p !== a[i - 1]);
    assert.deepEqual(seq, ["queued", "chat"], "a Steering row while pending, then a chat message, once");
    assert.ok(s.every(x => x.n <= 1), "never shown twice");
    assert.ok(s.filter(x => x.gap > 4).length <= 1, "the chat stays at the bottom");
    assert.equal(s.at(-1).n, 1);
  });
}

// The whole bottom area in the Mac's order, top to bottom: chat, Steering rows, Thinking line, todo, input.
for (const [layout, viewport] of [["iPhone", { width: 402, height: 874 }], ["iPad", { width: 1180, height: 820 }], ["monitor", { width: 1920, height: 1080 }]]) {
  test(`bottom area follows the Mac order (${layout}): chat, Steering, Thinking, todo, input`, async t => {
    const token = "o".repeat(32), hub = await startRemoteHub({ token, port: 0 }), browser = await chromium.launch();
    t.after(async () => { await browser.close(); await hub.close(); });
    const base = `http://127.0.0.1:${hub.port}`;
    await fetch(`${base}/agent/s1`, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "w", named: true, cwd: "/tmp", busy: true, footer: { right: "opus" },
      screen: screenRows({ status: statusPart("Waiting on news-running", true), todo: todoPart([{ id: "1", text: "Ship it", status: "active" }]) }), messages: [{ id: "m", role: "user", text: "LAST-CHAT" }] }) });
    const page = await browser.newPage({ viewport, hasTouch: viewport.width < 1900 });
    await page.addInitScript(() => { localStorage.phiRemoteSession = "s1"; });
    await page.goto(`${base}/#token=${token}`);
    await page.getByText("LAST-CHAT").waitFor();
    await page.fill("#input", "QUEUED-ONE"); await page.evaluate(() => document.getElementById("form").requestSubmit());
    await page.locator("#steers").getByText("Steering: QUEUED-ONE").waitFor();
    const y = async sel => (await page.locator(sel).first().boundingBox())?.y;
    const ys = [await y("text=LAST-CHAT"), await y("#steers .steer-line"), await y("#thinking:not([hidden])"), await y("#wsStrip"), await y("#input")]; /* brook 11-26: the todo is a count in the counts line; its rows live in the inspector */
    assert.ok(ys.every(v => typeof v === "number"), JSON.stringify(ys));
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] > ys[i - 1], `order broken at ${i}: ${ys.join(",")}`);
    assert.equal((await page.locator("#thinking .tl-t").textContent()), "Thinking...", "brook 12-03: the Working line keeps Pi's text");
    assert.equal(await page.locator('#wsStrip [data-insp-go="waits"]').textContent(), "waiting on news-running", "the wait is in the strip");
  });
}
