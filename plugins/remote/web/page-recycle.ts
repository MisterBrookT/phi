/** Hidden recycle (brook 12-21): Phi.app's web view grows over hours (a fresh one ~130 MB, 1.6 GB after 32 h) and a page
 * reload does not free it (same WebContent process). So once the Mac app's window has been hidden for a long time
 * (localStorage.phiRecycleMin, default 10 min) and brook is not mid-typing or mid-send, the page saves what is on screen
 * and asks the app (`page_recycle`, apps/phi-mac/src/main.rs) to drop the web view and open a new one at the same URL.
 * Saved in localStorage.phiRecycled (a new view gets a new sessionStorage): the URL (session in localStorage, the open
 * tab in ?tab=), the chat scroll anchor, the terminal scroll (sessionStorage.phiTermScroll, 04-term.ts). The draft is
 * already in localStorage.phiDrafts (28-composer.ts). Off with localStorage.phiRecycle="off" (Settings > Mac).
 * Mac app only: html.is-mac-app with Tauri's IPC. The hub adds it to its pages (hub/page-pick.ts). */
export const pageRecycleScript = String.raw`(()=>{const mac=()=>window.top===window&&document.documentElement.classList.contains("is-mac-app")&&!!window.__TAURI_INTERNALS__?.invoke;
let hiddenAt=document.visibilityState==="visible"?0:Date.now(),asked=false;
const ls=k=>{try{return localStorage[k]}catch{return undefined}};
const limit=()=>(+ls("phiRecycleMin")||10)*60000;
const typing=()=>{if(document.activeElement?.id==="input"&&Date.now()-(window.phiLastKey||0)<15000)return true;try{if(typeof relayPending!=="undefined"&&relayPending.size)return true}catch{}try{if(typeof sending!=="undefined"&&sending)return true}catch{}return false};
const due=()=>mac()&&ls("phiRecycle")!=="off"&&!asked&&document.visibilityState!=="visible"&&hiddenAt>0&&Date.now()-hiddenAt>=limit()&&!typing();
const save=()=>{const s={url:location.pathname+location.search,at:Date.now()};try{if(typeof anchor==="function"&&typeof follow!=="undefined"&&!follow)s.chat=anchor()}catch{}try{dispatchEvent(new Event("pagehide"));s.term=sessionStorage.phiTermScroll||""}catch{}try{const ta=document.getElementById("input");if(ta&&typeof saveDraft==="function"&&ta.value)saveDraft()}catch{}try{localStorage.phiRecycled=JSON.stringify(s)}catch{}return s};
const check=()=>{if(!due())return false;asked=true;const s=save();window.__TAURI_INTERNALS__.invoke("page_recycle",{url:location.origin+s.url}).catch(()=>{asked=false});return true};
document.addEventListener("visibilitychange",()=>{hiddenAt=document.visibilityState==="visible"?0:Date.now()});
setInterval(check,30000);window.phiRecycleCheck=check;
let saved=null;try{saved=JSON.parse(ls("phiRecycled")||"null");delete localStorage.phiRecycled}catch{}
if(saved&&Date.now()-saved.at<300000){if(saved.term)try{sessionStorage.phiTermScroll=saved.term}catch{}
  if(saved.chat){const t0=Date.now(),put=()=>{try{const el=document.querySelector('#messages [data-key="'+CSS.escape(saved.chat.key)+'"]');if(el&&typeof restore==="function"){if(typeof setFollow==="function")setFollow(false);restore(saved.chat);return}}catch{}if(Date.now()-t0<15000)setTimeout(put,200)};setTimeout(put,200)}}})();`;
