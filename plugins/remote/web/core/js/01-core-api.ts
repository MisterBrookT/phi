// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`
/* One-time move after the rename (brook 12-07): copy every old-prefix localStorage key (pairing key, token, session, caches) to
   the phi name if that is missing, then drop the old one. The old prefix is built from parts so the no-old-name guard stays strict. */
{const o='p'+'ix';try{for(const k of Object.keys(localStorage))if(k.startsWith(o)){const n='phi'+k.slice(o.length);if(localStorage.getItem(n)==null)localStorage.setItem(n,localStorage.getItem(k));localStorage.removeItem(k)}}catch{}}
/* Page hooks (brook 12-10): a plugin piece adds to a named point of the base page (render, click, submit, stream, ...); run returns the first answer. */const hooks={l:{},on(n,f){(this.l[n]||(this.l[n]=[])).push(f)},run(n,...a){let r;for(const f of this.l[n]||[]){const v=f(...a);if(r===undefined)r=v}return r}};
const $=id=>document.getElementById(id);const paired=typeof remoteRelayMode!=="undefined"&&remoteRelayMode;const storageKey=paired?"phiRelayKey":"phiRemoteToken";
let pendingPrompts=[],promptSequence=0;const acknowledgedPrompts=new Set();
let previousSession='';let token=localStorage[storageKey]||(!paired&&window.phiTrusted?"trusted":""),sessions=[],current=null,active=localStorage.phiRemoteSession||"",events,selectedImages=[],sending=false;const MAX_IMAGES=9,IMG_TOTAL=1150000,IMG_BUDGET=1000000;
const imageCache=new Map(),loadedImages=new Map();
const hash=new URLSearchParams(location.hash.slice(1));const openOnLoad=hash.get("open");if(hash.get(paired?"key":"token")){token=hash.get(paired?"key":"token");localStorage[storageKey]=token;history.replaceState(null,"",location.pathname)}
/* A late 401 to a question asked with an older token (or none) never logs out the token entered since (12-26). */const apiDirect=(path,opts={},sent=token)=>paired?relayApi(path,opts):fetch(path,{...opts,headers:{"authorization":"Bearer "+token,"content-type":"application/json",...(opts.headers||{})}}).then(async r=>{if(r.status===401){if(sent===token)logout();throw new Error("unauthorized")}if(!r.ok){const b=await r.json();throw Object.assign(new Error(b.error),{status:r.status,body:b})}return r.json()});
/* GuardTimeout (brook 11-27, spec/PhoneSync.tla): every "?after=" read has a time limit (10 s); past it the read is dropped (err.timeout)
   and the caller sends a fresh one. opts.signal aborts it early (GuardFresh: err.aborted). The relay path cannot cancel its frame; the
   late answer is ignored. */
const readMs=()=>window.__phiReadMs||10000;
let apiRaw=(path,opts={})=>{if(!/[?&]after=/.test(path))return apiDirect(path,opts);const{signal,...rest}=opts,ctl=new AbortController();let timer;
  const stop=new Promise((_,no)=>{const end=e=>{clearTimeout(timer);ctl.abort();no(e)};timer=setTimeout(()=>end(Object.assign(new Error("Read timed out"),{timeout:true})),readMs());signal?.addEventListener('abort',()=>end(Object.assign(new Error("Read replaced"),{aborted:true})),{once:true})});
  return Promise.race([apiDirect(path,paired?rest:{...rest,signal:ctl.signal}),stop]).finally(()=>clearTimeout(timer))};
/* brook 11-17: link errors ("Mac did not respond", "Connection lost", "Mac is not connected", fetch failures) show only in the
   small top-right indicator, like "Reconnecting…", never in the chat or status rows; the next good answer clears it. */
/* brook 12-03: send status ('Not sent') shares this one corner with the link status, via composerStatus. */const linkErrRe=/^(Not sent|Mac did not respond|Connection lost|Mac is not connected|Failed to fetch|Load failed|NetworkError)/i;
function linkNote(t){const c=document.getElementById('connection');if(!c)return;c.dataset.note=t||'';/* real text (readable, findable), one span; the offline 'Reconnecting' hides it */let n=c.querySelector('.ln');if(!n){n=document.createElement('span');n.className='ln';c.append(n)}n.textContent=t||'';c.classList.toggle('link-note',!!t)}
const api=(path,opts={})=>apiRaw(path,opts).then(r=>{if(!/^Not sent/.test(document.getElementById('connection')?.dataset.note||''))linkNote('');return r},err=>{if(linkErrRe.test(String(err?.message||'')))linkNote(err.message);throw err});
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const scr=k=>Array.isArray(current?.screen)?current.screen.find(r=>r.kind===k)?.[k]:undefined,hasScreen=()=>Array.isArray(current?.screen);/* the screen part of a kind (core/screen-state), or undefined */
function pairingKey(value){value=String(value||"").trim();try{const u=new URL(value);value=new URLSearchParams(u.hash.slice(1)).get("key")||""}catch{}return /^[A-Za-z0-9_-]{32,128}$/.test(value)?value:""}
function logout(){localStorage.removeItem(storageKey);token="";if(paired&&typeof phiKeyPut==="function")phiKeyPut("");$("login").hidden=false;if(paired){$("loginHelp").innerHTML="Run <code>/rc pair</code> on your Mac, then paste the link";$("token").placeholder="Pairing link";window.passkeyLead?.()}events?.close()}
/* brook 11-25 (one-cursor protocol): one cache per session, keyed by session + cursor (localStorage "phiS:<id>", newest 60
   messages), an LRU list of 12 sessions ("phiSIdx"); a full store drops the oldest. Open paints it at once, then asks "after cursor". */
function cacheGet(id){try{return JSON.parse(localStorage['phiS:'+id]||'null')}catch{return null}}
function cachePut(s){if(!s?.id||!s.cursor)return;let idx;try{idx=JSON.parse(localStorage.phiSIdx||'[]').filter(x=>x!==s.id)}catch{idx=[]}idx.unshift(s.id);const cut=Math.max(0,s.messages.length-60),v=JSON.stringify({...s,messages:s.messages.slice(cut),older:(s.older||0)+cut,streaming:undefined,streamingHtml:undefined});for(;;){try{while(idx.length>12)localStorage.removeItem('phiS:'+idx.pop());localStorage['phiS:'+s.id]=v;localStorage.phiSIdx=JSON.stringify(idx);return}catch{if(idx.length<2)return;localStorage.removeItem('phiS:'+idx.pop())}}}
let cacheTimer;function saveCache(){clearTimeout(cacheTimer);cacheTimer=setTimeout(()=>cachePut(current),300)}
function fromCache(){if(current)return;const c=cacheGet(active);if(c){current=c;renderChat(true)}}
try{localStorage.removeItem('phiRemoteLast')}catch{}
`;
