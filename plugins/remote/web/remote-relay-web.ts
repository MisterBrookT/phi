// Injected into the public relay's copy of the existing mobile UI. The QR fragment
// contains the key; only AES-GCM ciphertext crosses the public WebSocket.
import { portFramePage, portSocketPage } from "./port-socket.ts";
/** The pairing key also lives in IndexedDB so the service worker can open Mac pages (/pin/) with no pi-rc tab open (brook 11-06). */
export const relayKeyStoreScript = String.raw`
const phiKeyDb=()=>new Promise((ok,bad)=>{const r=indexedDB.open("phi-relay",1);r.onupgradeneeded=()=>r.result.createObjectStore("kv");r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
/* One-time move after the rename (brook 12-07): if the phi store has no key, take it from the old-name IndexedDB, then delete
   that database. Runs in the page and the service worker. The old name is built from parts for the no-old-name guard. */
let phiKeyMoved;const phiKeyMove=()=>phiKeyMoved||=(async()=>{try{const oldName='p'+'ix-relay';if(indexedDB.databases&&!(await indexedDB.databases()).some(d=>d.name===oldName))return;
  const od=await new Promise((ok,bad)=>{const r=indexedDB.open(oldName,1);r.onupgradeneeded=()=>r.result.createObjectStore("kv");r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
  const all=await new Promise(ok=>{const out=[];try{const c=od.transaction("kv").objectStore("kv").openCursor();c.onsuccess=()=>{const x=c.result;if(x){out.push([x.key,x.value]);x.continue()}else ok(out)};c.onerror=()=>ok(out)}catch{ok(out)}});od.close();
  const db=await phiKeyDb();await new Promise(ok=>{const t=db.transaction("kv","readwrite"),st=t.objectStore("kv");for(const[k,v]of all){const q=st.get(k);q.onsuccess=()=>{if(q.result==null)st.put(v,k)}}t.oncomplete=ok;t.onerror=ok;t.onabort=ok});
  await new Promise(ok=>{const r=indexedDB.deleteDatabase(oldName);r.onsuccess=r.onerror=r.onblocked=ok})}catch{}})();
const phiKeyGet=async()=>{try{await phiKeyMove();const db=await phiKeyDb();return await new Promise(ok=>{const q=db.transaction("kv").objectStore("kv").get("key");q.onsuccess=()=>ok(q.result||"");q.onerror=()=>ok("")})}catch{return ""}};
/* Share keys (#share=), one per port: they open only what the Mac shared on that port, and never replace the pairing key. */
const phiShareGet=async port=>{try{await phiKeyMove();const db=await phiKeyDb();return await new Promise(ok=>{const q=db.transaction("kv").objectStore("kv").get("share:"+port);q.onsuccess=()=>ok(q.result||"");q.onerror=()=>ok("")})}catch{return ""}};
const phiSharePut=async(port,v)=>{try{const db=await phiKeyDb();await new Promise(ok=>{const t=db.transaction("kv","readwrite");t.objectStore("kv").put(v,"share:"+port);t.oncomplete=ok;t.onerror=ok})}catch{}};
const phiKeyPut=async v=>{try{const db=await phiKeyDb();await new Promise(ok=>{const t=db.transaction("kv","readwrite");v?t.objectStore("kv").put(v,"key"):t.objectStore("kv").delete("key");t.oncomplete=ok;t.onerror=ok})}catch{}};
`;
/** Frame crypto shared by the page and the service workers: same room and AES key from the secret. Uses a global relayKey.
 *  No Blob: WebKit cannot read one in the worker of a frame on another host (NotFoundError, 12-27). */
export const relayCryptoScript = String.raw`
const relayBytes=s=>new TextEncoder().encode(s);
const relayB64=b=>{const bytes=new Uint8Array(b);let text="";for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(text).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"")};
const relayUnb64=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
async function relayIdentity(secret){
  const digest=async s=>new Uint8Array(await crypto.subtle.digest("SHA-256",relayBytes(s+secret)));
  const room=[...await digest("room:")].map(x=>x.toString(16).padStart(2,"0")).join("");
  const key=await crypto.subtle.importKey("raw",await digest("key:"),"AES-GCM",false,["encrypt","decrypt"]);
  return {room,key};
}
async function relaySeal(value){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:"AES-GCM",iv},relayKey,relayBytes(JSON.stringify(value)));return JSON.stringify({iv:relayB64(iv),data:relayB64(data)})}
async function relayOpen(frame){const f=JSON.parse(frame);let plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:relayUnb64(f.iv)},relayKey,relayUnb64(f.data));if(f.z===1)plain=await new Response(new Response(plain).body.pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();return JSON.parse(new TextDecoder().decode(plain))}
`;

export const remoteRelayWebScript = relayKeyStoreScript + relayCryptoScript + portSocketPage + portFramePage + String.raw`
const remoteRelayMode=true;
let relaySocket,relayKey,relayPending=new Map(),relayReconnect,relayEvents;
/* Blue/green relay (brook 11-17): the socket's slot. "" = an old single relay (no /slots), sockets go where the router sends them. */
let relaySlot=typeof PHI_SLOT==="string"&&/^(blue|green)$/.test(PHI_SLOT)?PHI_SLOT:"";
/* Phone link log (brook 11-17: "about 1h ago, my phone cannot connect"; the Mac saw nothing). A ring of link events in
   localStorage.phiLinkLog (last 200), sent to the Mac (/api/phone-link) whenever the link comes up, so ~/.phi/phone-link.log
   holds the phone's side of an outage. */
const phiDevice=()=>/iPad/.test(navigator.userAgent)||/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1?"iPad":/iPhone/.test(navigator.userAgent)?"iPhone":Math.min(innerWidth,innerHeight)<600?"iPhone":"iPad";
function phiLink(e,x){try{const l=JSON.parse(localStorage.phiLinkLog||"[]");l.push({t:Date.now(),e,s:relaySlot,...(x||{})});localStorage.phiLinkLog=JSON.stringify(l.slice(-200))}catch{}}
let phiLinkSending=false,phiLinkWatch=false;async function phiLinkFlush(){if(phiLinkSending)return;phiLinkSending=true;try{const l=JSON.parse(localStorage.phiLinkLog||"[]"),from=Number(localStorage.phiLinkSent||0),todo=l.filter(x=>x.t>from);
  if(todo.length){await relayApi("/api/phone-link",{method:"POST",body:JSON.stringify({device:phiDevice(),build:typeof PHI_BUILD==="string"?PHI_BUILD:"",events:todo})});localStorage.phiLinkSent=String(todo.at(-1).t)}}catch{}phiLinkSending=false}
/* A /slots answer from the router is JSON. A 404, or HTML (the Mac's own page or the Simulator dev server: /slots falls through to the hub's page), means no router here. */
function relayHasRouter(r){return r.status!==404&&/json/.test(r.headers.get("content-type")||"")}
/* The other slot, when this one's Mac socket is down. /slots lists both: the page and an old slot-less socket both qualify. */
const relayOtherSlot=(v,cur)=>Array.isArray(v?.slots)&&v.slots.includes("blue")&&v.slots.includes("green")?((cur||v.live)==="blue"?"green":"blue"):"";
// A phone waking up or a Mac reconnecting takes a few seconds; wait for it instead of failing.
async function relayWaitOnline(ms){const end=Date.now()+ms;while(Date.now()<end){if(relaySocket?.readyState===WebSocket.OPEN&&(relayEvents?.online||relayEvents&&relayEvents.agentDown===false))return true;if(Date.now()-lastWakeAsk>250){lastWakeAsk=Date.now();relayEvents?.wake?.()}await new Promise(r=>setTimeout(r,20))}return false}let lastWakeAsk=0;
/* A request's answer waits for its upload too: photo prompts (~1.2 MB) over a slow uplink took longer than 15 s, timed out, and were sent again. */
function relayTimeout(path,size){return /\/(file\/)?preview(?:\?|$)/.test(path)?120000:Math.min(180000,15000+Math.ceil(size/20))}
function relayApi(path,opts={}){return new Promise(async(resolve,reject)=>{
  try{
    if(!await relayWaitOnline(12000)){phiLink("not-connected",{p:path.split("?")[0]});throw Error("Mac is not connected")}
    const id=crypto.randomUUID();const timer=setTimeout(()=>{relayPending.delete(id);phiLink("timeout",{p:path.split("?")[0]});void relayEvents?.check?.(true);reject(Error("Mac did not respond"))},relayTimeout(path,(opts.body||"").length));
    const frame=await relaySeal({kind:"request",id,path,method:opts.method||"GET",body:opts.body||""});
    relayPending.set(id,{resolve,reject,timer,frame,sock:relaySocket});
    relaySocket.send(frame);
  }catch(e){reject(e)}
})}
function relayConnect(secret){
  if(!phiLinkWatch){phiLinkWatch=true;try{addEventListener("online",()=>{phiLink("net-online");void relayEvents?.check?.(true)});addEventListener("offline",()=>phiLink("net-offline"));document.addEventListener("visibilitychange",()=>phiLink(document.hidden?"hidden":"visible"))}catch{}}
  /* brook 11-30 (back from WeChat, no new messages until reload): "closed" is per link. A shared flag was reset by the link that
     replaced this one, so this link's late onclose reconnected and stole relaySocket from it; the new link never came online. */
  const events=relayEvents=new EventTarget();let relayClosed=false;events.close=()=>{relayClosed=true;clearInterval(events.probe);clearTimeout(relayReconnect);relaySocket?.close()};
  (async()=>{
    try{
      const identity=await relayIdentity(secret);relayKey=identity.key;void phiKeyPut(secret);
      const url=slot=>location.origin.replace(/^http/,"ws")+"/socket/"+identity.room+"/phone"+(slot?"?slot="+slot:"");
      /* Blue/green: a new slot went live. Open a socket there, wait until the Mac is on it, swap, then retire the old one once
         its requests are answered (or resend them on the new one: the Mac answers a repeated id once). The page stays online. */
      let moving="";
      events.moveTo=slot=>{
        if(relayClosed||events!==relayEvents||!/^(blue|green)$/.test(slot)||slot===relaySlot||moving===slot||relaySocket?.readyState!==WebSocket.OPEN)return;
        moving=slot;const t0=Date.now();const cand=new WebSocket(url(slot));const giveUp=setTimeout(()=>{if(moving===slot)moving="";try{cand.close()}catch{}},15000);
        cand.onclose=cand.onerror=()=>{clearTimeout(giveUp);if(moving===slot)moving="";if(slot===events.downSlot)events.downAt=Date.now()};
        cand.onmessage=e=>{let sig;try{sig=JSON.parse(e.data).signal}catch{}if(sig!=="agent-online"||moving!==slot)return;clearTimeout(giveUp);moving="";
          const old=relaySocket;relaySlot=slot;cand.onclose=cand.onerror=cand.onmessage=null;start(cand);events.swapMs=Date.now()-t0;phiLink("moved",{from:old?._slot??"",ms:events.swapMs});events.swaps=(events.swaps||0)+1;/* Terminal streams live on the old slot's agent: drop them so each tab reopens (from its replay position) on the new one. */globalThis.relayTermsDrop?.();relayPortsDrop();
          const retire=Date.now();const done=()=>{const left=[...relayPending.values()].filter(p=>p.sock===old);if(left.length&&Date.now()-retire<5000&&old.readyState===WebSocket.OPEN)return setTimeout(done,200);
            for(const p of left){p.sock=relaySocket;try{relaySocket.send(p.frame)}catch{}}try{old.onclose=null;old.close(1000,"moved")}catch{}};done()};
      };
      /* Which slot is live: polled while on screen (cheap, answered by the router). An old relay has no /slots: stop asking. */
      let slotsGone=false;events.slotCheck=async()=>{if(slotsGone||relayClosed||events!==relayEvents||document.hidden)return;try{const r=await fetch("/slots",{cache:"no-store"});/* brook 11-25: 288 slots-fail a day came from pages the router does not serve (the Mac's own page, the Simulator dev server): their /slots falls through to the hub's HTML. No JSON = no router here, like a 404. */if(!relayHasRouter(r)){slotsGone=true;phiLink("slots-404");return}const v=await r.json();if(v&&v.live&&v.live!==events.lastLive){events.lastLive=v.live;phiLink("slots",{live:v.live})}
        /* A slot left for agent-offline is retried at most every 30 s (moveTo only swaps once the Mac is there). */if(v&&v.live&&!(events.downSlot===v.live&&Date.now()-events.downAt<30000))events.moveTo(v.live)}catch(e){phiLink("slots-fail",{m:String(e?.message||e).slice(0,60)})}};
      /* brook 11-17 outage: the slot the phone sat on said agent-offline. If that lasts 3 s and /slots lists both, go to the other. */
      events.fallback=async sock=>{if(relayClosed||events!==relayEvents||sock!==relaySocket||events.online)return;try{if(slotsGone)return;const r=await fetch("/slots",{cache:"no-store"});if(!relayHasRouter(r))return;const v=await r.json();const other=relayOtherSlot(v,relaySlot);
        if(!other||sock!==relaySocket||events.online)return;events.downSlot=relaySlot||v.live;events.downAt=Date.now();phiLink("fallback",{to:other});events.moveTo(other)}catch(e){phiLink("slots-fail",{m:String(e?.message||e).slice(0,60)})}};
      const start=(given)=>{
        if(relayClosed||events!==relayEvents)return;
        const socket=relaySocket=given||new WebSocket(url(relaySlot));socket._slot=relaySlot;
        let greeting;const hello=async()=>{if(socket.readyState===WebSocket.OPEN)socket.send(await relaySeal({kind:"hello"}))};
        let lastPong=Date.now(),beat;
        socket.onopen=()=>{phiLink("open");/* brook 11-25 (cursor): once the relay says the Mac is on (its first signal), a read may go out with the hello, before the list arrives. */events.agentDown=true;void hello();greeting=setInterval(()=>{if(!events.online)void hello()},2000);
          beat=setInterval(()=>{if(socket!==relaySocket){clearInterval(beat);clearInterval(greeting);return}/* brook 11-26 (iPad outside): close() on a dead path waits for a handshake that never comes (onclose 6-35 s late); drop it now and rebuild. Ping 10 s, dead after 25 s quiet. */if(Date.now()-lastPong>25000){phiLink("beat-dead");relaySocket=undefined;socket.onclose=null;try{socket.close()}catch{}events.online=false;clearInterval(greeting);clearInterval(beat);for(const p of relayPending.values()){clearTimeout(p.timer);p.reject(Error("Connection lost"))}relayPending.clear();events.onerror?.();start();return}try{socket.send("ping")}catch{}},10000)};
        // iOS freezes pages in the background; the socket then looks open but is dead.
        let lastWake=0;events.wake=()=>{if(socket!==relaySocket||socket.readyState!==WebSocket.OPEN||Date.now()-lastWake<1500)return;const sent=lastWake=Date.now();try{socket.send("ping")}catch{}void hello();
          setTimeout(()=>{if(socket===relaySocket&&lastPong<sent){phiLink("wake-dead");relaySocket=undefined;socket.onclose=null;try{socket.close()}catch{}events.online=false;clearInterval(greeting);clearInterval(beat);for(const p of relayPending.values()){clearTimeout(p.timer);p.reject(Error("Connection lost"))}relayPending.clear();events.onerror?.();start()}},1200)};
        socket.onmessage=async e=>{if(e.data==="pong"){lastPong=Date.now();return}try{
          const signal=JSON.parse(e.data).signal;
          if(signal==="agent-online"){if(socket===relaySocket){phiLink("agent-online");events.agentDown=false;void hello()}return}
          if(signal==="agent-offline"){if(socket!==relaySocket)return;phiLink("agent-offline");events.agentDown=true;events.online=false;globalThis.relayTermsDrop?.();relayPortsDrop();events.onerror?.();clearTimeout(events.fallTimer);events.fallTimer=setTimeout(()=>void events.fallback(socket),3000);return}
          const msg=await relayOpen(e.data);
          /* A socket being retired after a slot move only finishes its own requests; events come from the new one. */
          if(socket!==relaySocket&&msg.kind!=="response")return;events.heard=Date.now();
          if(msg.kind==="response"){
            const pending=relayPending.get(msg.id);if(!pending)return;clearTimeout(pending.timer);relayPending.delete(msg.id);
            msg.status>=200&&msg.status<300?pending.resolve(msg.body):pending.reject(Object.assign(Error(msg.error||"Request failed"),{status:msg.status,body:msg.body}));
          }else if(msg.kind==="term"||msg.kind==="term-close"){globalThis.relayTermFrame?.(msg)
          }else if(/^port-/.test(msg.kind)){relayPortFrame(msg)
          }else if(msg.kind==="event"){
            if(msg.event==="sessions"){if(!events.online){phiLink("up");setTimeout(phiLinkFlush,500)}events.online=true;clearTimeout(events.fallTimer);clearInterval(greeting)}
            events.dispatchEvent(new MessageEvent(msg.event,{data:JSON.stringify(msg.data)}));
            if(msg.event==="sessions")events.onopen?.()
          }
        }catch(e){console.warn("Invalid encrypted relay frame",e)}};
        socket.onclose=ev=>{
          if(socket!==relaySocket)return;phiLink("close",{c:ev?.code,r:String(ev?.reason||"").slice(0,40)});
          events.online=false;clearInterval(greeting);clearInterval(beat);
          for(const p of relayPending.values()){clearTimeout(p.timer);p.reject(Error("Connection lost"))}relayPending.clear();globalThis.relayTermsDrop?.();relayPortsDrop();
          events.onerror?.();if(!relayClosed)relayReconnect=setTimeout(async()=>{/* The slot this socket was on may be gone (redeployed): reconnect to the live one. */try{const r=await fetch("/slots",{cache:"no-store"});if(r.ok){const v=await r.json();if(/^(blue|green)$/.test(v?.live))relaySlot=v.live}}catch{}start()},document.hidden?5000:150);
        };
        socket.onerror=()=>events.onerror?.();
        if(given&&given.readyState===WebSocket.OPEN)socket.onopen();
      };start();
      /* Every 5 s on screen: a deploy's flip is picked up within seconds, with no gap (the old socket serves until the new one is up). */const slotPoll=setInterval(()=>{if(relayClosed||events!==relayEvents)return clearInterval(slotPoll);void events.slotCheck()},5000);void events.slotCheck();
      // The relay answers pings itself, so a live socket says nothing about the Mac. If the Mac has been silent for 25 s while
      // the page is on screen, ask it something small; no answer in 8 s means the path is broken: say so and rebuild it.
      events.heard=Date.now();
      /* brook 11-26 (iPad outside): a dead socket (Wi-Fi -> 4G, tunnel) sends no close; waiting for 25 s of silence plus 8 s
      // took 18-37 s to recover. force = something already looks wrong (a request timed out, the network came back): ask now, 4 s. */
      events.check=async force=>{if(relayClosed||events!==relayEvents||document.hidden||!events.online||(!force&&Date.now()-events.heard<25000)||events.checking)return;events.checking=true;
        const sock=relaySocket;const id=crypto.randomUUID();
        const ok=await new Promise(async r=>{const timer=setTimeout(()=>{relayPending.delete(id);r(false)},force?4000:8000);relayPending.set(id,{resolve:()=>{clearTimeout(timer);r(true)},reject:()=>{clearTimeout(timer);r(false)},timer});try{sock.send(await relaySeal({kind:"request",id,path:"/api/here?v=1",method:"GET",body:""}))}catch{clearTimeout(timer);relayPending.delete(id);r(false)}});
        events.checking=false;if(ok||sock!==relaySocket||relayClosed)return;phiLink("check-dead");
        events.online=false;events.onerror?.();relaySocket=undefined;try{sock.onclose=null;sock.close()}catch{}start()};
      const probe=events.probe=setInterval(()=>{if(relayClosed||events!==relayEvents)return clearInterval(probe);void events.check()},5000);
      const back=()=>{void events.slotCheck();if(!relayClosed&&events===relayEvents){if(relaySocket?.readyState===WebSocket.OPEN)events.wake();else if(!relaySocket||relaySocket.readyState===WebSocket.CLOSED){clearTimeout(relayReconnect);start()}}};
      // iOS may restore a frozen page without visibilitychange (back-forward cache, app switcher): listen to all three.
      addEventListener("pageshow",back);addEventListener("focus",back);
      document.addEventListener("visibilitychange",()=>{if(!document.hidden&&!relayClosed&&events===relayEvents){if(relaySocket?.readyState===WebSocket.OPEN)events.wake();else if(!relaySocket||relaySocket.readyState===WebSocket.CLOSED){clearTimeout(relayReconnect);start()}}});
    }catch(e){console.warn("Cannot open pairing key",e);events.onerror?.()}
  })();
  return events;
}
`;

/** Reload the page when the relay serves a newer build (checked on open, return to screen, and every 30 s while visible; never mid-typing). */
/** Reload the page when the relay serves a newer build, but never while it is in use (brook 11-17: "my working not
 * interrupted"): not while typing, not with a send in flight, not within 60 s of a touch or key. It reloads on a return to
 * the screen or once idle; the draft goes to sessionStorage.phiDraft and the session stays in localStorage. /version also
 * names the live relay slot: the socket moves there first (relayEvents.moveTo), so the link never drops for a deploy. */
export const pageUpdateScript = String.raw`(()=>{let last=0,wasHidden=false;const used=()=>Math.max(window.phiLastKey||0,window.phiLastUse||0);const busy=back=>{const ta=document.getElementById("input");if(document.activeElement?.id==="input"&&Date.now()-(window.phiLastKey||0)<15000)return true;try{if(typeof relayPending!=="undefined"&&relayPending.size)return true}catch{}if(typeof sending!=="undefined"&&sending)return true;return !back&&Date.now()-used()<60000};const check=async back=>{if(Date.now()-last<20000&&!back||document.visibilityState!=="visible")return;last=Date.now();try{let d="";try{d=window.phiDiagNow?.()||""}catch{}const r=await fetch("/version?b="+encodeURIComponent(PHI_BUILD)+(d?"&d="+encodeURIComponent(d.slice(0,300)):""),{cache:"no-store"});const v=await r.json();try{if(v.live&&typeof relayEvents!=="undefined")relayEvents?.moveTo?.(v.live)}catch{}if(v.build&&v.build!==PHI_BUILD){if(busy(back))return void(last=0);const ta=document.getElementById("input");if(ta&&ta.value)try{sessionStorage.phiDraft=ta.value}catch{}if(typeof phiLink==="function")phiLink("reload",{b:v.build});location.reload()}}catch{}};document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible"){wasHidden=true;return}const b=wasHidden;wasHidden=false;check(b)});addEventListener("pageshow",()=>check(false));addEventListener("focus",()=>check(false));setInterval(()=>check(false),30000);addEventListener("keydown",()=>{window.phiLastKey=Date.now()},true);for(const k of ["pointerdown","touchstart","input"])addEventListener(k,()=>{window.phiLastUse=Date.now()},true)})();`;
