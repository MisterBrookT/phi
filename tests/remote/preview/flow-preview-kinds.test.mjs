// @area relay/pins @speed nightly (12-02: needs real pi, keychain, ffmpeg or live runtime; fails without them on the DGX runner)
// brook 2026-11-23 (approved redesign of file preview, "no more patches on top"): every file used to download whole
// through the relay in 512 KB pieces before showing; video could not play until done, could not jump ahead, and over
// 50 MB was refused; nothing was cached. Now: "A tap shows a small Mac-made quick preview at once … Then the full content
// streams: video and audio play through Safari's native <video>/<audio> with real HTTP Range requests … (206 Partial
// Content, seeking works, no 50 MB cap) … The phone caches by path+mtime+size … a second open is instant. Download original
// is always one plain button." Plus (same day): "http(s) links are a preview kind too … the live page in an iframe when the
// site allows framing … Otherwise keep the screenshot and show one plain 'Open in Safari' word button."
// Rules, iPad 1180 through the local relay (real page, real Mac agent, real hub, service worker on), one test per kind:
// media: a generated ~6 MB mp4 shows its poster first, starts playing before every piece has crossed, seeking to the middle
//   sends a Range request answered 206 and fetches the middle piece (not the ones between), playback goes on from there,
//   and a second open fetches no bytes at all (cache). An image shows quick before full; HTML, documents and text show without waiting for the quick preview (12-27: it held a Markdown file back by a second over the relay).
// link: a frameable page runs live in the frame; a page that sends X-Frame-Options: DENY keeps the screenshot and one
// "Open in Safari" button. Every kind offers one plain Download original (Open in Safari for links), no icons.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { rig, show, close } from './rig.mjs';

const W = 1180;
const quickFirst = async page => assert.deepEqual(await page.evaluate(() => pvSeen.slice(0, 2)), ['quick', 'full'], 'the quick preview shows before the full view');
const plainButton = async (page, word) => { assert.equal((await page.locator('#shareFile').innerText()).trim(), word); assert.equal(await page.locator('#fileView header svg:visible').count(), 0); };

test(`iPad ${W}: video starts before the whole file crossed, seeks with Range, and opens from cache the second time`, { timeout: 240000 }, async t => {
  const { dir, open, log, proxy } = await rig(t, { prepare: d => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25', '-t', '20', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '2500k', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(d, 'clip.mp4')]) });
  const page = await open(W), clip = join(dir, 'clip.mp4');
  const ranges = [];
  page.context().on('request', r => { if (r.url().includes('/phi-media/')) ranges.push(r.headers().range ?? ''); });
  page.context().on('response', r => { if (r.url().includes('/phi-media/')) ranges.push('status ' + r.status()); });
  proxy.slow = 150; // a slow link: each 1 MB piece takes a moment
  await show(page, clip, 'video');
  const video = page.locator('#fileBody video.pv-media');
  await video.waitFor({ timeout: 30000 });
  await quickFirst(page);
  assert.match(await video.getAttribute('src'), /^\/phi-media\//, 'native <video src> through the service worker');
  await video.evaluate(v => { v.muted = true; return v.play(); });
  await page.waitForFunction(() => document.querySelector('#fileBody video').currentTime > 0.3, null, { timeout: 30000 });
  const total = (await page.evaluate(() => fileFront.info.size)), pieces = Math.ceil(total / 1048576);
  const fetched = () => new Set(log.filter(l => l.what === 'bytes' && l.path === clip).map(l => l.start));
  assert.ok(total > 5_000_000, 'a few MB');
  assert.ok(fetched().size < pieces, `playing after ${fetched().size} of ${pieces} pieces`);
  // Seek to the middle: a Range request, a 206, the middle piece fetched directly, and playback continues there.
  const middle = await video.evaluate(v => { v.currentTime = v.duration / 2; return v.duration / 2; });
  await page.waitForFunction(m => { const v = document.querySelector('#fileBody video'); return !v.seeking && v.currentTime > m + 0.3; }, middle, { timeout: 30000 });
  assert.ok(ranges.some(r => /^bytes=\d+-/.test(r)), 'the video asked with Range');
  assert.ok(ranges.includes('status 206'), 'answered 206 Partial Content');
  const mid = Math.floor(total / 2 / 1048576) * 1048576;
  assert.ok([...fetched()].some(s => Math.abs(s - mid) <= 2 * 1048576), 'the middle piece was fetched');
  assert.ok(fetched().size < pieces, 'without fetching every piece before it');
  await plainButton(page, 'Download original');
  await page.screenshot({ path: join(dir, '..', 'video.png') }).catch(() => {});
  // Second open: the same pieces come from the phone cache; nothing crosses the relay.
  await close(page);
  const before = log.length, had = fetched();
  await show(page, clip, 'video');
  await page.locator('#fileBody video.pv-media').evaluate(v => { v.muted = true; return v.play(); });
  await page.waitForFunction(() => document.querySelector('#fileBody video').currentTime > 0.3, null, { timeout: 30000 });
  const again = log.slice(before);
  assert.deepEqual(again.filter(l => l.what === 'quick'), [], 'second open: the quick preview comes from the cache');
  assert.deepEqual(again.filter(l => l.what === 'bytes' && had.has(l.start)).map(l => l.start), [], 'second open: no piece crosses the relay twice');
});

test(`iPad ${W}: an image shows its quick preview first; doc and text do not wait for theirs; HTML runs in the frame`, { timeout: 240000 }, async t => {
  const { dir, open, log } = await rig(t);
  const page = await open(W), body = page.locator('#fileBody');

  await show(page, join(dir, 'sample.png'), 'image');
  await body.locator('img.pv-image').waitFor({ timeout: 30000 });
  assert.equal(await body.locator('img.pv-image').evaluate(i => i.complete && i.naturalWidth > 0), true);
  await quickFirst(page); await plainButton(page, 'Download original');
  await close(page);
  const n = log.filter(l => l.what === 'bytes').length;
  await show(page, join(dir, 'sample.png'), 'image');
  await body.locator('img.pv-image').waitFor();
  assert.equal(log.filter(l => l.what === 'bytes').length, n, 'second open of a picture: from cache');
  await close(page);

  // From here the quick preview never answers: content must show all the same.
  await page.evaluate(() => { pvQuick = () => new Promise(() => {}); });
  await show(page, join(dir, 'sample.docx'), 'word');
  await body.getByText('The trawler Blue Gull left port at dawn.').waitFor({ timeout: 30000 });
  await plainButton(page, 'Download original');
  await close(page);

  await show(page, join(dir, 'sample.md'), 'markdown');
  await body.locator('.pv-full strong', { hasText: 'markdown' }).waitFor();
  await close(page);

  await show(page, join(dir, 'site/page.html'), 'web');
  await body.locator('iframe.web-page:visible').waitFor({ timeout: 60000 });
  await page.frameLocator('#fileBody iframe.web-page').locator('body[data-marker="fixture-module-ok"]').waitFor({ timeout: 30000 });
  // HTML does not wait for a screenshot; flow-file-preview-formats checks this with a held reply.
  await plainButton(page, 'Download original');
  await close(page);
});

test(`iPad ${W}: a link opens live when the site allows framing, else the screenshot and one Open in Safari`, { timeout: 180000 }, async t => {
  process.env.PHI_FRAME_CHECK_PRIVATE = '1';
  t.after(() => { delete process.env.PHI_FRAME_CHECK_PRIVATE; });
  const site = createServer((req, res) => {
    const deny = req.url.startsWith('/deny');
    res.writeHead(200, { 'content-type': 'text/html', ...(deny ? { 'x-frame-options': 'DENY' } : {}) });
    res.end(`<title>${deny ? 'Closed page' : 'Open page'}</title><body style="background:#cde"><h1 id="h">${deny ? 'no frames' : 'framed fine'}</h1></body>`);
  });
  await new Promise(r => site.listen(0, '127.0.0.1', r)); t.after(() => site.close());
  const base = `http://site.localhost:${site.address().port}`;
  const { open } = await rig(t);
  const page = await open(W), body = page.locator('#fileBody');

  await page.evaluate(() => { pvSeen.length = 0; }); await page.evaluate(u => openLink(u + '/ok', 'ok link'), base);
  await page.frameLocator('#fileBody iframe.web-page').locator('#h', { hasText: 'framed fine' }).waitFor({ timeout: 30000 });
  await quickFirst(page);
  assert.equal((await page.locator('#fileTitle').innerText()).trim(), 'Open page', 'the title from the Mac screenshot');
  await plainButton(page, 'Open in Safari');
  await close(page);

  await page.evaluate(() => { pvSeen.length = 0; }); await page.evaluate(u => openLink(u + '/deny', 'deny link'), base);
  await body.locator('.pv-quick:not([hidden])').waitFor({ timeout: 60000 });
  await body.locator('button.pv-open', { hasText: 'Open in Safari' }).waitFor({ timeout: 30000 });
  assert.equal(await body.locator('iframe').count(), 0, 'no frame for a page that forbids it');
  assert.equal(await body.locator('.pv-quick').isVisible(), true, 'the screenshot stays');
  // brook 12-04: a framing-refusing page is read by the Mac; one with no article is the Safari fallback.
  assert.match(await body.locator('.pv-note').innerText(), /Opening in Safari: no readable article/);
});
