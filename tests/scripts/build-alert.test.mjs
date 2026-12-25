// @area tools @speed commit
// Alert only on sustained failures. A green interval resets the timer; refusals never wait.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanBuilds } from '../../scripts/wait.mjs';
const repo = 'example/project', limit = 15 * 60_000;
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
// tools 2026-12-25: a pair whose check ran out of time three times keeps waiting; phi hears it once, a real failure later is new.
test('a pair that only ran out of time is told once, to no owner; its real failure is told again', async () => {
 const sent = []; let previous = {};
 const scan = async refusal => { previous = await scanBuilds({repos:['example/phi'],previous,now:0,refusal,owner:()=>'session',notify:async a=>sent.push(a),gh:async()=>[]}); };
 const late = {sha:'abcdef123456',late:true,why:'release check ran out of time 3 times; slowest step: hub (48.4 s)',at:1};
 await scan(late); await scan(late);
 assert.equal(sent.length,1); assert.equal(sent[0].owner,undefined); assert.match(sent[0].text,/waiting, not refused.*slowest step: hub/);
 await scan({sha:'abcdef123456',why:'step x: broken',at:2}); assert.equal(sent.length,2); assert.match(sent[1].text,/refused: step x/);
});
// tools 2026-12-24: the package repo was renamed to pi-x, so its commit was looked up as phi's, and gh's error stopped the scan.
// 2026-12-26: it will be renamed again, to pix; phi knows both names before that.
for (const name of ['pi-x','pix']) test(`a refused pair looks up each side in its own repo and tells both owners (${name})`, async () => {
 const sent = [], asked = [];
 await scanBuilds({repos:['example/phi',`example/${name}`],previous:{},now:0,refusal:{sha:'abcdef123456+personal-12345678',why:'step x',at:1},owner:repo=>repo,notify:async a=>sent.push(a.owner),gh:async args=>{
  if (args[0] === 'pr') return [];
  asked.push(args[1]); return [{number:1}];
 }});
 assert.deepEqual(asked,['repos/example/phi/commits/abcdef123456/pulls',`repos/example/${name}/commits/12345678/pulls`]);
 assert.deepEqual(sent,['example/phi',`example/${name}`]);
});
