// What a page of the Mac at an address of its own gets from the relay (brook 12-27): a small start page and this service
// worker, nothing else. The worker holds the ticket of this one port (transports/cloudflare/port-tickets.ts), opens the
// encrypted link with it and carries the page's files and WebSockets. Phi's pairing key never comes to this address.
//   https://<port>-pi.<domain>/.phi/open#phi=<ticket>&to=<path>   the start page keeps the ticket, then goes to <path>
import { portPageShim, portSocketPage } from "./port-socket.ts";
import { relayCryptoScript } from "./remote-relay-web.ts";

const OPEN = "/.phi/open";
export const WORKER = "/.phi/sw.js", LINK = "/.phi/socket/";

const keyStore = String.raw`
const keyDb=()=>new Promise((ok,bad)=>{const r=indexedDB.open("phi-port",1);r.onupgradeneeded=()=>r.result.createObjectStore("kv");r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
const keyRun=async(mode,f)=>{const db=await keyDb();try{return await new Promise((ok,bad)=>{const t=db.transaction("kv",mode),q=f(t.objectStore("kv"));t.oncomplete=()=>ok(q.result);t.onabort=t.onerror=()=>bad(t.error)})}finally{db.close()}};
const keyGet=()=>keyRun("readonly",s=>s.get("key")).then(v=>v||"",()=>"");const keyPut=v=>keyRun("readwrite",s=>s.put(v,"key"));`;
const style = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><style>body{font:16px/1.5 -apple-system,system-ui,sans-serif;background:#faf8f3;color:#2b2925;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box;text-align:center}h1{font-size:22px;margin:0 0 8px}p{color:#77726a;margin:0}</style>`;
const ENDED = "Open it again from Phi.";

/** Every address of a port host until its worker runs. */
export const startPage = (phi: string, nonce: string) => String.raw`${style}<title>Opening</title><main><h1 id=h>Opening this page</h1><p id=p></p></main>
<script nonce="${nonce}">${keyStore}
(async()=>{const say=(h,p)=>{document.title=document.getElementById("h").textContent=h;document.getElementById("p").textContent=p};
const ended=()=>{say("Link expired",${JSON.stringify(ENDED)});if(parent!==window)parent.postMessage({phiPort:"ended",whole:1},${JSON.stringify(phi)})};
const q=new URLSearchParams(location.hash.slice(1)),key=q.get("phi")||"",entry=location.pathname==="${OPEN}";let to=entry?q.get("to")||"/":location.pathname+location.search+location.hash;
if(entry)history.replaceState(null,"","${OPEN}");
if(!/^\/(?![\/\\]|\.phi\/)/.test(to))to="/";
try{if(!navigator.serviceWorker)return say("This browser cannot show pages of the Mac","");
if(entry&&/^[A-Za-z0-9_-]{32,128}$/.test(key))await keyPut(key);else if(key||!await keyGet())return ended();
/* Here again without a new ticket, four times in a few seconds: a fault, not a start. */
else{const t=Date.now(),was=JSON.parse(sessionStorage.phiPortTries||"[]").filter(x=>t-x<8000);if(was.length>3)return say("This page did not start","Open it again from Phi.");sessionStorage.phiPortTries=JSON.stringify([...was,t])}
const reg=await navigator.serviceWorker.register("${WORKER}",{scope:"/"}),w=reg.active||reg.waiting||reg.installing;
if(w.state!=="activated")await new Promise((ok,bad)=>{w.onstatechange=()=>{if(w.state==="activated")ok();else if(w.state==="redundant")reg.active?ok():bad(Error("worker"))}});
await new Promise(ok=>{const c=new MessageChannel();c.port1.onmessage=ok;setTimeout(ok,3000);reg.active.postMessage({phiKey:1},[c.port2])});
if(entry)location.replace(to);else location.reload()}catch(e){say("This page did not start",String(e?.message||e))}})()</script>`;

/** Put into every page, before its own scripts: its sockets, and the few words it may say to Phi around it. */
const inPage = (phi: string) => portPageShim(String.raw`
const sw=()=>navigator.serviceWorker.ready.then(r=>r.active),mine=new Map();let beat=0;
/* A worker the browser stopped forgets its sockets; one that hears from its page every 10 s is not stopped. */
const tick=()=>{if(!mine.size){clearInterval(beat);beat=0;return}const had=[...mine.keys()],c=new MessageChannel(),late=setTimeout(()=>lost([]),8000),lost=ids=>{for(const id of had)if(!ids.includes(id)){const s=mine.get(id);mine.delete(id);s?.close(1006)}};c.port1.onmessage=e=>{clearTimeout(late);c.port1.close();lost(e.data)};void sw().then(w=>w.postMessage({phiBeat:1},[c.port2]))};
const host={phiPortSocket(_,path,protocols,on){const id=crypto.randomUUID(),c=new MessageChannel(),p=c.port1;mine.set(id,on);beat||=setInterval(tick,10000);
  p.onmessage=e=>{const m=e.data;if(m.open!==undefined)on.open(m.open);else if(m.close){mine.delete(id);p.close();on.close(m.close)}else on.message(new Uint8Array(m.data),m.t)};
  void sw().then(w=>w.postMessage({phiSocket:id,path,protocols},[c.port2]));
  return{send:(bytes,t)=>p.postMessage({data:bytes,t}),close:()=>p.postMessage({close:1})}}};
/* Links written for the Mac itself: this port is this address; another port is Phi's to open. A frame inside this page has nobody to tell. */
const inPhi=window.parent!==window&&(()=>{try{return !window.parent.location.href}catch{return true}})();
document.addEventListener("click",e=>{const a=e.target.closest?.("a[href]");let u;try{u=new URL(a.href)}catch{return}if(u.protocol!=="http:"||!/^(localhost|127\.0\.0\.1)$/.test(u.hostname)||!u.port)return;const path=u.pathname+u.search+u.hash;
  if(u.port===port)a.href=location.origin+path;else if(inPhi){e.preventDefault();window.parent.postMessage({phiPort:"link",port:Number(u.port),path},${JSON.stringify(phi)})}},true);
if(inPhi){const phi=${JSON.stringify(phi)};
  navigator.serviceWorker.addEventListener("message",e=>{if(e.data?.phiEnded)window.parent.postMessage({phiPort:"ended"},phi)});navigator.serviceWorker.startMessages?.();
  window.parent.postMessage({phiPort:"page"},phi);
  /* Where he is: looked at as Phi looks into a page under /pin/, so moves without loading are seen whoever makes them. */
  let was="";const at=()=>{const m={phiPort:"at",path:location.pathname+location.search+location.hash,title:document.title.slice(0,200),step:window.navigation?.currentEntry?.index},now=JSON.stringify(m);if(now!==was){was=now;window.parent.postMessage(m,phi)}};at();setInterval(at,250);addEventListener("pageshow",()=>{was="";at()});
  addEventListener("message",e=>{if(e.origin!==phi||e.source!==window.parent)return;const how=e.data?.phiPortGo;if(how==="reload")location.reload();else if(how==="assign"||how==="replace")location[how](e.data.path)});
  addEventListener("message",e=>{if(e.origin!==phi||e.source!==window.parent||typeof e.data?.phiPortSee!=="string")return;const css=e.data.phiPortSee,look=()=>{if(document.querySelector(css)){window.parent.postMessage({phiPort:"seen"},phi);return true}};if(!look()){const t=setInterval(()=>{if(look())clearInterval(t)},50)}})}`);

export const portWorker = (phi: string) => `const PHI=${JSON.stringify(phi)},IN_PAGE=${JSON.stringify(`<script>${inPage(phi)}</script>`).replace(/<\//g, "<\\/")},STYLE=${JSON.stringify(style)};` + keyStore + relayCryptoScript + portSocketPage + String.raw`
const PORT=location.hostname.match(/^\d+/)[0],sleep=ms=>new Promise(r=>setTimeout(r,ms));
let relayKey,relaySocket,link=null,idle=0;const waits=new Map();
const over=()=>Object.assign(Error("This link has ended."),{ended:true});
/* The link: one socket to the room of this ticket, up once the relay says the Mac is in it. No Mac for 5 s: the ticket is over
   (or the Mac is away; Phi, which asks the Mac, knows). After a release the next link goes to the live slot, where the Mac is too. */
function drop(l,why){if(l.gone)return;l.gone=true;clearTimeout(l.away);if(link===l)link=null;try{l.ws.close()}catch{}l.bad(why);for(const[id,w]of waits)if(w.link===l){waits.delete(id);w.bad(why)}relayPortsDrop();if(why.ended)void tellEnded()}
function open(){const l=link={heard:Date.now()};l.up=new Promise((ok,bad)=>{l.ok=ok;l.bad=bad});l.up.catch(()=>{});
  (async()=>{const key=await keyGet();if(!key)throw over();const id=await relayIdentity(PORT+"."+key);if(l.gone)return;relayKey=id.key;
    const ws=l.ws=new WebSocket(location.origin.replace(/^http/,"ws")+"${LINK}"+id.room+"/phone");const slow=setTimeout(()=>drop(l,Error("The relay did not answer")),10000);
    ws.onclose=ws.onerror=()=>{clearTimeout(slow);drop(l,Error("The link broke"))};
    ws.onmessage=async e=>{l.heard=Date.now();if(e.data==="pong")return;try{const s=JSON.parse(e.data).signal;
      if(s==="agent-online"){clearTimeout(slow);clearTimeout(l.away);relaySocket=ws;l.ok(l);return}
      if(s){clearTimeout(slow);clearTimeout(l.away);relayPortsDrop();l.away=setTimeout(()=>drop(l,over()),5000);return}
      const m=await relayOpen(e.data);if(/^port-/.test(m.kind))return relayPortFrame(m);
      const w=waits.get(m.id);if(m.kind==="response"&&w){waits.delete(m.id);w.ok(m)}}catch{}}
  })().catch(e=>drop(l,e));return l}
const linkUp=()=>(link||open()).up;
async function relayWaitOnline(){try{await linkUp();rest();return true}catch{return false}}
/* A quiet link is closed after a minute; sockets keep it. */
function rest(){clearTimeout(idle);idle=setTimeout(()=>{if(relayPorts.size||waits.size)rest();else if(link)drop(link,Error("idle"))},60000)}
/* A device that slept may hold a socket that only looks open: one quiet for 15 s must answer a ping in 3. */
function probe(l){const t=Date.now();if(t-l.heard<15000)return;try{l.ws.send("ping")}catch{}setTimeout(()=>{if(l.heard<t)drop(l,Error("The link was dead"))},3000)}
async function once(q){const l=await linkUp();rest();const id=crypto.randomUUID(),frame=await relaySeal({kind:"file",id,...q});if(l.gone)throw Error("The link broke");
  return new Promise((ok,bad)=>{const t=setTimeout(()=>{waits.delete(id);bad(Error("The Mac did not answer"))},30000);waits.set(id,{link:l,ok:m=>{clearTimeout(t);ok(m)},bad:e=>{clearTimeout(t);bad(e)}});q.sent=true;l.ws.send(frame);probe(l)})}
/* Again after a broken link, but never something that may have been done already. */
async function ask(q){for(let n=0;;n++)try{const m=await once(q);if(m.status===403)throw over();return m.status<300?m.body:{status:m.status,error:m.error}}
  catch(e){if(e.ended||n===3||q.sent&&q.method==="POST")return{status:e.ended?403:502,ended:e.ended,error:e.message};await sleep(300*(n+1))}}
let told=0;async function tellEnded(){if(Date.now()-told<3000)return;told=Date.now();for(const c of await clients.matchAll())c.postMessage({phiEnded:1})}

addEventListener("install",()=>skipWaiting());addEventListener("activate",e=>e.waitUntil(clients.claim()));
addEventListener("message",e=>{const m=e.data||{},port=e.ports[0];
  if(m.phiKey){if(link)drop(link,Error("A new ticket"));told=0;return port.postMessage(1)}
  if(m.phiBeat){port.postMessage([...relayPorts.values()].map(p=>p.win.id));return e.waitUntil(clean())}
  if(!m.phiSocket)return;
  const win={id:m.phiSocket,page:e.source.id,closed:false};
  const s=phiPortSocket(Number(PORT),m.path,m.protocols,{open:p=>port.postMessage({open:p}),message:(b,t)=>port.postMessage({data:b,t}),close:c=>port.postMessage({close:c||1006})},win);
  port.onmessage=x=>x.data.close?s.close():s.send(x.data.data,x.data.t)});
/* Sockets of a page that is gone end; portSocketPage closes those whose window is closed. */
async function clean(){for(const p of relayPorts.values())if(!await clients.get(p.win.page))p.win.closed=true;if(relayPorts.size)relayPortTick()}

const raw=d=>Uint8Array.from(atob(d),c=>c.charCodeAt(0)),unzip=b=>new Response(b).body.pipeThrough(new DecompressionStream("gzip"));
const html=(b,status)=>new Response(b,{status,headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","content-security-policy":"frame-ancestors 'self' "+PHI}});
const word=(h,p,tell)=>html(STYLE+"<title>"+h+"</title><main><h1>"+h+"</h1><p>"+String(p).replace(/[<&]/g,"")+"</p></main>"+(tell?"<script>if(parent!==window)parent.postMessage({phiPort:'ended',whole:1},"+JSON.stringify(PHI)+")</scr"+"ipt>":""),tell?403:502);
async function answer(e){const req=e.request,u=new URL(req.url),page=req.mode==="navigate",q={path:u.pathname+u.search,method:req.method,body:req.method==="GET"||req.method==="HEAD"?"":await req.text()};
  /* Only this address itself leads to its pages: another port's page may not make this server do anything, not even unseen in
     a frame. Anyone else goes by the start page, which only Phi and this address may frame. */
  if(page&&!req.referrer.startsWith(location.origin+"/"))return req.method==="GET"?Response.redirect("${OPEN}#to="+encodeURIComponent(q.path+u.hash)):word("Not from here","Another page tried to send something to this one.");
  /* As under /pin/: a file its server marks as unchanging for a month or more crosses the link once; never a page. */
  const keep=req.method==="GET"&&!page,box=keep&&await caches.open("phi-port").catch(()=>null),had=box&&await box.match(u.href);if(had)return had;
  const r=await ask(q);
  if(r.data===undefined){if(r.ended)void tellEnded();return page?r.ended?word("Link expired",${JSON.stringify(ENDED)},1):word("This page did not open",r.error||"The Mac did not answer"):new Response(r.error||"The Mac did not answer",{status:r.status||502})}
  let bin=raw(r.data);
  if(r.more){const parts=[bin];let at=1,bad=false;await Promise.all([0,1,2].map(async()=>{while(at<r.more.n&&!bad){const i=at++,p=await ask({...q,piece:{id:r.more.id,i}});if(p.data===undefined)bad=true;else parts[i]=raw(p.data)}}));if(bad)return new Response("The Mac stopped answering",{status:502});bin=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let to=0;for(const p of parts){bin.set(p,to);to+=p.length}}
  const out=r.enc==="gzip"?unzip(bin):bin;
  if(page&&/text\/html/.test(r.type||"")){const text=await new Response(out).text();return html(/<head[^>]*>/i.test(text)?text.replace(/<head[^>]*>/i,h=>h+IN_PAGE):IN_PAGE+text,r.status)}
  const res=new Response([204,205,304].includes(r.status)?null:out,{status:r.status,headers:{"content-type":r.type||"application/octet-stream","cache-control":"no-store","content-security-policy":"frame-ancestors 'self' "+PHI}});
  if(box&&r.status===200&&(/immutable/.test(r.cache||"")||Number(/max-age=(\d+)/.exec(r.cache||"")?.[1])>=2592000)){const copy=res.clone();e.waitUntil(box.put(u.href,copy).then(async()=>{const all=await box.keys();for(const old of all.slice(0,Math.max(0,all.length-300)))await box.delete(old)}).catch(()=>{}))}
  return res}
addEventListener("fetch",e=>{const u=new URL(e.request.url);if(u.origin===location.origin&&!u.pathname.startsWith("/.phi/"))e.respondWith(answer(e))});
`;
