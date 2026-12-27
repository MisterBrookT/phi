// @area ui-phone @speed pr
// @passes-on-base the model sheet now opens from the strip text instead of the removed composer button (brook 12-04); flow-composer-pill.test.mjs carries the rule
import assert from 'node:assert/strict';
import { sessionHub } from "../../helpers/session-hub.mjs";
import test from 'node:test';
import { chromium } from 'playwright';
import { startRemoteHub } from '../../../plugins/remote/hub/remote-hub.ts';
import registerRemote from '../../../plugins/remote/index.ts';
import { piSession, say } from '../../helpers/pi-session.mjs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('real remote snapshot exposes available models and preserves effective model identity', async t => {
  const dir=await mkdtemp(join(tmpdir(),'remote-auto-')), tokenPath=join(dir,'token');
  const probe = await sessionHub(t, tokenPath), port = probe.port;
  const effective={provider:'physical',id:'current',name:'GPT-6.1 Sol',reasoning:true};
  const h=await piSession(t,()=>say('ok'),{tools:[],extensions:[pi=>{
    pi.events.on('phi:auto-model:query',q=>{q.model=effective;});
    registerRemote(pi, { port,tokenPath,transports:[]});
  }]});
  await h.session.prompt('/rc');
  const headers={authorization:`Bearer ${(await readFile(tokenPath,'utf8')).trim()}`};
  let s;
  for(let i=0;i<80;i++){
    const r=await fetch(`http://127.0.0.1:${port}/api/sessions/${h.session.sessionManager.getSessionId()}?after=0`,{headers});
    s=(await r.json()).meta||{}; if(s.model)break;
    await new Promise(r=>setTimeout(r,50));
  }
  assert.deepEqual(s.models[0],{id:'phi-auto/auto',name:'Auto: GPT-6.1 Sol',missing:true},'this Pi has no Auto provider');
  assert.ok(s.models.length > 1, 'manual picks are available alongside Auto');
  assert.deepEqual(s.model,{id:'physical/current',name:'GPT-6.1 Sol'});
  assert.ok(s.modelLabel && !/\(auto/.test(s.modelLabel),'the Mac sends its one model label to the phone');
});

for (const [layout, width, height] of [['iPhone',402,874],['iPad',1180,820],['monitor',1920,1080]]) {
  test(`manual model choices retain effective labels (${layout})`, async t => {
    const token='a'.repeat(32), hub=await startRemoteHub({token,port:0}), browser=await chromium.launch();
    t.after(async()=>{await browser.close();await hub.close();});
    const base=`http://127.0.0.1:${hub.port}`, headers={authorization:`Bearer ${token}`,'content-type':'application/json'};
    // brook 11-10 (core step 4e, cb9ba90): the phone footer shows only the Mac's shipped footer.right, so the snapshot ships it.
    const snapshot=name=>({modelLabel:'Auto: '+name+', low',footer:{right:'Auto: '+name+', low'},name:'Auto test',cwd:'/tmp',busy:false,model:{id:'physical/current',name},models:[{id:'physical/current',name},{id:'other/fallback',name:'Fallback'}],thinking:'high',thinkingLevels:['high'],messages:[{role:'user',text:'hi'}]});
    const put=async (name, scopedModels)=>fetch(`${base}/agent/s1`,{method:'PUT',headers,body:JSON.stringify({...snapshot(name),scopedModels})});
    await put('GPT-6.1 Sol', [{id:'other/fallback',name:'Fallback'},{id:'physical/current',name:'GPT-6.1 Sol'}]);
    const page=await browser.newPage({viewport:{width,height},hasTouch:layout!=='monitor'});
    await page.goto(`${base}/#token=${token}`);
    await page.waitForSelector('#messages .msg');
    await page.waitForFunction(()=>document.querySelector('#piFooter .pf-model')?.textContent==='Auto: GPT-6.1 Sol, low');
    await page.screenshot({path:`.shots/auto-footer-${layout}.png`});
    await page.evaluate(()=>document.querySelector('#piFooter .pf-model').click());
    await page.waitForSelector('#modelSheet:not([hidden])');
    assert.equal(await page.locator('[data-model]').count(),2);
    assert.equal(await page.locator('[data-model]').first().textContent(),'GPT-6.1 Sol');
    assert.equal(await page.locator('[data-model]').first().getAttribute('data-model'),'physical/current');
    const actions=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/action'))actions.push(r.postDataJSON());});
    await page.locator('[data-model-scope="scoped"]').click();
    assert.deepEqual(await page.locator('[data-model]').allTextContents(),['Fallback','GPT-6.1 Sol']);
    assert.equal(await page.locator('[data-model-scope="scoped"]').getAttribute('aria-pressed'),'true');
    await put('Claude Opus', []);
    await page.waitForFunction(()=>document.getElementById('modelList').textContent.includes('No scoped models'));
    await page.locator('[data-model-scope="all"]').click();
    assert.deepEqual(actions, []);
    await page.waitForFunction(()=>document.querySelector('[data-model]')?.textContent==='Claude Opus');
    await page.screenshot({path:`.shots/auto-picker-${layout}.png`});
    const migrated=snapshot('Claude Opus');
    migrated.models=[{id:'phi-auto/auto',name:'Auto: Claude Opus'}];
    await fetch(`${base}/agent/s1`,{method:'PUT',headers,body:JSON.stringify(migrated)});
    await page.waitForFunction(()=>document.querySelector('[data-model]')?.getAttribute('data-model')==='phi-auto/auto');
    await page.locator('[data-model]').click();
    const next=await(await fetch(`${base}/agent/s1/next`,{headers,signal:AbortSignal.timeout(1000)})).json();
    assert.deepEqual(next.prompts,[{action:'model',value:'phi-auto/auto'}]);
    assert.deepEqual(actions,[{action:'model',value:'phi-auto/auto'}]);
    await page.evaluate(()=>document.getElementById('newSession').click());
    // brook 2026-12-27 (new session page, "as in Roam"): a new chat starts on Auto and offers the models the last session lists.
    assert.equal(await page.evaluate(()=>newChat.model),'phi-auto/auto');
    await page.evaluate(()=>document.querySelector('[data-nc="model"]').click());
    assert.deepEqual(await page.locator('#ncMenu .nc-row').allTextContents(),['Auto: Claude Opus']);
    // 2026-12-25: after pi-x's rename the session lists pi-auto; a new chat asks for that one.
    const ids=await page.evaluate(()=>['pi-auto/auto','phi-auto/auto'].map(id=>autoModelId([{id:'other/x'},{id}])).concat(autoModelId([])));
    assert.deepEqual(ids,['pi-auto/auto','phi-auto/auto','phi-auto/auto']);
    await page.evaluate(()=>{newChat=null;current=[...seenSessions.values()][0];current.models=[{id:'pi-auto/auto',name:'Auto: Claude Opus'}];return newSession()});
    assert.equal(await page.evaluate(()=>newChat.model),'pi-auto/auto');
  });
}
