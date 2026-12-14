// @area relay/pins @speed pr
// brook 2026-11-23: HTML previews must work over the relay, "one code path that works on any network": the Mac bundles the
// page into ONE self-contained HTML file and sends it over the file channel in chunks; a Mac-rendered screenshot is the
// instant fallback. Bundles over 30 MB are refused (the screenshot stays). The frame shell has no network and no same-origin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundleWebPage, webBundleLimit } from '../../../../plugins/remote/preview/kinds/web.ts';
import { servePreview } from '../../../../plugins/remote/preview/core.ts';
import { setShooter } from '../../../../plugins/remote/preview/shared.ts';
const ask = async (path, roots, what, extra = {}) => { const r = await servePreview(new URLSearchParams({ path, what, ...extra }), { roots, width: 1180 }); return { status: r.status, ...r.body }; };
import { webFrameCsp } from '../../../../plugins/remote/web/web-frame.ts';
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

test('pieces: the bundle comes back in 1 MB range pieces (as=page) that reassemble; above 30 MB full() says so', async t => {
  const h = await home(t), roots = { home: h }, page = join(h, 'site/page.html');
  await writeFile(join(h, 'site/figs/big.bin'), Buffer.alloc(1_500_000, 7));
  await writeFile(page, (await (await import('node:fs/promises')).readFile(page, 'utf8')).replace('</body>', '<img src="./figs/big.bin"></body>'));
  const parts = []; let off = 0, r;
  do { r = await ask(page, roots, 'bytes', { as: 'page', start: String(off) }); assert.equal(r.status, 200); const buf = Buffer.from(r.data, 'base64'); assert.ok(buf.length <= 1024 * 1024); parts.push(buf); off += buf.length; } while (off < r.total);
  assert.ok(parts.length >= 2); assert.equal(Buffer.concat(parts).toString(), bundleWebPage(page, roots).html);
  await writeFile(join(h, 'site/figs/huge.bin'), Buffer.alloc(webBundleLimit, 1));
  await writeFile(page, '<img src="./figs/huge.bin">');
  assert.equal((await ask(page, roots, 'full')).view, 'error');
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
});
