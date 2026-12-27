import { pageRoutes } from "../api/session-routes.ts";
import { relayCryptoScript, relayKeyStoreScript } from "./remote-relay-web.ts";
import { portSocketShim } from "./port-socket.ts";
import { previewWorker } from "./features/files/preview-sw.ts";
const relayKeyStoreScriptText = () => relayKeyStoreScript.replace(/<\/script/gi, "<\\/script");
/** Mac-local pages in the side pane (brook 11-05): /pin/<port>/<path> and every request a page under it makes go to the
 * Mac's 127.0.0.1:<port> through the open Phi page's encrypted link (api /api/pin-proxy). Nothing leaves the relay unsealed. */
/** Shown for /pin/<port>/... when the service worker cannot carry the page yet: on a first direct visit (served by the relay)
 *  or with no pi-rc tab open (served by the worker). Installs the worker, offers to open pi-rc, and reloads once a pi-rc tab is up. */
export const pinSigninHtml = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>phi</title>
<style>body{font:16px/1.5 -apple-system,system-ui,sans-serif;background:#faf8f3;color:#2b2925;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box;text-align:center}main{width:min(100%,360px)}a,button{color:inherit;font:inherit;font-weight:600;background:none;border:0;display:inline-block;padding:12px 8px;min-height:44px;box-sizing:border-box;cursor:pointer}p{color:#77726a;margin:4px 0}input{width:100%;box-sizing:border-box;font:inherit;padding:10px 12px;border:1px solid #ddd8cc;border-radius:10px;background:#f2efe7;margin-top:12px}</style>
<main><h1 style="font-size:22px;margin:0 0 8px">Opening this page</h1><p id=s>This Mac page reaches you through pi-rc.</p>
<form id=f hidden><input id=k placeholder="Pairing link" autocomplete=off><button>Connect</button></form><a id=o href="/" target=pi-rc>Open pi-rc</a></main>
<script>${relayKeyStoreScriptText()}
(async()=>{const s=document.getElementById("s"),f=document.getElementById("f");if(!navigator.serviceWorker){s.textContent="This browser cannot show Mac pages.";return}
const keyOf=v=>{v=String(v||"").trim();try{v=new URLSearchParams(new URL(v).hash.slice(1)).get("key")||""}catch{}return /^[A-Za-z0-9_-]{32,128}$/.test(v)?v:""};
const go=()=>{sessionStorage.phiPinTry=String(Date.now());location.reload()};
/* A pairing link's key in this URL (#key=...) pairs this browser, like the pi-rc page; it is removed from the address at once. */
const hp=new URLSearchParams(location.hash.slice(1)),h=hp.get("key"),sh=hp.get("share"),port=location.pathname.split("/")[2]||"";
if(h||sh){history.replaceState(null,"",location.pathname+location.search);if(keyOf(h))await phiKeyPut(keyOf(h));if(keyOf(sh)&&port)await phiSharePut(port,keyOf(sh))}
const reg=await navigator.serviceWorker.register("/sw.js",{scope:"/"});await navigator.serviceWorker.ready;
const host=()=>new Promise(r=>{const w=reg.active;if(!w)return r(false);const c=new MessageChannel();c.port1.onmessage=m=>r(!!m.data);setTimeout(()=>r(false),2000);w.postMessage({phiPinHost:1,port},[c.port2])});
f.onsubmit=async e=>{e.preventDefault();const k=keyOf(document.getElementById("k").value);if(!k){s.textContent="That is not a phi pairing link.";return}await phiKeyPut(k);go()};
if(await host()){if(Date.now()-Number(sessionStorage.phiPinTry||0)>8000)return go();s.textContent="The Mac did not answer. Check that phi is running on the Mac, or paste a new pairing link.";f.hidden=false;return}
s.textContent="Paste the pairing link from /rc pair once, or open pi-rc in this browser.";f.hidden=false;
const t=setInterval(async()=>{if(await host()){clearInterval(t);go()}},1500)})()</script>`;
const pinProxyWorker = `const PIN_SOCKET=${JSON.stringify(portSocketShim)};const PIN_SIGNIN=${JSON.stringify(pinSigninHtml)}, PIN_PROXY=${JSON.stringify(pageRoutes.postPinProxy)};\n` + relayKeyStoreScript + relayCryptoScript + String.raw`
const pinRe=/^\/pin\/(\d{2,5})(\/.*)?$/;
/* Decide synchronously, and only take pin requests: everything else must stay a plain network request (no respondWith). */
const pinClients=new Map();
function pinTarget(e){const u=new URL(e.request.url);if(u.origin!==location.origin)return null;const m=u.pathname.match(pinRe);
  if(m){if(e.resultingClientId)pinClients.set(e.resultingClientId,m[1]);return{port:m[1],path:(m[2]||"/")+u.search}}
  /* The worker may have restarted and lost the map: the page under /pin/<port>/ is also the referrer. */let port=e.clientId&&pinClients.get(e.clientId);if(!port&&e.request.referrer){try{const r=new URL(e.request.referrer);if(r.origin===location.origin)port=r.pathname.match(pinRe)?.[1]}catch{}}return port&&e.request.mode!=="navigate"?{port,path:u.pathname+u.search}:null}
async function pinAsk(t,req,piece){const all=await self.clients.matchAll({type:"window"});const top=all.filter(c=>!pinRe.test(new URL(c.url).pathname));
  const body=piece||req.method==="GET"||req.method==="HEAD"?"":await req.text();
  for(const c of top){const r=await new Promise(res=>{const ch=new MessageChannel();const timer=setTimeout(()=>res(null),30000);ch.port1.onmessage=m=>{clearTimeout(timer);res(m.data)};c.postMessage({phiPin:{port:t.port,path:t.path,method:req.method,body,gz:1,pieces:1,piece}},[ch.port2])});if(r)return r}
  /* No pi-rc tab: use the pairing key this browser stored (IndexedDB) and open our own encrypted link to the Mac. */
  const own=await pinViaRelay({port:t.port,path:t.path,method:req.method,body,gz:1,pieces:1,piece}).catch(()=>null);if(own)return own;
  return {status:503,type:"text/plain",error:"Open pi-rc to show this page"}}
/* The worker's own relay link: same room and AES key as pi-rc (relayCryptoScript), one socket reused while pages load. */
let pinSock=null,pinIdle=0;const pinWait=new Map();let relayKey;
async function pinLink(port){const secret=await phiKeyGet()||await phiShareGet(port);if(!secret)return null;
  if(pinSock&&pinSock.secret===secret&&pinSock.ws.readyState<2)return pinSock;
  const id=await relayIdentity(secret);relayKey=id.key;
  const ws=new WebSocket(location.origin.replace(/^http/,"ws")+"/socket/"+id.room+"/phone");const link=pinSock={ws,secret,open:new Promise((ok,bad)=>{ws.onopen=ok;ws.onerror=bad;setTimeout(()=>bad(Error("relay")),8000)})};
  ws.onmessage=async e=>{if(e.data==="pong")return;try{if(JSON.parse(e.data).signal)return;relayKey=id.key;const m=await relayOpen(e.data);if(m.kind!=="response")return;const w=pinWait.get(m.id);if(!w)return;pinWait.delete(m.id);w(m)}catch{}};
  ws.onclose=()=>{if(pinSock===link)pinSock=null};
  await link.open;return link}
async function pinViaRelay(q){const link=await pinLink(q.port);if(!link)return null;clearTimeout(pinIdle);
  const id=crypto.randomUUID();relayKey=(await relayIdentity(link.secret)).key;
  const m=await new Promise(async res=>{const timer=setTimeout(()=>{pinWait.delete(id);res(null)},20000);pinWait.set(id,x=>{clearTimeout(timer);res(x)});
    link.ws.send(await relaySeal({kind:"request",id,path:PIN_PROXY[1],method:PIN_PROXY[0],body:JSON.stringify(q)}))});
  pinIdle=setTimeout(()=>{try{link.ws.close()}catch{}},60000);
  if(!m)return {status:504,type:"text/plain",error:"Mac did not answer"};
  return m.status>=200&&m.status<300?m.body:{status:m.status,error:m.error||"Request failed"}}
/* Pin pages ask whether a pi-rc tab is open to carry their requests. */
self.addEventListener("message",e=>{if(e.data?.phiPinHost&&e.ports[0])Promise.all([self.clients.matchAll({type:"window"}),phiKeyGet(),phiShareGet(e.data.port)]).then(([all,k,sk])=>e.ports[0].postMessage(!!k||!!sk||all.some(c=>!pinRe.test(new URL(c.url).pathname))))});
self.addEventListener("fetch",e=>{const t=pinTarget(e);if(!t)return;e.respondWith((async()=>{
  /* A file its server marks as unchanging for a month or more (VS Code's own, 14 MB) crosses the link once; then this device
     keeps it. Never a page, and nothing else (brook 11-06: an old Exp 112 was shown). */
  const keepAs=location.origin+"/pin/"+t.port+t.path,get=e.request.method==="GET"&&e.request.mode!=="navigate",kept=get&&await caches.open("phi-pin").then(c=>c.match(keepAs)).catch(()=>null);if(kept)return kept;
  const r=await pinAsk(t,e.request);
  /* A page opened with no pi-rc tab gets the sign-in page (opens pi-rc, reloads when it is up), not a bare 503. */
  if(r.status===403&&e.request.mode==="navigate"){const gone=/^link expired/.test(String(r.error||"")),head=gone?"Link expired":"Not shared";return new Response('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>'+head+'</title><body style="font:16px/1.5 -apple-system,system-ui,sans-serif;background:#faf8f3;color:#2b2925;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center"><main><h1 style="font-size:22px;margin:0 0 8px">'+head+'</h1><p style="color:#77726a">'+(gone?"A session posted this Mac page more than a day ago. Ask it for the link again, or pin the page.":String(r.error||"This link does not open this page.").replace(/[<&]/g,""))+'</p></main>',{status:403,headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}})}
  if(r.status===503&&e.request.mode==="navigate")return new Response(PIN_SIGNIN,{status:503,headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}});
  if(r.status&&r.data!==undefined){const raw=d=>Uint8Array.from(atob(d),ch=>ch.charCodeAt(0));let bin=raw(r.data);
    if(r.more){const parts=[bin];let at=1,bad=false;await Promise.all([0,1,2].map(async()=>{while(at<r.more.n&&!bad){const i=at++,p=await pinAsk(t,e.request,{id:r.more.id,i});if(p.data===undefined)bad=true;else parts[i]=raw(p.data)}}));if(bad)return new Response("The Mac stopped answering",{status:502});bin=new Uint8Array(await new Blob(parts).arrayBuffer())}
    if(e.request.mode==="navigate"&&/text\/html/.test(r.type||"")){let html=await new Response(r.enc==="gzip"?new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip")):bin).text();const tag="<script>"+PIN_SOCKET+"</scr"+"ipt>";html=/<head[^>]*>/i.test(html)?html.replace(/<head[^>]*>/i,h=>h+tag):tag+html;return new Response(html,{status:r.status,headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}})}const out=r.enc==="gzip"?new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip")):bin;const res=new Response(r.status===204||r.status===304?null:out,{status:r.status,headers:{"content-type":r.type||"application/octet-stream","cache-control":"no-store"}});
    if(get&&r.status===200&&(/immutable/.test(r.cache||"")||Number(/max-age=(\d+)/.exec(r.cache||"")?.[1])>=2592000)){const copy=res.clone();e.waitUntil(caches.open("phi-pin").then(async c=>{await c.put(keepAs,copy);const all=await c.keys();for(const old of all.slice(0,Math.max(0,all.length-300)))await c.delete(old)}).catch(()=>{}))}
    return res}
  return new Response(r.error||"Mac did not answer",{status:r.status||502,headers:{"content-type":"text/plain; charset=utf-8"}})})())});
`;

/** Served at /sw.js on the hub and the relay. Shows the notification and opens the session on tap. */
export const remoteServiceWorker = pinProxyWorker + previewWorker + String.raw`
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("push",e=>{let m={};try{m=e.data.json()}catch{m={title:"Pi",body:e.data?e.data.text():""}}
  e.waitUntil(self.registration.showNotification(m.title||"Pi",{body:m.body||"",tag:m.tag||m.session||"phi",data:{session:m.session||"",view:m.view||""},icon:"/icon.svg",badge:"/icon.svg"}))});
self.addEventListener("notificationclick",e=>{e.notification.close();const session=e.notification.data?.session||"",view=e.notification.data?.view||"";
  e.waitUntil((async()=>{const all=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    for(const c of all){c.postMessage(view?{phiOpenView:view}:{phiOpenSession:session});if("focus" in c)return c.focus()}
    return self.clients.openWindow("/"+(view?"?view="+encodeURIComponent(view):session?"?session="+encodeURIComponent(session):""))})())});
`;
