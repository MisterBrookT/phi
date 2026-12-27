// @area relay/pins @speed pr
// @passes-on-base speed-up only (fake clock instead of real 560 ms waits); proven to fail when the hold delay breaks
import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { parseHTML } from 'linkedom';
import { remoteAppHtml } from '../../../plugins/remote/web/build.ts';

const script = remoteAppHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
// brook 11-23 preview redesign: pages come from preview?what=full (pages count), then what=full&page=N per page.
// These drive renderDocumentPages (the viewer's PDF/slide renderer) with a fake preview API.
function viewer(api, extra = {}) {
  const { document } = parseHTML('<div id="fileBody"><div class="pv-full"></div></div>');
  const start = script.indexOf('async function renderDocumentPages(');
  const code = script.slice(start, script.indexOf('\n/* An HTML file', start));
  const context = { document, $: id => document.getElementById(id), pvApi: (q, extra) => api(q + (extra || '')), pvQ: t => 'path=' + t.path, pageWidth: () => Math.max(400, Math.min(1600, Math.round((extra.innerWidth ?? 800) * (extra.devicePixelRatio ?? 1)))), URL, console, innerWidth: 800, ...extra };
  const render = runInNewContext(code + ';renderDocumentPages', context);
  const job = { off: false };
  return { document, context, job, open: async (path, kind) => { const box = document.querySelector('.pv-full'); const doc = await api('meta'); return render({ path }, { pages: doc.pages, label: kind === 'slides' ? 'Slide' : 'Page' }, job, box); } };
}
const pageOf = q => (q.match(/&page=\d+&width=\d+/) || [''])[0];

test('PDF and PowerPoint display every page without a native PDF iframe', async () => {
  for (const kind of ['pdf', 'slides']) {
    const calls = [];
    const app = viewer(async q => {
      if (q === 'meta') return { pages: 2 };
      calls.push(pageOf(q));
      return { mime: 'image/jpeg', image: '/9j/AA==' };
    });
    await app.open('/home/demo.' + (kind === 'pdf' ? 'pdf' : 'pptx'), kind);
    assert.equal(app.document.querySelectorAll('.document-page img').length, 2);
    assert.equal(app.document.querySelector('iframe'), null);
    assert.deepEqual(calls, ['&page=1&width=800', '&page=2&width=800']);
    assert.equal(app.document.querySelector('img').alt, `${kind === 'pdf' ? 'Page' : 'Slide'} 1`);
    assert.equal(app.document.querySelector('figcaption, .file-meta'), null, 'brook 11-25: no captions or hint lines');
  }
});

// brook 11-25: "retry a failed fetch once": one failure is retried by itself; a second shows the Retry button.
test('failed pages retry once, then offer a working retry rather than a stuck loading state', async () => {
  let attempts = 0;
  const once = viewer(async q => { if (q === 'meta') return { pages: 1 }; if (++attempts === 1) throw Error('blip'); return { mime: 'image/jpeg', image: '/9j/AA==' }; });
  await once.open('/home/demo.pdf', 'pdf');
  assert.equal(once.document.querySelectorAll('.document-page img').length, 1, 'one failure is retried automatically');
  attempts = 0;
  const app = viewer(async q => {
    if (q === 'meta') return { pages: 1 };
    if (++attempts <= 2) throw Error('Temporary page failure');
    return { mime: 'image/jpeg', image: '/9j/AA==' };
  });
  await app.open('/home/demo.pdf', 'pdf');
  const retry = app.document.querySelector('.document-page button');
  assert.equal(retry.textContent, 'Retry page 1');
  retry.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.document.querySelectorAll('.document-page img').length, 1);
});

test('closing a document during page loading prevents stale pages', async () => {
  let app;
  app = viewer(async q => {
    if (q === 'meta') return { pages: 2 };
    app.job.off = true;
    return { mime: 'image/jpeg', image: '/9j/AA==' };
  });
  await app.open('/home/demo.pdf', 'pdf');
  assert.equal(app.document.querySelectorAll('.document-page img').length, 0);
});

// brook 2026-05 (iPad): "slow and not sharp ... fast to first page". Rule: pages are asked at the page width x devicePixelRatio
// (capped 1600), one case per layout. brook 11-25 ("only page 1 rendered, other pages never loaded"): every page is asked
// right away in page order (page 1 first), not when it scrolls near. brook 12-27: page 1 is asked alone, the others when it is there.
for (const [layout, w, dpr, want] of [['iPhone', 402, 3, 1206], ['iPad', 1180, 2, 1600], ['monitor', 1920, 1, 1600]]) {
  test(`document pages: sharp width, page 1 first, every page without scrolling (${layout} ${w}px)`, async () => {
    const calls = []; let before1 = 0;
    const app = viewer(async q => {
      if (q === 'meta') return { pages: 5 };
      calls.push(pageOf(q));
      if (calls.length === 1) { await new Promise(r => setImmediate(r)); before1 = calls.length; }
      return { mime: 'image/jpeg', image: '/9j/AA==' };
    }, { innerWidth: w, devicePixelRatio: dpr });
    await app.open('/home/demo.pdf', 'pdf');
    assert.equal(before1, 1, 'nothing else is asked until page 1 is there');
    assert.deepEqual(calls, [1, 2, 3, 4, 5].map(n => `&page=${n}&width=${want}`));
    assert.equal(app.document.querySelectorAll('.document-page img').length, 5);
  });
}

// brook 2026-12-02 (test cost): the long-press waits ran on the real clock (560 ms x 10 = 8 s); the page code runs in a
// sandbox, so it gets a fake clock instead and a hold is tick(560).
function fakeClock() {
  let now = 0, id = 0; const due = new Map();
  const RealDate = Date;
  const FakeDate = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
  return {
    api: { setTimeout: (f, ms = 0) => { due.set(++id, [now + ms, f]); return id; }, clearTimeout: k => due.delete(k), Date: FakeDate },
    tick(ms) { const end = now + ms; for (;;) { const next = [...due].filter(([, [t]]) => t <= end).sort((a, b) => a[1][0] - b[1][0])[0]; if (!next) break; due.delete(next[0]); now = next[1][0]; next[1][1](); } now = end; },
  };
}

// brook 2026-05 (iPad): "single tap must do nothing ... open the viewer on double-tap or long-press". Rule for PDF/slide pages.
// A chat PDF thumbnail is a link: one tap opens the document.
test('PDF pages: single tap does nothing; double-tap or long-press opens the viewer', async () => {
  const { document } = parseHTML('<div id="messages"><img id="chat" data-open-path="/a.png" src="data:image/png;base64,AA"><img id="pdf" class="md-pdf" data-open-path="/a.pdf" data-open-kind="pdf" src="data:x"></div><figure class="document-page"><img id="page" src="data:image/jpeg;base64,AA"></figure><div id="imageViewer" hidden></div><img id="fullImage">');
  const start = script.indexOf("document.addEventListener('click',e=>{const im=e.target.closest('#messages img[data-open-path]')");
  const code = script.slice(start, script.indexOf('\n', script.indexOf("document.addEventListener('touchstart'", start)));
  const opened = [], clock = fakeClock();
  runInNewContext(code, { document, $: id => document.getElementById(id), openFile: (p, k) => opened.push([p, k]), ...clock.api, Math });
  const fire = (id, type) => document.getElementById(id).dispatchEvent(new document.defaultView.Event(type, { bubbles: true, cancelable: true }));
  const viewer = document.getElementById('imageViewer');
  fire('page', 'click');
  assert.equal(viewer.hidden, true, 'single tap on a page does nothing');
  fire('page', 'dblclick');
  assert.equal(viewer.hidden, false, 'double-tap opens the viewer');
  viewer.hidden = true;
  const touch = (type, x = 5) => { const ev = new document.defaultView.Event(type, { bubbles: true, cancelable: true }); ev.touches = type === 'touchend' ? [] : [{ clientX: x, clientY: 5 }]; document.getElementById('page').dispatchEvent(ev); };
  touch('touchstart'); touch('touchend');
  assert.equal(viewer.hidden, true, 'a short touch does nothing');
  touch('touchstart'); clock.tick(560);
  assert.equal(viewer.hidden, false, 'long-press opens the viewer');
  touch('touchend'); viewer.hidden = true;
  touch('touchstart'); touch('touchmove', 60); clock.tick(560);
  assert.equal(viewer.hidden, true, 'scrolling cancels the long-press');
  fire('pdf', 'click');
  assert.deepEqual(opened, [['/a.pdf', 'pdf']]);
  assert.equal(viewer.hidden, true);
});

// brook 2026-11-19: "Apply the SAME rule to chat images": a loaded chat picture (markdown img or .image-card) ignores a
// single tap; double-tap or ~0.5s hold opens the viewer, a 10px move cancels the hold. Same handlers on every layout.
for (const [layout, w] of [['iPhone', 402], ['iPad', 1180], ['monitor', 1920]]) {
  test(`chat images: single tap does nothing; double-tap or hold opens the viewer (${layout} ${w}px)`, async () => {
    const { document } = parseHTML('<div id="messages"><img id="chat" data-open-path="/a.png" src="data:image/png;base64,AA"><button class="image-card loaded" data-image="m1"><img id="card" src="data:image/png;base64,BB"></button><img id="pdf" class="md-pdf" data-open-path="/a.pdf" data-open-kind="pdf" src="data:x"></div><div id="imageViewer" hidden></div><img id="fullImage">');
    const start = script.indexOf("document.addEventListener('click',e=>{const im=e.target.closest('#messages img[data-open-path]')");
    const code = script.slice(start, script.indexOf('\n', script.indexOf("document.addEventListener('touchstart'", start)));
    const opened = [], cards = [], clock = fakeClock();
    const viewer = document.getElementById('imageViewer');
    runInNewContext(code, { document, innerWidth: w, $: id => document.getElementById(id), openFile: (p, k) => opened.push([p, k]), openImageCard: c => { cards.push(c.dataset.image); viewer.hidden = false; }, ...clock.api, Math });
    const fire = (id, type) => document.getElementById(id).dispatchEvent(new document.defaultView.Event(type, { bubbles: true, cancelable: true }));
    const touch = (id, type, x = 5) => { const ev = new document.defaultView.Event(type, { bubbles: true, cancelable: true }); ev.touches = type === 'touchend' ? [] : [{ clientX: x, clientY: 5 }]; document.getElementById(id).dispatchEvent(ev); };
    for (const id of ['chat', 'card']) {
      fire(id, 'click');
      assert.equal(viewer.hidden, true, id + ': single tap does nothing');
      touch(id, 'touchstart'); touch(id, 'touchend');
      assert.equal(viewer.hidden, true, id + ': a short touch does nothing');
      fire(id, 'dblclick');
      assert.equal(viewer.hidden, false, id + ': double-tap opens the viewer');
      viewer.hidden = true;
      touch(id, 'touchstart'); clock.tick(560);
      assert.equal(viewer.hidden, false, id + ': hold opens the viewer');
      touch(id, 'touchend'); viewer.hidden = true;
      touch(id, 'touchstart'); touch(id, 'touchmove', 20); clock.tick(560);
      assert.equal(viewer.hidden, true, id + ': moving 10px+ cancels the hold');
      touch(id, 'touchend');
    }
    assert.equal(document.getElementById('fullImage').src, 'data:image/png;base64,AA');
    assert.deepEqual(cards, ['m1', 'm1'], 'the card opens through its own full-image loader');
    assert.deepEqual(opened, []);
    fire('pdf', 'click');
    assert.deepEqual(opened, [['/a.pdf', 'pdf']], 'a PDF thumbnail is a link: one tap opens the document');
    assert.match(script, /#messages img\[data-open-path\]:not\(\.md-pdf\),#messages \.image-card img\{-webkit-touch-callout:none/, 'iOS callout off on chat pictures');
  });
}
