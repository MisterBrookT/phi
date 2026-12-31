// Shared rig for preview flow tests: the real relay Worker page behind a local socket room, the real Mac relay agent and
// hub, and a counting proxy between agent and hub that records every preview request (what, start) so tests can see what
// was transferred. Service workers are ON (video playback goes through /phi-media/ in the worker).
import assert from 'node:assert/strict';
import { cp, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { chromium, webkit } from 'playwright';
import { WebSocketServer } from 'ws';
import worker from '../../../plugins/remote/transports/cloudflare/worker/src/index.ts';
import { startRemoteRelayAgent } from '../../../plugins/remote/transports/cloudflare/relay-agent.ts';
import { startRemoteHub } from '../../../plugins/remote/hub/remote-hub.ts';

/** csp: the page keeps the relay's own security rules (only the address of its socket is this one's). */
export async function fakeRelay({ csp = false } = {}) {
  const wss = new WebSocketServer({ noServer: true }), room = { agent: new Set(), phone: new Set() };
  const srv = createServer(async (req, res) => {
    const r = await worker.fetch(new Request('https://rc.test' + req.url), { PHI_SLOT: '' });
    const headers = Object.fromEntries(r.headers); delete headers['content-security-policy-report-only'];
    let body = Buffer.from(await r.arrayBuffer());
    if (req.url === '/' && csp) headers['content-security-policy'] = headers['content-security-policy'].replace('wss://rc.test', `ws://${req.headers.host}`);
    else if (req.url === '/') { body = Buffer.from(body.toString().replace(/<script nonce="[^"]*"/g, '<script')); delete headers['content-security-policy']; }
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

/** Pass-through to the hub that logs preview requests; `slow` ms delay on each bytes piece (a slow link). */
async function countingProxy(target) {
  const log = [];
  const state = { slow: 0 };
  const srv = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.endsWith('/preview')) log.push({ what: u.searchParams.get('what'), start: Number(u.searchParams.get('start') ?? -1), as: u.searchParams.get('as') ?? '', page: Number(u.searchParams.get('page') ?? 0), path: u.searchParams.get('path') ?? u.searchParams.get('url'), at: Date.now() });
    const go = () => { const p = httpRequest(target + req.url, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { try { res.writeHead(503); res.end(); } catch {} }); req.pipe(p); };
    if (u.searchParams.get('what') === 'bytes' && state.slow) setTimeout(go, state.slow); else go();
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${srv.address().port}`, log, state, close: () => { srv.closeAllConnections?.(); srv.close(); } };
}

export async function rig(t, { fixtures, prepare, engine = 'chromium', csp = false } = {}) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'phi-preview-')));
  const dir = join(home, 'samples');
  await cp(fixtures ?? new URL('../files/fixtures/', import.meta.url).pathname, dir, { recursive: true });
  if (prepare) await prepare(dir);
  const token = randomBytes(24).toString('base64url');
  process.env.PHI_HOME = home;
  const hub = await startRemoteHub({ token, port: 0, home, sessionsDir: join(home, 'sessions'), launch: async () => {} });
  const hubBase = `http://127.0.0.1:${hub.port}`;
  /** What Pi of session id tells the hub now; the page follows. pid: this process, so the hub keeps the session. */
  const put = async (id, state) => assert.equal((await fetch(`${hubBase}/agent/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ id, cwd: dir, pid: process.pid, busy: false, ...state }) })).status, 200);
  await put('fx', { name: 'fixtures', messages: [{ id: 'a1', role: 'assistant', text: 'fixture ready', timestamp: Date.now() }] });
  const proxy = await countingProxy(hubBase);
  const relay = await fakeRelay({ csp }), secret = randomBytes(32).toString('base64url');
  const agent = startRemoteRelayAgent({ origin: relay.origin + '/', secret, localBase: proxy.base, localToken: token, router: { pick: () => 'proxy', ok() {}, fail() {} } });
  await agent.ready;
  const browser = await { chromium, webkit }[engine].launch({ headless: true });
  t.after(async () => { await browser.close(); agent.stop(); await new Promise(r => setTimeout(r, 300)); proxy.close(); relay.close(); await hub.close(); await rm(home, { recursive: true, force: true }); });
  const open = async (width = 1180) => {
    const ctx = await browser.newContext({ viewport: { width, height: width > 1000 ? 900 : 860 }, hasTouch: true, serviceWorkers: engine === 'webkit' ? 'block' : 'allow' });
    const page = await ctx.newPage();
    await page.addInitScript(() => { localStorage.phiRemoteSession = 'fx'; });
    await page.goto(`${relay.origin}/#key=${secret}`);
    await page.locator('#messages').getByText('fixture ready').waitFor({ timeout: 20000 });
    // The worker must control the page before media can stream through it. Playwright's WebKit hangs with it: no media there.
    if (engine !== 'webkit') await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(async () => { await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }); await page.locator('#messages').getByText('fixture ready').waitFor({ timeout: 20000 }); });
    // Record, in page time, when the quick preview and the full view first appear.
    await page.evaluate(() => { window.pvSeen = []; new MutationObserver(() => { const b = document.getElementById('fileBody'); const q = b.querySelector('.pv-quick:not([hidden]),.pv-quick-text:not([hidden])'), f = b.querySelector('.pv-full > *'); if (q && !pvSeen.includes('quick')) pvSeen.push('quick'); if (f && !pvSeen.includes('full')) pvSeen.push('full'); }).observe(document.getElementById('fileBody'), { subtree: true, childList: true, attributes: true }); });
    return page;
  };
  return { dir, open, put, log: proxy.log, proxy: proxy.state };
}
export const show = (page, path, kind) => page.evaluate(([p, k]) => { pvSeen.length = 0; return openFile(p, k); }, [path, kind]);
export const close = page => page.evaluate(() => closeFile());
