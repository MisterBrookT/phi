// @area ui-phone @speed pr
// brook 11-10 00:1x: "messages only brook sees ... need their own clear style on Mac, iPad and iPhone:
// e.g. a small 'only you' tag plus a distinct muted color, so he can tell them apart from text the agent sees."
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {startRemoteHub} from '../../../plugins/remote/hub/remote-hub.ts';
import {remoteMessages} from '../../../plugins/remote/session/remote-state.ts';
for(const width of [390,1180,1920]) test(`only-you tag and muted colour at ${width}px`,{timeout:30000},async()=>{
 const token='onlyyou-fixture'; const hub=await startRemoteHub({token,port:0,sessionsDir:'/tmp/no-onlyyou-sessions'});
 let browser;
 try {
 const base=`http://127.0.0.1:${hub.port}`;
 const messages=remoteMessages([{role:'user',content:[{type:'text',text:'fix the bug'}],timestamp:1},{role:'custom',customType:'phi-health',content:'evening: wrap up',display:true,timestamp:2},{role:'assistant',content:[{type:'text',text:'Agent reply here'}],timestamp:3}]);
 await fetch(`${base}/agent/fixture`,{method:'PUT',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({id:'fixture',name:'Only you',cwd:'/tmp',busy:false,messages})});
 browser=await chromium.launch({headless:true}); const page=await browser.newPage({viewport:{width,height:900}});
 await page.goto(base); await page.getByPlaceholder('Access token').fill(token);await page.getByRole('button',{name:'Connect'}).click();
 await page.getByText('evening: wrap up').waitFor();
 const r=await page.evaluate(()=>{const h=[...document.querySelectorAll('#messages [data-key]')].find(e=>/evening: wrap up/.test(e.textContent));const a=[...document.querySelectorAll('#messages .msg.assistant')].find(e=>/Agent reply/.test(e.textContent));const tag=h?.querySelector('.only-you-tag');const body=h?.querySelector('.only-you-body')||h;return{tag:tag?.textContent.trim(),tagVisible:!!tag&&tag.getBoundingClientRect().width>0,hc:getComputedStyle(body).color,ac:getComputedStyle(a.querySelector('.bubble')||a).color,agentTag:!!a.querySelector('.only-you-tag')||/only you/.test(a.textContent)}});
 assert.equal(r.tag,'only you:');assert.ok(r.tagVisible);
 assert.notEqual(r.hc,r.ac,'muted colour differs from agent text');
 assert.equal(r.agentTag,false);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await mkdir('.shots',{recursive:true});await page.screenshot({path:`.shots/onlyyou-${width}.png`});
 }finally{await browser?.close();await hub.close();}
});

// brook 2026-11-23 (iPad): the pill and wrapped text made the /health table unreadable. One plain block: "only you:" on the
// first line, then the text exactly as written in monospace with line breaks kept, so columns line up like a code block.
for(const width of [402,1180,1920]) test(`only-you is one plain block: label line, then text as written (${width}px)`,{timeout:30000},async()=>{
 const token='onlyyou-block'; const hub=await startRemoteHub({token,port:0,sessionsDir:'/tmp/no-onlyyou-sessions'});
 let browser;
 try {
  const base=`http://127.0.0.1:${hub.port}`, table='Day   sleep\nTue 10  12.6h\nWed 11  10.5h';
  const messages=remoteMessages([{role:'custom',customType:'phi-health',content:table,display:true,timestamp:1}]);
  await fetch(`${base}/agent/fixture`,{method:'PUT',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({id:'fixture',name:'Only you',cwd:'/tmp',busy:false,messages})});
  browser=await chromium.launch({headless:true}); const page=await browser.newPage({viewport:{width,height:900}});
  await page.goto(base); await page.getByPlaceholder('Access token').fill(token);await page.getByRole('button',{name:'Connect'}).click();
  await page.locator('.only-you-body').waitFor();
  const r=await page.evaluate(()=>{const b=document.querySelector('.only-you-body'),t=document.querySelector('.only-you-tag');return{text:b.textContent,ws:getComputedStyle(b).whiteSpace,mono:/mono|Menlo/i.test(getComputedStyle(b).fontFamily),tagBlock:getComputedStyle(t).display,tagBorder:getComputedStyle(t).borderTopStyle}});
  assert.equal(r.text,'Day   sleep\nTue 10  12.6h\nWed 11  10.5h','text exactly as written');
  assert.equal(r.ws,'pre');assert.ok(r.mono);
  assert.equal(r.tagBlock,'block','label on its own first line');assert.equal(r.tagBorder,'none','no pill');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 } finally { await browser?.close(); await hub.close(); }
});
