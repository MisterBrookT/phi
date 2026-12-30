// @area relay/pins @speed nightly
// brook 2026-11-23 (iPad, tapping a file path in phi opens the file preview): "HTML files don't render correctly … It must
// run as a real page". Then (2026-11-23, after the LAN-only /view/ route): "not acceptable", he is on the relay most of the
// time, and "as few assumptions as possible, one code path that works on any network (LAN, Tailscale or relay alike)":
// the Mac bundles the page into ONE self-contained HTML file (importmap targets, relative modules, CSS url()s, images
// inlined), sends it over the same file channel as the other previews, and the phone runs it in a sandboxed frame
// (allow-scripts, no allow-same-origin); a Mac-rendered screenshot shows at once and stays if the bundle fails.
// Also: ".docx, .md, .pdf, .png/.jpg, .pptx, .xlsx, .csv, .json, and code/text" must render well, and the preview header
// and file rows get "a quieter, minimal look: no decorative icons, plain text labels".
// Rules: through a local relay stand-in (real relay page + real Mac relay agent + real hub; iPad 1180 with touch) every
// format opens and shows its real content: the HTML fixture (brook's structure: importmap to ./lib/x.module.js, a module
// that sets a marker, a ./figs png) runs, its image decodes, the frame cannot read the app's localStorage; the docx shows
// its text; pdf and pptx a page; xlsx and csv a table; md, json, js their text; png/jpg decode. At iPhone 402, iPad 1180
// and monitor 1920 the preview header and file rows have no svg icons and say Close / Download original in words (brook 11-23 preview redesign: one plain Download original button).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, realpath, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import worker from '../../../plugins/remote/transports/cloudflare/worker/src/index.ts';
import { startRemoteRelayAgent } from '../../../plugins/remote/transports/cloudflare/relay-agent.ts';
import { startRemoteHub } from '../../../plugins/remote/hub/remote-hub.ts';

/** A local stand-in for the relay Worker: its real page and /phi-frame (with headers), and a socket room that passes frames. */
async function fakeRelay() {
  const wss = new WebSocketServer({ noServer: true }), room = { agent: new Set(), phone: new Set() };
  const srv = createServer(async (req, res) => {
    const r = await worker.fetch(new Request('https://rc.test' + req.url), { PHI_SLOT: '' });
    const headers = Object.fromEntries(r.headers); delete headers['content-security-policy-report-only'];
    let body = Buffer.from(await r.arrayBuffer());
    if (req.url === '/') { body = Buffer.from(body.toString().replace(/<script nonce="[^"]*"/g, '<script')); delete headers['content-security-policy']; }
    res.writeHead(r.status, headers); res.end(body);
  });
  srv.on('upgrade', (req, sock, head) => {
    const m = new URL(req.url, 'http://x').pathname.match(/^\/socket\/([a-f0-9]{64})\/(agent|phone)$/); if (!m) return sock.destroy();
    wss.handleUpgrade(req, sock, head, ws => {
      const role = m[2]; room[role].add(ws);
      if (role === 'agent') for (const p of room.phone) p.send(JSON.stringify({ signal: 'agent-online' }));
      else ws.send(JSON.stringify({ signal: room.agent.size ? 'agent-online' : 'agent-offline' }));
      ws.on('message', x => { const s = String(x); if (s === 'ping') return ws.send('pong'); for (const p of room[role === 'phone' ? 'agent' : 'phone']) p.send(s); });
      ws.on('close', () => room[role].delete(ws));
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { origin: `http://127.0.0.1:${srv.address().port}`, close: () => { wss.close(); srv.close(); } };
}

const fixtures = new URL('./fixtures/', import.meta.url).pathname;
const office = existsSync('/Applications/LibreOffice.app/Contents/MacOS/soffice');

async function rig(t) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'phi-preview-')));
  const dir = join(home, 'samples');
  await cp(fixtures, dir, { recursive: true });
  const token = randomBytes(24).toString('base64url');
  process.env.PHI_HOME = home;
  const hub = await startRemoteHub({ token, port: 0, home, sessionsDir: join(home, 'sessions'), launch: async () => {} });
  const base = `http://127.0.0.1:${hub.port}`;
  // This process is the fixture's agent. A PID-less registration expires mid-conversion.
  const r = await fetch(`${base}/agent/fx`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'fx', name: 'fixtures', cwd: dir, pid: process.pid, busy: false, messages: [{ id: 'a1', role: 'assistant', text: 'fixture ready', timestamp: Date.now() }] }) });
  assert.equal(r.status, 200);
  const relay = await fakeRelay(), secret = randomBytes(32).toString('base64url');
  const agent = startRemoteRelayAgent({ origin: relay.origin + '/', secret, localBase: base, localToken: token, router: { pick: () => 'proxy', ok() {}, fail() {} } });
  await agent.ready;
  const browser = await chromium.launch({ headless: true });
  t.after(async () => { await browser.close(); agent.stop(); relay.close(); await hub.close(); await rm(home, { recursive: true, force: true }); });
  // As brook uses it: the relay page (paired by key), touch, serviceWorkers blocked like the other relay tests.
  const open = async width => {
    const ctx = await browser.newContext({ viewport: { width, height: width > 1000 ? 900 : 860 }, hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.addInitScript(() => { localStorage.phiRemoteSession = 'fx'; localStorage.phiSecretProbe = 'app-only'; });
    await page.goto(`${relay.origin}/#key=${secret}`);
    await page.locator('#messages').getByText('fixture ready').waitFor({ timeout: 20000 });
    return page;
  };
  return { dir, base, open };
}
const show = (page, path, kind) => page.evaluate(([p, k]) => openFile(p, k), [path, kind]);
const close = page => page.evaluate(() => { closeFile(); $('imageViewer').hidden = true; });

test('iPad 1180: relay HTML preview loads its sandboxed iframe and assets', { timeout: 90000 }, async t => {
  const { dir, open } = await rig(t);
  const page = await open(1180);
  const body = page.locator('#fileBody');

  await page.evaluate(() => {
    const quick = pvQuick;
    pvQuick = async (...args) => { await new Promise(resolve => { window.releaseQuickPreview = resolve; }); return quick(...args); };
  });
  // A delayed screenshot must not block the authoritative HTML frame from mounting.
  await page.evaluate(path => { void openFile(path, 'web'); }, join(dir, 'site/page.html'));
  const iframe = body.locator('iframe.web-page');
  try { await iframe.waitFor({ state: 'visible', timeout: 30000 }); }
  catch (error) {
    const status = await body.evaluate(el => ({ note: el.querySelector('.pv-note')?.textContent, frameMounted: !!el.querySelector('iframe.web-page') }));
    throw new Error(`Relay HTML preview did not become visible: ${JSON.stringify(status)}`, { cause: error });
  }
  const frame = page.frameLocator('#fileBody iframe.web-page');
  await frame.locator('body[data-marker="fixture-module-ok"]').waitFor({ timeout: 30000 });
  assert.match(await frame.locator('#h').innerText(), /module ran: fixture-module-ok module-ok/, 'importmap prefix target loads too');
  assert.equal(await frame.locator('#pic').evaluate(i => i.complete && i.naturalWidth > 0), true, './figs png beside the page decodes');
  const sb = await body.locator('iframe.web-page').getAttribute('sandbox');
  assert.match(sb, /allow-scripts/); assert.doesNotMatch(sb, /allow-same-origin/);
  // 12-30: the page has a localStorage of its own, kept per file (flow-big-page.test.mjs); the app's is not in it.
  assert.equal(await page.evaluate(() => localStorage.phiRemoteSession), 'fx');
  assert.deepEqual(await frame.locator('body').evaluate(() => [String(localStorage.phiRemoteSession), Object.keys(localStorage)]), ['undefined', []], 'the page cannot read the app storage');
  assert.equal(await frame.locator('body').evaluate(() => { try { return String(parent.document.title); } catch { return 'blocked'; } }), 'blocked');
  assert.equal(await body.getByText('same network').count(), 0);
  await page.evaluate(() => window.releaseQuickPreview());
  await close(page);
});

test('iPad 1180: relay non-HTML formats open with their real content', { timeout: 240000 }, async t => {
  const { dir, open } = await rig(t);
  const page = await open(1180);
  const body = page.locator('#fileBody');
  await page.evaluate(() => {
    const original = relayApi;
    window.previewProbe = [];
    relayApi = async (path, options) => {
      const u = new URL(path, location.href);
      if (!u.pathname.endsWith('/preview')) return original(path, options);
      const entry = { what: u.searchParams.get('what'), page: u.searchParams.get('page'), start: u.searchParams.get('start'), state: 'pending' };
      window.previewProbe.push(entry);
      const start = performance.now();
      try {
        const response = await original(path, options);
        Object.assign(entry, { state: 'ok', view: response?.view, error: response?.error });
        return response;
      } catch (error) {
        Object.assign(entry, { state: 'failed', status: error.status, error: error.message });
        throw error;
      } finally { entry.ms = Math.round(performance.now() - start); }
    };
  });
  let fixture;
  const openFixture = async (name, kind) => {
    fixture = name;
    await page.evaluate(() => { window.previewProbe.length = 0; });
    return show(page, join(dir, name), kind);
  };
  const wait = async (locator, options) => {
    try { await locator.waitFor(options); }
    catch (cause) {
      const dom = await body.evaluate(el => ({ text: el.innerText.slice(0, 500), pages: el.querySelectorAll('.document-page').length, images: [...el.querySelectorAll('img')].map(i => ({ complete: i.complete, width: i.naturalWidth })), })).catch(() => null);
      const requests = await page.evaluate(() => window.previewProbe).catch(() => []);
      throw new Error(`${fixture}: ${JSON.stringify({ dom, requests })}`, { cause });
    }
  };
  await openFixture('sample.docx', 'word');
  await wait(body.getByText('The trawler Blue Gull left port at dawn.'), { timeout: 20000 });
  await close(page);

  await openFixture('sample.md', 'markdown');
  await wait(body.locator('strong', { hasText: 'markdown' }));
  await close(page);

  await openFixture('sample.pdf', 'pdf');
  await wait(body.locator('.document-page img').first(), { timeout: 30000 });
  assert.equal(await body.locator('.document-page img').first().evaluate(i => i.naturalWidth > 0), true);
  await close(page);

  for (const name of ['sample.png', 'sample.jpg']) {
    await openFixture(name, 'image');
    await wait(body.locator('img.pv-image'));
    assert.equal(await body.locator('img.pv-image').evaluate(i => i.complete && i.naturalWidth > 0), true);
    await close(page);
  }

  await openFixture('sample.csv', 'sheet');
  await wait(body.locator('table td', { hasText: 'Blue Gull' }));
  await close(page);

  await openFixture('sample.json', 'text');
  await wait(body.locator('pre', { hasText: '"vessel":"Blue Gull"' }));
  await close(page);

  await openFixture('sample.js', 'text');
  await wait(body.locator('pre', { hasText: 'export const answer = 42;' }));
  await close(page);

  if (!office) return t.skip('pptx/xlsx previews need LibreOffice');
  await openFixture('sample.xlsx', 'sheet');
  await wait(body.locator('table td', { hasText: 'Sea Wren' }), { timeout: 90000 });
  await close(page);

  await openFixture('sample.pptx', 'slides');
  for (const slide of [1, 2]) {
    const image = body.getByRole('img', { name: `Slide ${slide}`, exact: true });
    await wait(image, { timeout: 90000 });
    await image.evaluate(el => el.decode());
    assert.ok(await image.evaluate(el => el.naturalWidth > 0));
  }
  await close(page);
});

for (const width of [402, 1180, 1920]) {
  test(`${width}px: preview header and file rows are plain words, no svg icons`, { timeout: 60000 }, async t => {
    const { dir, open } = await rig(t);
    const page = await open(width);
    await show(page, join(dir, 'sample.json'), 'text');
    await page.locator('#fileBody pre').waitFor();
    const header = page.locator('#fileView header');
    assert.equal(await header.locator('svg:visible').count(), 0, 'no svg icons in the preview header');
    assert.equal((await page.locator('#closeFile').innerText()).trim(), 'Close');
    assert.equal((await page.locator('#shareFile').innerText()).trim(), 'Download original');
    await close(page);
    await page.evaluate(() => setFiles(true));
    await page.locator('#fileList .file-row').first().waitFor();
    assert.equal(await page.locator('#fileList .file-row svg, #fileCrumbs svg').count(), 0, 'file rows and crumbs carry no icons');
    assert.match(await page.locator('#fileList .file-row', { hasText: 'sample.pdf' }).innerText(), /sample\.pdf\s+\d+(\.\d)? KB/);
  });
}
