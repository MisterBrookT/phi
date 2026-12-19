// @area ui-phone @speed commit
import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { remoteAppHtml } from '../../../plugins/remote/web/build.ts';

const html = remoteAppHtml;
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const line = prefix => script.split('\n').find(s => s.startsWith(prefix)) ?? assert.fail(prefix);

test('phone status lines stay muted', () => {
  assert.match(html, /\.composer-status\{[^}]*color:var\(--muted\)/);
  for (const status of ['Answered', 'Compacting…', 'Preparing image…', 'Reopening session in '])
    assert.doesNotMatch(script, new RegExp(`composerStatus\\([^\\n]*${status.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
});

test('optimistic prompts appear immediately and reconcile once, without losing failures', () => {
    const code = [line('const esc='), line('function reconcilePrompts('), line('function sendState('), line('function sendLost('), line('const sendTag='), line('function promptRows(')].join('\n');
  const app = runInNewContext(`let pendingPrompts=[];const acknowledgedPrompts=new Set();const outboxRead=()=>[];const $=()=>({value:''});${code};({add:p=>pendingPrompts.push(p),reconcilePrompts,promptRows})`);
  const p = { id: 1, session: 'a', text: '<steer>', known: new Set(['old']), failed: false };
  app.add(p);
  assert.match(app.promptRows({ id: 'a', messages: [] }), /&lt;steer&gt;/);
  assert.equal(app.promptRows({ id: 'b', messages: [] }), '');
  p.failed = true;
  assert.equal(app.promptRows({ id: 'a', messages: [] }), '', 'a failed send lives in the box, not as a bubble');
  const snapshot = { id: 'a', messages: [{ id: 'old', role: 'user', text: '<steer>' }, { id: 'new', role: 'user', text: '<steer>' }] };
  assert.equal(app.promptRows(snapshot), '');
  app.add({ ...p, id: 2, known: new Set(['old']), failed: false });
  assert.match(app.promptRows(snapshot), /pending-2/, 'already acknowledged message cannot consume another prompt');
});

test('regression: a prompt the Mac rewrites (an @foryou mention expands into the job) shows once, not twice', () => {
  const code = [line('const esc='), line('function reconcilePrompts('), line('function sendState('), line('function sendLost('), line('const sendTag='), line('function promptRows(')].join('\n');
  const app = runInNewContext(`let pendingPrompts=[];const acknowledgedPrompts=new Set();const outboxRead=()=>[];${code};({add:p=>pendingPrompts.push(p),promptRows})`);
  app.add({ id: 1, session: 'a', text: '@foryou:07470c9d See what we missed', known: new Set(['old']), failed: false });
  const expanded = { id: 'a', messages: [{ id: 'old', role: 'user', text: 'earlier' }, { id: 'new', role: 'user', text: 'A proactive loop from 新闻…\nSee what we missed' }] };
  assert.equal(app.promptRows(expanded), '', 'the expanded message stands in for the typed one');
});
