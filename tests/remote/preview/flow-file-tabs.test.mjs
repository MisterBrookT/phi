// @area relay/pins @speed pr @mac
// @mac: the PDF pages render with pdftoppm (poppler), installed on the Mac, not on the CI runner
// brook 2026-12-27: "when i click the file link in the repo, just open it, as another tab in the main session; these parts could
// refer to orca." and PDF speed: "page 1 first and alone, the other pages behind it; the tab shows the file name and the page's
// shape at once". Real page, relay, agent and hub. Layouts: iPhone 402 (full screen with Close), iPad 1180, monitor 1920.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { rig } from './rig.mjs';
import { renderRemoteMarkdown } from '../../../plugins/remote/session/remote-markdown.ts';

const pdf = resolve('scripts/fixtures/document-6pages.pdf');
const code = n => Array.from({ length: n }, (_, i) => `const line${i + 1} = ${i + 1};`).join('\n') + '\n';
const prose = (n, word) => `# Notes ${word}\n\n` + Array.from({ length: n }, (_, i) => `Paragraph ${i + 1} of the notes.`).join('\n\n') + '\n';
let R; const ends = [];
test.before(async () => {
  R = await rig({ after: f => ends.push(f) }, { prepare: d => copyFile(pdf, join(d, 'doc6.pdf')) });
});
test.after(async () => { for (const f of ends) await f(); });

/** Fresh files and a session whose long chat names them. */
async function start(width, session = 'fx') {
  const f = name => join(R.dir, name);
  await writeFile(f('code.ts'), code(300)); await writeFile(f('notes.md'), prose(120, 'one')); await writeFile(f('.env'), 'SECRET=1');
  const links = '`code.ts:120` `notes.md` `doc6.pdf` `code.ts`';
  const messages = [...Array.from({ length: 40 }, (_, i) => ({ id: 'm' + i, role: i % 2 ? 'assistant' : 'user', text: `message ${i}`, timestamp: 1 + i })),
    { id: 'links', role: 'assistant', text: 'fixture ready', html: '<p>fixture ready</p>' + renderRemoteMarkdown(links, { home: join(R.dir, '..'), dirs: [R.dir] }), timestamp: 100 }];
  const state = { name: 'fixtures', messages };
  await R.put(session, state);
  const page = await R.open(width);
  await page.locator('#messages .file-chip').nth(3).waitFor();
  return { page, f, state, chip: n => page.locator('#messages .file-chip').nth(n) };
}
/** The tabs' names; the chat's own tab is 'Chat' here: on a wide page it has the session's name (flow-top-line.test.mjs). */
const tabs = page => page.locator('#wsTabs .ws-tab').evaluateAll(all => all.map(b => b.dataset.wsTab === 'chat' ? 'Chat' : b.querySelector('.ws-t').innerText));
const pane = page => page.evaluate(() => ({ file: !fileView.hidden, chat: document.getElementById('chat').offsetParent !== null }));
const reading = page => page.evaluate(() => document.getElementById('fileScroll').scrollTop);
const scroll = async (page, y) => { await page.evaluate(y => { const s = document.getElementById('fileScroll'); s.dispatchEvent(new Event('wheel')); s.scrollTop = y; }, y); await page.waitForFunction(y => Math.abs(fileFront.scroll - y) < 2, y); };
const settled = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
/** A tap that is not the second half of a double tap. */
const later = page => page.evaluate(() => { fileOpened = 0; wsTap = {}; });
const errorsOf = page => { const e = []; page.on('pageerror', x => e.push(x.message)); return e; };

for (const W of [1180, 1920]) test(`${W}px: a tapped file is a tab beside Chat; one tap reuses the preview tab, a double tap, Keep or an edit makes it stay`, { timeout: 90000 }, async () => {
  const { page, chip, f } = await start(W), errors = errorsOf(page);
  await chip(1).click(); await page.locator('#fileBody .doc h1').waitFor();
  assert.deepEqual(await tabs(page), ['Chat', 'notes.md']);
  assert.deepEqual(await pane(page), { file: true, chat: false }, 'the file has the main area');
  // Only the main area: the tab bar and the session list stay on screen.
  const at = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return { bar: r('#wsTabs').bottom, file: r('#fileView').top, left: r('#fileView').left, side: r('aside.list').right }; });
  assert.ok(at.file >= at.bar - 1 && at.left >= at.side - 1, JSON.stringify(at));
  // One tap on another file: the same tab, in its place.
  await later(page); await page.click('#wsTabs [data-ws-tab=chat]'); await chip(2).click();
  assert.deepEqual(await tabs(page), ['Chat', 'doc6.pdf']);
  assert.equal(await page.evaluate(() => fileDocs.size), 1, 'the replaced file is let go');
  // Keep: the next file gets a tab of its own.
  await page.click('#keepFile'); assert.equal(await page.isVisible('#keepFile'), false);
  await later(page); await page.click('#wsTabs [data-ws-tab=chat]'); await chip(3).click();
  assert.deepEqual(await tabs(page), ['Chat', 'doc6.pdf', 'code.ts']);
  // The same file is never open twice, also when its link names a line.
  await later(page); await page.click('#wsTabs [data-ws-tab=chat]'); await chip(0).click();
  await later(page); await page.click('#wsTabs [data-ws-tab=chat]'); await chip(2).click();
  assert.deepEqual(await tabs(page), ['Chat', 'doc6.pdf', 'code.ts']);
  // A double tap on the preview's tab keeps it.
  await later(page); await page.locator('#wsTabs .ws-tab').nth(2).dblclick();
  assert.equal(await page.locator('#wsTabs .preview').count(), 0);
  // A double tap on a link: the second tap lands on the file that came, and keeps it.
  await later(page); await page.click('#wsTabs [data-ws-tab=chat]'); await chip(1).dblclick();
  assert.deepEqual(await tabs(page), ['Chat', 'doc6.pdf', 'code.ts', 'notes.md']); assert.equal(await page.locator('#wsTabs .preview').count(), 0, 'kept by the double tap');
  // An edit keeps it too.
  await page.evaluate(p => openFile(p), f('sample.js')); assert.equal(await page.locator('#wsTabs .preview').count(), 1);
  await page.click('#editFile'); await page.locator('#fileBody textarea').waitFor(); assert.equal(await page.locator('#wsTabs .preview').count(), 0, 'kept by the edit');
  // x closes it and goes back to the chat; the others stay.
  await page.locator('#wsTabs .ws-tab.on .ws-x').click();
  assert.deepEqual(await tabs(page), ['Chat', 'doc6.pdf', 'code.ts', 'notes.md']); assert.deepEqual(await pane(page), { file: false, chat: true });
  assert.deepEqual(errors, []); await page.context().close();
});

// CI 2026-12-27 (flow-editor): Close tapped twice within 450 ms of opening; the second tap was taken for a double tap on the link.
for (const W of [402, 1180, 1920]) test(`${W}px: just after a file opens, two quick taps somewhere else both count and do not keep the tab`, { timeout: 60000 }, async () => {
  const { page, chip } = await start(W);
  const r = await chip(1).evaluate(link => {
    const tap = el => { const b = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 })); };
    tap(link); const opened = fileOpened > 0, page = document.getElementById('filePage').parentElement; let got = 0; page.addEventListener('click', () => got++); tap(page); tap(page);
    return { opened, got, preview: wsFocused().preview === true };
  });
  assert.deepEqual(r, { opened: true, got: 2, preview: true });
  await page.close();
});

// CI 2026-12-27 (flow-web-reader): a file came right after a tap on Close, but not from it; the next tap on Close was swallowed.
for (const W of [402, 1180, 1920]) test(`${W}px: a file that opens just after a tap, but not by it, does not take the next tap`, { timeout: 60000 }, async () => {
  const { page, f } = await start(W);
  const r = await page.evaluate(path => {
    let got = 0; addEventListener('click', () => got++); const tap = () => document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 300, clientY: 20 }));
    tap(); void openFile(path); tap(); return { got, preview: wsFocused().preview === true };
  }, f('notes.md'));
  assert.deepEqual(r, { got: 2, preview: true });
  await page.close();
});

test('402px: a file covers the screen; Close is the way back to the chat, or to the Files list it came from', { timeout: 60000 }, async () => {
  const { page, chip, f } = await start(402), errors = errorsOf(page);
  await chip(1).click(); await page.locator('#fileBody .doc h1').waitFor();
  const r = await page.evaluate(() => { const b = document.getElementById('fileView').getBoundingClientRect(); return [b.x, b.y, b.width, b.height, innerHeight]; });
  assert.deepEqual(r.slice(0, 4), [0, 0, 402, r[4]]);
  assert.equal(await page.isVisible('#keepFile'), false, 'no tabs to keep here');
  await page.click('#closeFile'); assert.deepEqual(await pane(page), { file: false, chat: true }); assert.equal(await page.isVisible('#wsTabs'), false, 'nothing is left behind');
  await later(page); await page.evaluate(() => setFiles(true)); await page.locator(`#fileList [data-open="${f('notes.md')}"]`).click(); await page.locator('#fileBody .doc h1').waitFor();
  await page.click('#closeFile'); assert.equal(await page.isVisible('#fileList'), true, 'the list is still there');
  assert.deepEqual(errors, []); await page.context().close();
});

for (const W of [402, 1180, 1920]) test(`${W}px: the chat keeps its scroll and draft behind a file, and each file its own scroll place`, { timeout: 60000 }, async () => {
  const { page, chip, f } = await start(W);
  await page.fill('#input', 'half a thought');
  await page.evaluate(() => { const c = document.getElementById('chat'); setFollow(false); c.scrollTop = 200; }); await settled(page);
  const was = await page.evaluate(() => document.getElementById('chat').scrollTop);
  await page.evaluate(p => openFile(p), f('notes.md')); await page.locator('#fileBody .doc h1').waitFor(); await scroll(page, 700);
  if (W > 600) {
    await page.click('#keepFile'); await page.evaluate(p => openFile(p), f('code.ts')); await page.locator('#fileBody .cl').first().waitFor(); assert.equal(await reading(page), 0, 'a new file starts at its top'); await scroll(page, 300);
    await page.locator('#wsTabs .ws-tab').nth(1).click(); assert.equal(await reading(page), 700);
    await later(page); await page.locator('#wsTabs .ws-tab').nth(2).click(); assert.equal(await reading(page), 300);
    await page.click('#wsTabs [data-ws-tab=chat]');
  } else await page.click('#closeFile');
  await settled(page);
  assert.equal(await page.evaluate(() => document.getElementById('chat').scrollTop), was, 'the chat did not move'); assert.equal(await page.inputValue('#input'), 'half a thought');
  if (W > 600) { // Following the latest message, it comes back at the latest message, also with one that came meanwhile.
    await page.evaluate(() => { setFollow(true); toBottom(); }); await settled(page); await page.locator('#wsTabs .ws-tab').nth(1).click(); await settled(page);
    await page.evaluate(() => { const p = document.createElement('p'); p.style.height = '400px'; document.getElementById('messages').append(p); });
    await page.click('#wsTabs [data-ws-tab=chat]'); await settled(page);
    assert.ok(await page.evaluate(() => { const c = document.getElementById('chat'); return c.scrollHeight - c.clientHeight - c.scrollTop; }) < 3);
  }
  await page.context().close(); await chip;
});

test('unsaved text stays in its tab behind other tabs, comes back after a reload, and closing asks as the editor does', { timeout: 60000 }, async () => {
  const { page, f } = await start(1180), asked = []; let answer = false;
  page.on('dialog', d => { asked.push(d.message()); return answer ? d.accept() : d.dismiss(); });
  await page.evaluate(p => openFile(p), f('notes.md')); await page.locator('#editFile').click(); const ta = page.locator('#fileBody textarea'); await ta.waitFor();
  // The Mac changed it meanwhile: the save is refused, so the text stays unsaved.
  await writeFile(f('notes.md'), 'from the Mac\n'); await ta.fill('from the iPad'); await page.click('#wsTabs [data-ws-tab=chat]');
  await page.waitForFunction(() => [...fileDocs.values()][0].ed.ask); assert.deepEqual(asked, [], 'no question over the chat');
  await page.locator('#wsTabs .ws-tab').nth(1).click(); assert.equal(await ta.inputValue(), 'from the iPad');
  await page.waitForFunction(() => document.getElementById('saveState').textContent === 'Changed on Mac'); assert.match(asked[0], /changed on the Mac/, 'asked when its tab is back');
  await page.reload(); await page.waitForFunction(() => document.querySelector('#fileBody textarea')?.value === 'from the iPad', null, { timeout: 20000 });
  assert.equal(await readFile(f('notes.md'), 'utf8'), 'from the Mac\n', 'the Mac text is not overwritten without a yes');
  await page.waitForFunction(() => document.getElementById('saveState').textContent === 'Changed on Mac'); asked.length = 0;
  await page.locator('#wsTabs .ws-x').click(); assert.deepEqual(asked, ['Discard unsaved changes?']); assert.equal(await ta.inputValue(), 'from the iPad', 'No keeps the tab and the text');
  answer = true; await page.locator('#wsTabs .ws-x').click(); assert.deepEqual(await pane(page), { file: false, chat: true });
  await page.evaluate(p => openFile(p), f('notes.md')); await page.locator('#fileBody .doc', { hasText: 'from the Mac' }).waitFor();
  await page.context().close();
});

for (const W of [1180, 1920]) test(`${W}px: with a file in front the Chat tab says that Pi asks something, or is done`, { timeout: 60000 }, async () => {
  const { page, f, state } = await start(W), chat = page.locator('#wsTabs [data-ws-tab=chat]'), says = text => page.waitForFunction(t => (document.querySelector('.ws-news')?.textContent || '') === t, text);
  await page.evaluate(p => openFile(p), f('notes.md')); assert.equal((await chat.innerText()).trim(), 'fixtures');
  await R.put('fx', { ...state, busy: true }); await page.waitForFunction(() => current.busy); await says('');
  await R.put('fx', { ...state, busy: true, question: { id: 'q1', question: 'Which one?', options: ['A', 'B'] } }); await says('Pi asks');
  await R.put('fx', { ...state, busy: true, question: null }); await says('');
  await R.put('fx', { ...state, busy: false }); await says('Pi is done');
  await later(page); await chat.click(); await says(''); await page.context().close();
});

for (const W of [402, 1180, 1920]) test(`${W}px: a PDF: its shape at once, page 1 alone and first, the page number, pinch`, { timeout: 60000 }, async () => {
  const { page, f } = await start(W); R.log.length = 0;
  const first = await page.evaluate(p => { void openFile(p); const h = document.querySelector('#fileBody .page-hold')?.getBoundingClientRect(); return { title: document.getElementById('fileTitle').textContent, ratio: h && h.width / h.height }; }, f('doc6.pdf'));
  assert.equal(first.title, 'doc6.pdf'); assert.ok(first.ratio > .7 && first.ratio < .85, `a page's shape before any answer (${first.ratio})`);
  await page.waitForFunction(() => document.querySelectorAll('#fileBody .document-page img').length === 6, null, { timeout: 30000 });
  const asked = R.log.filter(l => l.path?.endsWith('doc6.pdf') && l.what !== 'info');
  assert.deepEqual(asked.map(l => [l.what, l.page]), [1, 2, 3, 4, 5, 6].map(n => ['full', n]), 'one question per page, no other');
  await page.waitForFunction(() => [...document.querySelectorAll('#fileBody .document-page img')].every(i => i.naturalWidth));
  assert.equal(await page.innerText('#filePage'), '1 / 6');
  const cols = await page.evaluate(() => new Set([...document.querySelectorAll('.document-page')].map(f => Math.round(f.getBoundingClientRect().left))).size); assert.equal(cols, 1, 'one column');
  await page.evaluate(() => { document.querySelectorAll('.document-page')[3].scrollIntoView(); }); await page.waitForFunction(() => document.getElementById('filePage').textContent === '4 / 6');
  // Two fingers apart: the page grows, and the point between them stays under them.
  const z = await page.evaluate(() => {
    const s = document.getElementById('fileScroll'), r = s.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, img = document.elementFromPoint(x, y).closest('.document-page'), at = () => { const b = img.getBoundingClientRect(); return { w: b.width, x: (x - b.left) / b.width, y: (y - b.top) / b.height }; };
    const fire = (type, gap) => { const T = i => new Touch({ identifier: i, target: s, clientX: x + (i ? gap : -gap), clientY: y }), e = new TouchEvent(type, { bubbles: true, cancelable: true, touches: gap ? [T(0), T(1)] : [] }); s.dispatchEvent(e); return e.defaultPrevented; };
    const before = at(); fire('touchstart', 40); const mine = fire('touchmove', 80); fire('touchend', 0); return { before, after: at(), mine };
  });
  assert.ok(z.mine, 'the browser does not zoom the whole page'); assert.ok(Math.abs(z.after.w / z.before.w - 2) < .05, JSON.stringify(z)); assert.ok(Math.abs(z.after.x - z.before.x) < .02 && Math.abs(z.after.y - z.before.y) < .03, JSON.stringify(z));
  assert.ok(await page.evaluate(() => { const s = document.getElementById('fileScroll'); return s.scrollWidth > s.clientWidth * 1.5; }), 'the wide page scrolls sideways');
  await page.context().close();
});

for (const W of [402, 1180, 1920]) test(`${W}px: code has line numbers; path:line goes to the line, in Markdown to its words`, { timeout: 60000 }, async () => {
  const { page, chip, f } = await start(W);
  const seen = sel => page.waitForFunction(sel => { const h = document.querySelector('.file-hit'), s = document.getElementById('fileScroll').getBoundingClientRect(), r = h?.getBoundingClientRect(); return r && r.top >= s.top && r.bottom <= s.bottom && h.textContent.includes(sel); }, sel);
  assert.match(await chip(0).innerText(), /code\.ts:120/);
  await chip(0).click(); await seen('line120 =');
  assert.equal(await page.locator('.cl').count(), 300, 'one number per line, none for the end of the file');
  assert.match(await page.evaluate(() => getComputedStyle(document.querySelector('.cl'), '::before').content), /counter/);
  assert.equal(await page.evaluate(() => { const l = document.querySelectorAll('.cl'), g = getSelection(); g.setBaseAndExtent(l[0].firstChild, 0, l[1].firstChild, 5); return String(g); }), 'const line1 = 1;\nconst', 'a copy has no numbers and no extra lines');
  await page.evaluate(p => openFile(p), f('code.ts') + ':250'); await seen('line250 =');
  await page.evaluate(p => openFile(p), f('notes.md') + ':163'); await seen('Paragraph 81');
  await page.context().close();
});

for (const W of [402, 1180]) test(`${W}px: a file changed on the Mac refreshes in place at the same scroll; a missing or private one says so in its tab`, { timeout: 90000 }, async () => {
  const { page, f } = await start(W);
  await page.evaluate(p => openFile(p), f('notes.md')); await page.locator('#fileBody h1', { hasText: 'one' }).waitFor(); await scroll(page, 900);
  await page.evaluate(() => { window.blank = 0; new MutationObserver(() => { if (!document.querySelector('#fileBody h1')) window.blank++; }).observe(document.getElementById('fileBody'), { childList: true, subtree: true }); });
  await writeFile(f('notes.md'), prose(130, 'two')); await page.locator('#fileBody h1', { hasText: 'two' }).waitFor({ timeout: 15000 });
  assert.equal(await reading(page), 900); assert.equal(await page.evaluate(() => window.blank), 0, 'never empty between');
  // An HTML page too: only the page knows its scroll place, and it keeps it.
  const site = n => writeFile(f('tall.html'), `<!doctype html><title>t</title><h1>${n}</h1><div style="height:5000px"></div>`), frame = page.frameLocator('#fileBody iframe.web-page:visible');
  await site('first'); await page.evaluate(p => openFile(p), f('tall.html')); await frame.locator('h1', { hasText: 'first' }).waitFor({ timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#fileBody iframe').getBoundingClientRect().height > 300); await frame.locator('body').evaluate(() => scrollTo(0, 1200)); await page.waitForFunction(() => fileFront.frameY === 1200);
  await site('second'); await frame.locator('h1', { hasText: 'second' }).waitFor({ timeout: 20000, state: 'attached' }); await page.waitForFunction(() => document.querySelectorAll('#fileBody iframe').length === 1);
  await frame.locator('body').evaluate(() => new Promise(r => { const look = () => scrollY === 1200 ? r() : setTimeout(look, 20); look(); }));
  await page.evaluate(p => openFile(p), f('notes.md')); await page.locator('#fileBody h1', { hasText: 'two' }).waitFor();
  // An open editor without unsaved text takes the new text.
  await page.click('#editFile'); await page.locator('#fileBody textarea').waitFor(); await writeFile(f('notes.md'), prose(3, 'three'));
  await page.waitForFunction(() => /three/.test(document.querySelector('#fileBody textarea').value), null, { timeout: 15000 }); await page.click('#editFile'); await page.locator('#fileBody h1', { hasText: 'three' }).waitFor();
  // Gone, and back.
  await rename(f('notes.md'), f('away.md')); await page.locator('#fileBody .pv-note', { hasText: 'No file to show at' }).waitFor({ timeout: 20000 });
  await rename(f('away.md'), f('notes.md')); await page.locator('#fileBody h1', { hasText: 'three' }).waitFor({ timeout: 15000 });
  // The Mac's file rules decide; the page only says that there is nothing to show.
  for (const p of [f('nowhere.md'), f('nowhere.pdf'), f('.env'), '/etc/hosts']) { await page.evaluate(p => openFile(p), p); await page.locator('#fileBody .file-doc:not([hidden]) .pv-note', { hasText: 'No file to show at' }).waitFor(); assert.equal(await page.isVisible('#shareFile'), false); }
  assert.doesNotMatch(await page.innerText('#fileBody'), /SECRET/); await rm(f('notes.md')); await page.context().close();
});

for (const W of [402, 1180, 1920]) test(`${W}px: tabs belong to their session and come back after a reload`, { timeout: 60000 }, async () => {
  const { page, f } = await start(W); await R.put('other', { name: 'other', pid: undefined, messages: [{ id: 'o', role: 'assistant', text: 'other ready', timestamp: 1 }] });
  await page.evaluate(p => openFile(p), f('code.ts')); await page.locator('#fileBody .cl').first().waitFor();
  await page.waitForFunction(() => sessions.some(s => s.id === 'other')); await page.evaluate(() => open('other')); await page.locator('#messages', { hasText: 'other ready' }).waitFor();
  assert.deepEqual(await pane(page), { file: false, chat: true }, 'the other session has its own tabs');
  await page.evaluate(() => open('fx')); await page.locator('#fileBody .cl').first().waitFor(); assert.equal((await pane(page)).file, true);
  // Asked while Pi was away for a moment, the file comes by itself when Pi is back.
  await page.evaluate(() => { const api = relayApi; let down = 2; relayApi = (...a) => /\/preview/.test(a[0]) && down-- > 0 ? Promise.reject(Object.assign(Error('session is no longer connected'), { status: 404 })) : api(...a); });
  await page.evaluate(p => openFile(p), f('sample.js')); await page.locator('#fileBody .file-doc:not([hidden]) .cl', { hasText: 'answer' }).waitFor({ timeout: 15000 });
  await page.evaluate(p => openFile(p), f('code.ts')); await page.locator('#fileBody .cl').nth(200).waitFor();
  await page.reload(); await page.locator('#fileBody .cl').first().waitFor({ timeout: 20000 }); assert.deepEqual(await tabs(page), W > 600 ? ['Chat', 'code.ts'] : await tabs(page)); assert.equal(await page.innerText('#fileTitle'), 'code.ts');
  await page.context().close();
});

for (const W of [1180, 1920]) test(`${W}px: split: each pane its own tabs; the file stays on its side with its scroll and text when the focus moves; one file is open in one pane only`, { timeout: 60000 }, async () => {
  const { page, f } = await start(W), errors = errorsOf(page);
  await page.evaluate(p => openFile(p), f('code.ts')); await page.locator('#fileBody .cl').first().waitFor(); await scroll(page, 600);
  await page.evaluate(() => { wsSplit(); }); await settled(page);
  const side = () => page.evaluate(() => { const v = document.querySelector('[data-ws-other-file]'); return { on: !!v.offsetParent, lines: v.querySelectorAll('.cl').length, at: v.querySelector('section').scrollTop, left: v.getBoundingClientRect().left < document.querySelector('main.main').getBoundingClientRect().left, top: v.getBoundingClientRect().top }; });
  let s = await side(); assert.deepEqual([s.on, s.lines, s.at, s.left], [true, 300, 600, true], 'the file is in the left pane, the new chat has the focus');
  await page.evaluate(() => wsFocusPane('a')); await settled(page); assert.equal(await reading(page), 600); assert.equal((await side()).on, false);
  assert.ok(Math.abs(await page.evaluate(() => document.getElementById('fileView').getBoundingClientRect().top) - s.top) < 2, 'it does not move');
  await page.evaluate(() => wsFocusPane('b')); await settled(page);
  // Pi's link to the same file, tapped in the right pane: the left pane gets the focus.
  await page.evaluate(p => openFile(p), f('code.ts')); await settled(page);
  assert.equal(await page.evaluate(() => wsState.split.focus), 'a'); assert.equal(await page.evaluate(() => Object.values(wsState.tabs).flat().length), 1);
  // Text in the editor goes with it, and closing the split keeps the tabs.
  await page.click('#editFile'); await page.locator('#fileBody textarea').fill('typed'); await page.evaluate(() => wsFocusPane('b')); await settled(page);
  assert.equal(await page.evaluate(() => document.querySelector('[data-ws-other-file] textarea').value), 'typed');
  await page.evaluate(p => openFile(p), f('notes.md')); await page.locator('#fileBody h1').waitFor();
  await page.setViewportSize({ width: 820, height: 1180 }); await page.waitForFunction(() => !wsState.split); await settled(page);
  assert.deepEqual((await tabs(page)).sort(), ['Chat', 'code.ts', 'notes.md'], 'below 900 px the panes are one again');
  assert.deepEqual(errors, []); await page.context().close();
});
