// @area relay/pins @speed pr
// brook 2026-12-30: "fix this quickly, add this into v0.0.1's release": a big HTML page (100 MB, its pictures are data: strings
// in a script) said "too large to run on the phone" on the iPad. And the page itself needs two more things in the sandboxed
// frame: localStorage (reading it threw, the page stayed blank) and <a download> after prompt().
// Rules, through the local relay (real page, Mac agent, hub):
// - above 30 MB: the page opens, only pictures near the view are fetched, one set later by the page's script appears, the page
//   reads back the src it set, and a place has its picture's shape before the picture is there;
// - localStorage: kept per file over close and open and a rebuilt file; another file sees nothing of it, nor of phi's own; over
//   256 KB setItem throws QuotaExceededError in the page; any text is safe in it;
// - <a download> with a blob: or data: URL, also a.click() on a link not in the page, shows one Save bar; the tap there saves
//   exactly those bytes, and nothing is saved without it. A frame where prompt() is blocked (Safari) asks in the page.
// Layouts: iPhone 402, iPad 1180, monitor 1920. flow-big-page-webkit.test.mjs runs this file in WebKit, the iPad's engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { rig, show, close } from './rig.mjs';
import { png, dataUrl } from './big-page-fixture.mjs';

const N = 24, W = 300, H = 400;
const color = i => [10 * i, 255 - 10 * i, 40];
const bigPage = () => `<!doctype html><html lang="en"><title>big</title><style>img{display:block;width:100%;margin:0 0 10px}</style>
<button id="next">next</button><main id="m"></main><script>
const P = ${JSON.stringify(Array.from({ length: N }, (_, i) => dataUrl(png(W, H, color(i), 1_000_000))))};
const S = JSON.parse(localStorage.getItem("s") || '{"n":0}'); let failed = 0;
const draw = (a, b) => document.getElementById("m").replaceChildren(...P.slice(a, b).map(s => Object.assign(document.createElement("img"), { src: s, onerror: () => failed++ })));
document.getElementById("next").onclick = () => { S.n++; localStorage.setItem("s", JSON.stringify(S)); draw(12, 14); };
draw(0, 12);
</script></html>`;
const smallPage = `<!doctype html><title>small</title><body><p id="out"></p><script>
document.getElementById("out").textContent = document.compatMode + "|" + (localStorage.getItem("v") ?? "nothing") + "|" + Object.keys(localStorage).join();
</script></body>`;

let R; const ends = [];
test.before(async () => {
  R = await rig({ after: f => ends.push(f) }, { engine: process.env.PHI_BIG_PAGE_ENGINE, prepare: async d => { await writeFile(join(d, 'big.html'), bigPage()); for (const n of ['one', 'two']) await writeFile(join(d, n + '.html'), smallPage); } });
});
test.after(async () => { for (const f of ends) await f(); });
const inFrame = page => page.frameLocator('#fileBody .file-doc:not([hidden]) iframe.web-page');
const frameOf = async page => (await (await page.waitForSelector('#fileBody .file-doc:not([hidden]) iframe.web-page')).contentFrame());
const pics = log => log.filter(l => l.as === 'pic');
/** The colour in the middle of picture i, drawn from what is on screen. */
const shown = (frame, i) => frame.waitForFunction(i => { const im = document.images[i]; return im?.currentSrc.startsWith('blob:') && im.complete && im.naturalWidth > 0; }, i, { timeout: 15000 })
  .then(() => frame.evaluate(i => { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(document.images[i], 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); }, i));

for (const width of [402, 1180, 1920]) test(`${width}px: a page above 30 MB opens, fetches the pictures near the view, and one its script sets later`, { timeout: 60000 }, async () => {
  const page = await R.open(width); R.log.length = 0;
  await show(page, join(R.dir, 'big.html'), 'web');
  const frame = await frameOf(page);
  assert.deepEqual(await shown(frame, 0), color(0));
  const at = await frame.evaluate(() => ({ shape: [...document.images].map(i => +(i.clientHeight / i.clientWidth).toFixed(2)), src: document.images[0].src === P[0] && document.images[0].getAttribute('src') === P[0], failed }));
  assert.deepEqual(at.shape, Array(12).fill(+(H / W).toFixed(2)), 'every place has its shape, also before its picture');
  assert.equal(at.src, true, 'the page reads the src it set'); assert.equal(at.failed, 0, 'no error events');
  assert.ok(pics(R.log).length < 12, `only pictures near the view were fetched (${pics(R.log).length})`);
  // Scrolled to the end: the last one comes, the first gives its memory back, nothing moves.
  const tall = await frame.evaluate(() => { const h = document.documentElement.scrollHeight; scrollTo(0, h); return h; });
  assert.deepEqual(await shown(frame, 11), color(11));
  await frame.waitForFunction(() => !document.images[0].currentSrc.startsWith('blob:'));
  assert.equal(await frame.evaluate(() => document.documentElement.scrollHeight), tall);
  // The script draws other pictures.
  await inFrame(page).locator('#next').click();
  assert.deepEqual(await shown(frame, 0), color(12)); await frame.evaluate(() => document.images[1].scrollIntoView()); assert.deepEqual(await shown(frame, 1), color(13));
  await page.context().close();
});

test('localStorage: per file, over a close and a rebuilt file; never another file\'s or phi\'s own; limited; any text', { timeout: 60000 }, async () => {
  const page = await R.open(1180), one = join(R.dir, 'one.html'), nasty = '</script><script>document.title="broken"</script><!--\u2028';
  const text = async path => { await show(page, path, 'web'); const out = inFrame(page).locator('#out'); await out.waitFor(); return out.textContent(); };
  assert.equal(await text(one), 'CSS1Compat|nothing|', 'an empty store, and the page keeps its doctype');
  await (await frameOf(page)).evaluate(v => { localStorage.setItem('v', v); localStorage.b = 2; localStorage.c = 3; delete localStorage.c; sessionStorage.setItem('t', '1'); }, nasty);
  await page.waitForFunction(() => pvStore(fileFront.info.path).length === 2);
  await close(page);
  assert.equal(await text(one), `CSS1Compat|${nasty}|v,b`);
  const frame = await frameOf(page);
  assert.deepEqual(await frame.evaluate(() => [localStorage.length, localStorage.key(0), 'b' in localStorage, localStorage.getItem('none'), localStorage.none === undefined, sessionStorage.length]), [2, 'v', true, null, true, 0]);
  assert.equal(await frame.evaluate(() => { try { localStorage.setItem('big', 'x'.repeat(200_000)); return 'kept'; } catch (e) { return e.name; } }), 'QuotaExceededError');
  await assert.rejects(frame.evaluate(() => parent.localStorage.length), /cross-origin|Blocked/i, 'phi\'s own storage stays out of reach');
  // A message that goes around the stand-in is held to the same limit.
  await frame.evaluate(() => parent.postMessage({ phiStore: [['big', 'x'.repeat(200_000)], [5, 'n']] }, '*'));
  await close(page);
  assert.equal(await text(join(R.dir, 'two.html')), 'CSS1Compat|nothing|', 'another file starts empty');
  await close(page);
  await writeFile(one, smallPage.replace('small', 'rebuilt'));
  assert.equal(await text(one), `CSS1Compat|${nasty}|v,b`, 'the rebuilt file has its values');
  // All files together have a limit: the oldest goes, phi's own keys do not.
  const left = await page.evaluate(() => { for (let i = 0; i < 12; i++) pvStore('/f' + i, [['k', 'x'.repeat(120_000)]]); const all = Object.keys(localStorage).filter(k => k.startsWith('phiPageStore:')); return { bytes: all.reduce((n, k) => n + 2 * (k.length + localStorage[k].length), 0), first: pvStore('/f0').length, last: pvStore('/f11').length, own: localStorage.phiRemoteSession }; });
  assert.ok(left.bytes <= 2 * 1048576, String(left.bytes)); assert.deepEqual([left.first, left.last, left.own], [0, 1, 'fx']);
  await page.context().close();
});

for (const width of [402, 1180, 1920]) test(`${width}px: <a download> in the page offers one Save bar; its tap saves the bytes`, { timeout: 60000 }, async () => {
  const page = await R.open(width), saved = [];
  page.on('download', d => saved.push(d));
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }); });
  await show(page, join(R.dir, 'one.html'), 'web'); await inFrame(page).locator('#out').waitFor();
  const frame = await frameOf(page), bar = page.locator('.pv-save');
  const save = async () => { const [d] = await Promise.all([page.waitForEvent('download'), bar.locator('button').first().click()]); return { name: d.suggestedFilename().normalize('NFC'), text: await readFile(await d.path(), 'utf8') }; };
  // Not in the page, and the URL is let go right after the click, as many pages do.
  await frame.evaluate(() => { const a = document.createElement('a'); a.download = '../../x/answers_é.json'; a.href = URL.createObjectURL(new Blob(['{"a":"é"}'], { type: 'application/json' })); a.click(); URL.revokeObjectURL(a.href); });
  await bar.getByText('Save answers_é.json', { exact: true }).waitFor();
  const box = await page.evaluate(() => { const r = e => e.getBoundingClientRect(), b = r(document.querySelector('.pv-save')), f = r(document.querySelector('iframe.web-page')), s = document.getElementById('fileScroll'); return { over: b.bottom - f.top, wide: b.right - innerWidth, tap: r(document.querySelector('.pv-save button')).height, scroll: s.scrollHeight - s.clientHeight }; });
  assert.ok(box.over <= 0 && box.wide <= 0 && box.tap >= 44, JSON.stringify(box));
  assert.equal(saved.length, 0, 'nothing is saved without the tap');
  assert.deepEqual(await save(), { name: 'answers_é.json', text: '{"a":"é"}' });
  await bar.waitFor({ state: 'detached' });
  if (width === 1180) {
    // A tapped link in the page; the second offer takes the first one's place; a page's own preventDefault holds.
    await frame.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<a id="d" download="d.txt" href="data:text/plain,hello"><b>data</b></a> <a id="n" download="n.txt" href="data:text/plain,no">no</a>'); document.getElementById('n').onclick = e => e.preventDefault();
      const a = Object.assign(document.createElement('a'), { download: 'first.txt', href: URL.createObjectURL(new Blob(['first'])) }); a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
    await bar.getByText('Save first.txt').waitFor();
    await inFrame(page).locator('#n').click(); await inFrame(page).locator('#d b').click();
    await bar.getByText('Save d.txt').waitFor(); assert.equal(await bar.count(), 1);
    assert.deepEqual(await save(), { name: 'd.txt', text: 'hello' });
    // prompt() blocked in the frame (Safari, a frame of another origin): the page's question is asked in the page, then its click goes on.
    await frame.evaluate(() => { window.got = []; const b = document.body.appendChild(document.createElement('button')); b.id = 'ask'; b.textContent = 'ask'; b.onclick = () => { got.push(prompt('Your name', 'x')); }; });
    page.on('dialog', d => void d.dismiss());
    await inFrame(page).locator('#ask').click();
    await inFrame(page).getByLabel('Your name').fill('test'); await inFrame(page).getByRole('button', { name: 'OK' }).click();
    assert.deepEqual(await frame.evaluate(() => got), ['test']);
  }
  await page.context().close();
});
