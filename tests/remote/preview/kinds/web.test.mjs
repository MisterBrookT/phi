// @area relay/pins @speed pr
// brook 2026-11-23: HTML previews must work over the relay, "one code path that works on any network": the Mac bundles the
// page into ONE self-contained HTML file and sends it over the file channel in chunks; a Mac-rendered screenshot is the
// instant fallback. Bundles over 30 MB are refused (the screenshot stays). The frame shell has no network and no same-origin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dataUrl, png } from '../big-page-fixture.mjs';
import { bundleWebPage, webBundleLimit } from '../../../../plugins/remote/preview/kinds/web.ts';
import { servePreview } from '../../../../plugins/remote/preview/core.ts';
import { setShooter } from '../../../../plugins/remote/preview/shared.ts';
const ask = async (path, roots, what, extra = {}) => { const r = await servePreview(new URLSearchParams({ path, what, ...extra }), { roots, width: 1180 }); return { status: r.status, ...r.body }; };
import { webFrameCsp } from '../../../../plugins/remote/web/web-frame.ts';
import filesJs from '../../../../plugins/remote/web/features/files/js/33-files.ts';
import worker from '../../../../plugins/remote/transports/cloudflare/worker/src/index.ts';

const site = new URL('../../files/fixtures/site/', import.meta.url).pathname;
async function home(t) { const h = await realpath(await mkdtemp(join(tmpdir(), 'phi-bundle-'))); await cp(site, join(h, 'site'), { recursive: true }); t.after(() => rm(h, { recursive: true, force: true })); return h; }

test('bundle: importmap targets, relative imports, CSS url() and images are inlined; nothing outside the folder', async t => {
  const h = await home(t), roots = { home: h };
  await writeFile(join(h, 'secret.txt'), 'nope');
  await writeFile(join(h, 'site', 'leak.html'), '<img src="../secret.txt"><script type="module" src="./lib/x.module.js"></script>');
  const b = bundleWebPage(join(h, 'site/page.html'), roots);
  assert.doesNotMatch(b.html, /\.\/lib\/|\.\/figs\//, 'no relative reference left');
  assert.match(b.html, /<script type="importmap">\{"imports":\{"phi:\/lib\/x.module.js":"data:text\/javascript;base64,/);
  assert.match(b.html, /url\(data:image\/png;base64,/); assert.match(b.html, /src="data:image\/png;base64,/);
  assert.equal(b.modules, 2); assert.deepEqual(b.missing, []);
  const leak = bundleWebPage(join(h, 'site/leak.html'), roots);
  assert.match(leak.html, /\.\.\/secret\.txt/); assert.deepEqual(leak.missing, ['../secret.txt']);
});

test('pieces: the bundle comes back in 1 MB range pieces (as=page) that reassemble; above 30 MB without pictures to leave out full() says so', async t => {
  const h = await home(t), roots = { home: h }, page = join(h, 'site/page.html');
  await writeFile(join(h, 'site/figs/big.bin'), Buffer.alloc(1_500_000, 7));
  await writeFile(page, (await (await import('node:fs/promises')).readFile(page, 'utf8')).replace('</body>', '<img src="./figs/big.bin"></body>'));
  const parts = []; let off = 0, r;
  do { r = await ask(page, roots, 'bytes', { as: 'page', start: String(off) }); assert.equal(r.status, 200); const buf = Buffer.from(r.data, 'base64'); assert.ok(buf.length <= 1024 * 1024); parts.push(buf); off += buf.length; } while (off < r.total);
  assert.ok(parts.length >= 2); assert.equal(Buffer.concat(parts).toString(), bundleWebPage(page, roots).html);
  await writeFile(join(h, 'site/figs/huge.bin'), Buffer.alloc(webBundleLimit, 1));
  await writeFile(page, '<img src="./figs/huge.bin">');
  const no = await ask(page, roots, 'full');
  assert.equal(no.view, 'error'); assert.equal(no.error, 'This page is too large to show here. Use Download original.');
  assert.equal((await ask(page, roots, 'bytes', { as: 'page', start: '0' })).status, 413);
});

// brook 2026-12-30: big HTML pages open; their large pictures stay on the Mac and are asked for one by one. Only above the limit.
test('big page: above the limit its large pictures become numbers; each has its bytes for this version only', async t => {
  const h = await home(t), roots = { home: h }, page = join(h, 'site/page.html');
  const pic = i => png(40, 30 + i, [i, 0, 0], 3_000_000), all = Array.from({ length: 9 }, (_, i) => pic(i)), icon = dataUrl(png(8, 8, [1, 2, 3]));
  const inJson = dataUrl(all[1]).replaceAll('/', '\\/'); // as PHP's json_encode writes it
  await writeFile(join(h, 'site/figs/file.png'), all[2]); await writeFile(join(h, 'site/data.js'), `const J = "${dataUrl(all[3])}";`);
  await writeFile(page, `<title>é 页</title><style>b{background:url(${icon})}</style><img alt="a" src="${dataUrl(all[0])}"><img src="${icon}"><img src="figs/file.png"><script src="data.js"></script><script>const A = ["${inJson}", "${dataUrl(all[0])}", ${all.slice(4).map(x => `"${dataUrl(x)}"`).join()}], B = "url(${dataUrl(all[0])})";</script>`);
  const full = await ask(page, roots, 'full');
  assert.equal(full.view, 'page'); assert.equal(full.pics, 9, 'equal pictures share a number');
  const got = await ask(page, roots, 'bytes', { as: 'page', start: '0', v: full.page });
  assert.equal(got.v, full.page);
  const whole = []; for (let at = 0; at < got.total;) { const p = await ask(page, roots, 'bytes', { as: 'page', start: String(at) }); whole.push(Buffer.from(p.data, 'base64')); at = p.end; }
  const html = Buffer.concat(whole).toString();
  assert.match(html, /é 页/); assert.ok(html.includes(`<img src="${icon}">`) && html.includes(`B = "url(${dataUrl(all[0])})"`), 'small pictures and CSS stay');
  const nums = [...html.matchAll(/data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)#phi=(\d+)/g)].map(m => ({ n: +m[2], svg: Buffer.from(m[1], 'base64').toString() }));
  assert.equal(nums.length, 10);
  for (const { n, svg } of nums) {
    const parts = []; let r, at = 0; do { r = await ask(page, roots, 'bytes', { as: 'pic', n: String(n), v: full.page, start: String(at) }); assert.equal(r.status, 200); assert.equal(r.mime, 'image/png'); parts.push(Buffer.from(r.data, 'base64')); at = r.end; } while (at < r.total);
    const i = all.findIndex(x => x.equals(Buffer.concat(parts))); assert.ok(i >= 0, `picture ${n} has the bytes it had in the page`);
    assert.match(svg, new RegExp(`width="40" height="${30 + i}"`));
  }
  // Nothing for another number or version, nor for a path in the number's place.
  for (const [n, v] of [['9', full.page], ['-1', full.page], ['', full.page], ['1.5', full.page], ['../secret.txt', full.page], ['0', 'other'], ['0', '']]) { const r = await ask(page, roots, 'bytes', { as: 'pic', n, v, start: '0' }); assert.equal(r.status, 404, `${n} ${v}`); assert.equal(r.data, undefined); }
  assert.equal((await ask(page, roots, 'bytes', { as: 'page', v: 'other', start: '0' })).status, 409);
  // A picture file that changed is not this version's picture any more.
  const file = nums.find(x => x.svg.includes('height="32"')).n;
  await writeFile(join(h, 'site/figs/file.png'), pic(20));
  assert.equal((await ask(page, roots, 'bytes', { as: 'pic', n: String(file), v: full.page, start: '0' })).status, 404);
  assert.notEqual((await ask(page, roots, 'full')).page, full.page);
});

test('a page at or below the limit is sent as it was, its pictures in it', async t => {
  const h = await home(t), roots = { home: h }, page = join(h, 'site/page.html'), url = dataUrl(png(20, 20, [9, 9, 9], 100_000));
  const start = `<img src="${url}"><script>const A="${url}";</script><!--`, text = start + 'x'.repeat(webBundleLimit - start.length - 3) + '-->';
  await writeFile(page, text);
  const full = await ask(page, roots, 'full');
  assert.equal(full.pics, undefined); assert.equal(full.page.split('-')[1], String(webBundleLimit));
  assert.equal(Buffer.from((await ask(page, roots, 'bytes', { as: 'page', start: '0' })).data, 'base64').toString(), text.slice(0, 1048576));
  assert.equal((await ask(page, roots, 'bytes', { as: 'pic', n: '0', v: full.page, start: '0' })).status, 404);
  // One byte more: the pictures are left out.
  await writeFile(page, text + '\n'); assert.equal((await ask(page, roots, 'full')).pics, 1);
});

test('screenshot: quick() renders the bundle once per version and width; an error when Chromium fails', async t => {
  const h = await home(t), roots = { home: h }, seen = [];
  setShooter(async (src, w) => { seen.push(w); assert.match(src.html, /data:text\/javascript/); return { jpg: Buffer.from('jpeg'), title: 't' }; });
  t.after(() => setShooter());
  const q = await ask(join(h, 'site/page.html'), roots, 'quick');
  assert.equal(q.image, Buffer.from('jpeg').toString('base64')); assert.equal(q.mime, 'image/jpeg');
  await ask(join(h, 'site/page.html'), roots, 'quick'); assert.deepEqual(seen, [1180]);
  setShooter(async () => { throw Error('no chromium'); });
  assert.equal((await servePreview(new URLSearchParams({ path: join(h, 'site/page.html'), what: 'quick' }), { roots, width: 800 })).status, 415);
});

test('frame shell: the relay serves /phi-frame with a sandbox CSP and no network', async () => {
  const r = await worker.fetch(new Request('https://rc.test/phi-frame'), {});
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-security-policy'), webFrameCsp);
  assert.match(webFrameCsp, /default-src 'none'/); assert.match(webFrameCsp, /sandbox allow-scripts/); assert.doesNotMatch(webFrameCsp, /allow-same-origin|https:|'self' /);
  assert.match(await r.text(), /phiPage/);
  // brook 2026-12-30: big pages, storage and saving came without loosening it: no downloads, forms or same-origin.
  assert.equal(webFrameCsp, "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'unsafe-inline' blob: data:; img-src blob: data:; font-src blob: data:; media-src blob: data:; connect-src blob: data:; worker-src blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts allow-modals allow-pointer-lock allow-popups");
  assert.match(filesJs, /setAttribute\('sandbox','allow-scripts allow-modals allow-pointer-lock allow-popups'\)/);
});
