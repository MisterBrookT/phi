// @area tools @speed commit
// Alert only on sustained failures. A green interval resets the timer; refusals never wait.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanBuilds } from '../../scripts/wait.mjs';
const repo = 'example/project', limit = 15 * 60_000;
test('a conflicting pin tells its owner the branch, URL and age once, even when a check is also red', async () => {
 const sent = [], pr = {number: 8, headRefOid: 'abc', url: 'https://github.com/example/project/pull/8', headRefName: 'nightly/base-from-abc', mergeStateStatus: 'DIRTY', statusCheckRollup: [{conclusion:'FAILURE'}]};
 let previous;
 for (const now of [0,limit,limit*2]) previous = await scanBuilds({repos:[repo],previous,now,owner:()=> 'owner',notify:async a=>sent.push(a),gh:async args=>{
  assert.equal(args[0], 'pr'); assert.ok(args.at(-1).includes('headRefName')); return [pr];
 }});
 assert.equal(sent.length,1);
 assert.equal(sent[0].owner,'owner');
 assert.equal(sent[0].kind,'DIRTY');
 assert.ok(sent[0].text.includes(pr.url));
 assert.ok(sent[0].text.includes(pr.headRefName));
 assert.match(sent[0].text,/15 min.*later pin/);
});
test('red, recovery, conflict, blocked, refusal and repeated scans', async () => {
 const messages = [], pr = { number: 9, headRefOid: 'abc', statusCheckRollup: [{name:'lint',conclusion:'FAILURE',detailsUrl:'https://github.com/example/project/actions/runs/12/job/34'}] };
 let previous;
 const scan = async (now, refusal) => { previous = await scanBuilds({repos:[repo], previous, now, refusal, owner: ()=>'session', notify: async a=>messages.push(a), gh: async args => args[0]==='pr' ? [pr] : args[0]==='run' ? 'lint\tstep\t2026-01-01T00:00:00Z Error: missing file' : [pr] }); };
 await scan(0); await scan(limit-1); assert.equal(messages.length,0);
 await scan(limit); await scan(limit*2); assert.equal(messages.length,1); assert.match(messages[0].text,/lint.*Error: missing file/); assert.equal(messages[0].owner,'session');
 pr.statusCheckRollup=[]; await scan(limit*3); pr.mergeStateStatus='DIRTY'; await scan(limit*4); await scan(limit*5); assert.equal(messages[1].kind,'DIRTY');
 pr.mergeStateStatus='BLOCKED'; await scan(limit*6); await scan(limit*7); assert.equal(messages[2].kind,'BLOCKED');
 const failure={sha:'abcdef123456',why:'candidate check: bad URL',at:limit*8}; await scan(limit*8,failure); await scan(limit*9,failure); assert.equal(messages.length,4); assert.match(messages[3].text,/bad URL/);
});
