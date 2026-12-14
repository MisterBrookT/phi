// @area models @speed pr
// @passes-on-base stale test after #109 (the notice is a Pi block with a [phi-model-chain] header, so an exact text match never matched)
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {startRemoteHub} from '../../../plugins/remote/hub/remote-hub.ts';
import {remoteMessages} from '../../../plugins/remote/session/remote-state.ts';
import {renderRemoteMarkdown} from '../../../plugins/remote/session/remote-markdown.ts';
import {relayAllowed} from '../../../plugins/remote/transports/cloudflare/relay-agent.ts';
for(const width of [402,1180,1920]) test(`failover notice on phone page at ${width}px`,{timeout:30000},async()=>{
 assert.equal(relayAllowed('/api/sessions/fixture/action','POST'),true,'existing live model switch is allowed through relay');
 const token='model-chain-fixture'; const hub=await startRemoteHub({token,port:0,sessionsDir:'/tmp/no-model-chain-sessions'});
 let browser;
 try {
 const base=`http://127.0.0.1:${hub.port}`;
 const text='Opus limit hit, switched to gpt-6.1-sol';
 const messages=remoteMessages([{role:'user',content:[{type:'text',text:'Continue my task'}],timestamp:1},{role:'custom',customType:'phi-model-chain',content:text,display:true,timestamp:2}]);
 await fetch(`${base}/agent/fixture`,{method:'PUT',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({id:'fixture',name:'Failover test',cwd:'/tmp',busy:false,messages:messages.map(m=>({...m,html:renderRemoteMarkdown(m.text)}))})});
 browser=await chromium.launch({headless:true}); const page=await browser.newPage({viewport:{width,height:900}});
 await page.goto(base); await page.getByPlaceholder('Access token').fill(token);await page.getByRole('button',{name:'Connect'}).click();
 // #109: the notice is one block drawn like Pi's renderer, so it may carry a header; wait for the text inside it.
 await page.locator('#messages').getByText(text).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await mkdir('.shots',{recursive:true});await page.screenshot({path:`.shots/model-chain-${width}.png`});
 }finally{await browser?.close();await hub.close();}
});
