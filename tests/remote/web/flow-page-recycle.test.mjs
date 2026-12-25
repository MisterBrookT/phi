// @area ui-phone @speed commit
// brook 2026-12-21 (via tools): Phi.app's web view grows from ~130 MB to 1.6 GB over 32 h. Fallback, approved: "recycle the
// view after it has been hidden a long time (default 10 min); never while visible, never while brook is typing; restore
// exactly the open session, tab, chat scroll, terminal scroll and composer draft; one setting to turn it off; Mac app only."
// Runs the real page-recycle script on a fake page; `invokes` are the page_recycle calls to the app.
import test from "node:test";
import assert from "node:assert/strict";
import termScript from "../../../plugins/remote/web/term/script/04-term.ts";
import { pageRecycleScript } from "../../../plugins/remote/web/page-recycle.ts";

function page({ mac = true, tauri = true, hidden = true, store = {}, session = {}, typing = false, sending = false, follow = true, top = true, extra = {} } = {}) {
  let now = 1e9, timer;
  const invokes = [], handlers = {}, docHandlers = {}, timeouts = [];
  const input = { id: "input", value: typing ? "half a thought" : "", selectionStart: 1, selectionEnd: 3 };
  const doc = {
    visibilityState: hidden ? "hidden" : "visible",
    documentElement: { classList: { contains: c => c === "is-mac-app" && mac } },
    activeElement: typing ? input : null,
    getElementById: id => (id === "input" ? input : null),
    querySelector: () => ({}), querySelectorAll: () => [],
    addEventListener: (k, f) => { docHandlers[k] = f; },
  };
  const g = {
    Date: { now: () => now }, setInterval: f => { timer = f; }, setTimeout: f => timeouts.push(f),
    localStorage: store, sessionStorage: session, document: doc, CSS: { escape: s => s },
    location: { pathname: "/v2/", search: "?tab=t7", origin: "http://127.0.0.1:8787" },
    addEventListener: (k, f) => { handlers[k] = f; }, dispatchEvent: e => handlers[e.type]?.(e), Event: class { constructor(t) { this.type = t; } },
    relayPending: new Set(), selectedImages: [], sending, follow,
    ...extra,
  };
  g.window = { top: null, phiLastKey: typing ? now - 2000 : 0, __TAURI_INTERNALS__: tauri ? { invoke: async (cmd, args) => { invokes.push([cmd, args]); } } : undefined };
  g.window.top = top ? g.window : {};
  new Function(...Object.keys(g), pageRecycleScript)(...Object.values(g));
  return {
    invokes, store, session, g, doc, timeouts,
    after: min => { now += min * 60000; if (typing) g.window.phiLastKey = now - 2000; timer(); return invokes.length; },
    show: () => { doc.visibilityState = "visible"; docHandlers.visibilitychange(); },
    hide: () => { doc.visibilityState = "hidden"; docHandlers.visibilitychange(); },
  };
}

test("recycles the Mac app's view once hidden 10 min, asking the app for the same page", () => {
  const p = page();
  assert.equal(p.after(9), 0, "not before the threshold");
  assert.equal(p.after(1.5), 1);
  assert.deepEqual(p.invokes[0], ["page_recycle", { url: "http://127.0.0.1:8787/v2/?tab=t7" }]);
  assert.equal(p.after(20), 1, "asks once");
});

test("never while visible, and the clock restarts on every show", () => {
  const p = page({ hidden: false });
  assert.equal(p.after(60), 0);
  p.hide(); p.after(8); p.show(); p.hide();
  assert.equal(p.after(8), 0, "8 + 8 min split by a show is not 10 min hidden");
  assert.equal(p.after(3), 1);
});

test("never while brook is typing or a send is in flight", () => {
  assert.equal(page({ typing: true }).after(11), 0);
  assert.equal(page({ sending: true }).after(11), 0);
  assert.equal(page({ extra: { relayPending: new Set([1]) } }).after(11), 0);
});

test("off with the setting, a custom threshold, and only in the Mac app", () => {
  assert.equal(page({ store: { phiRecycle: "off" } }).after(60), 0);
  assert.equal(page({ store: { phiRecycleMin: "30" } }).after(20), 0);
  assert.equal(page({ store: { phiRecycleMin: "30" } }).after(31), 1);
  assert.equal(page({ mac: false }).after(60), 0, "phone / browser");
  assert.equal(page({ tauri: false }).after(60), 0, "no app to ask");
  assert.equal(page({ top: false }).after(60), 0, "a page in a frame (the new page's chat tab) never asks");
});

test("saves session, tab, chat scroll, terminal scroll and draft; the new view puts them back", () => {
  const store = { phiRemoteSession: "s1" }, drafts = [];
  const p = page({ store, follow: false, extra: { anchor: () => ({ key: "m42", offset: 17 }), draftKey: () => "s1", drafts: () => JSON.parse(store.phiDrafts || "{}"), saveDraft: sid => { drafts.push(sid); store.phiDrafts = JSON.stringify({ [sid]: { t: "draft", s: 1, e: 3 } }); } } });
  p.g.window.phiCaptureTermScroll = () => p.session.phiTermScroll = '{"t7":120}';
  p.doc.getElementById("input").value = "draft";
  p.after(11);
  const saved = JSON.parse(store.phiRecycled);
  assert.equal(saved.url, "/v2/?tab=t7", "open tab rides in the URL; session stays in localStorage");
  assert.deepEqual(saved.chat, { key: "m42", offset: 17 });
  assert.equal(saved.term, '{"t7":120}');
  assert.equal(drafts.length, 1, "draft flushed to localStorage.phiDrafts");
  assert.equal(store.phiRemoteSession, "s1");
  // The new view: fresh sessionStorage, same localStorage.
  let restored = null, followed = true;
  const q = page({ hidden: true, store, extra: { restore: a => { restored = a; }, setFollow: v => { followed = v; } } });
  assert.equal(q.session.phiTermScroll, '{"t7":120}', "terminal scroll back for 04-term.ts");
  q.timeouts.shift()();
  assert.deepEqual(restored, { key: "m42", offset: 17 });
  assert.equal(followed, false);
  assert.equal(store.phiRecycled, undefined, "used once");
});

test("following the bottom saves no anchor (the chat sticks to the end as before)", () => {
  const store = {};
  page({ store, follow: true, extra: { anchor: () => ({ key: "x", offset: 1 }) } }).after(11);
  assert.equal(JSON.parse(store.phiRecycled).chat, undefined);
});

test("unverified draft or marker leaves the view intact and retries when safe", () => {
  for (const fault of ["throw draft", "ignore draft", "stale", "unkeyed", "attachments", "throw marker", "ignore marker"]) {
    let broken = true, hides = 0;
    const store = new Proxy({}, { set(target, key, value) {
      if (broken && key === "phiRecycled") {
        if (fault === "throw marker") throw Error("storage unavailable");
        if (fault === "ignore marker") return true;
      }
      return Reflect.set(target, key, value);
    } });
    const attachments = fault === "attachments" ? [{}] : [];
    const p = page({ store, extra: {
      selectedImages: attachments, draftKey: () => broken && fault === "unkeyed" ? "" : "s1",
      drafts: () => JSON.parse(store.phiDrafts || "{}"),
      saveDraft: sid => {
        if (broken && fault === "throw draft") throw Error("storage unavailable");
        if (broken && fault === "ignore draft") return;
        store.phiDrafts = JSON.stringify({ [sid]: { t: "draft", s: 1, e: broken && fault === "stale" ? 2 : 3 } });
      },
    } });
    p.doc.getElementById("input").value = "draft";
    p.g.addEventListener("pagehide", () => { hides++; });
    assert.equal(p.after(11), 0, fault);
    assert.equal(hides, 0, fault);
    broken = false; attachments.length = 0;
    assert.equal(p.after(1), 1, fault);
    assert.equal(hides, 0, fault);
  }
});

test("recycle refuses stale terminal storage and retries with fresh or cleared scroll", () => {
  for (const fault of ["throw", "ignore"]) {
    let blocked = true;
    const session = new Proxy({ phiTermScroll: '{"t7":33}' }, { set(target, key, value) {
      if (blocked) { if (fault === "throw") throw Error("fixture"); return true; }
      return Reflect.set(target, key, value);
    } });
    const p = page({ session });
    let offset = 120;
    const capture = termScript.split('\n').find(line => line.startsWith('window.phiCaptureTermScroll='));
    new Function('window', 'sessionStorage', 'tabs', 'termUp', capture)(p.g.window, session, new Map([["t7", { id: "t7", t: {} }]]), () => offset);
    assert.equal(p.after(11), 0, fault);
    assert.equal(p.store.phiRecycled, undefined);
    blocked = false;
    if (fault === "ignore") offset = 0;
    assert.equal(p.after(1), 1);
    assert.equal(JSON.parse(p.store.phiRecycled).term, offset ? '{"t7":120}' : '{}');
  }
});

test("a v2 chat frame must independently confirm its composer is safe", () => {
  const p = page(), frame = { contentWindow: {} };
  p.doc.querySelectorAll = () => [frame];
  assert.equal(p.after(11), 0, "unready frame");
  frame.contentWindow.phiRecycleComposerSafe = () => false;
  assert.equal(p.after(1), 0, "frame with unsaved data");
  frame.contentWindow.phiRecycleComposerSafe = () => true;
  assert.equal(p.after(1), 1);
});
