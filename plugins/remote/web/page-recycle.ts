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
const composerSafe=()=>{try{if(typing()||(typeof selectedImages!=="undefined"&&selectedImages.length)||(typeof composing!=="undefined"&&composing))return false;
  const ta=document.getElementById("input");if(!ta?.value)return true;
  const sid=draftKey(),t=ta.value,s=ta.selectionStart,e=ta.selectionEnd;if(!sid||!Number.isInteger(s)||!Number.isInteger(e))return false;
  saveDraft(sid);const d=drafts()[sid];return draftKey()===sid&&ta.value===t&&ta.selectionStart===s&&ta.selectionEnd===e&&d?.t===t&&d.s===s&&d.e===e;
}catch{return false}};
window.phiRecycleComposerSafe=composerSafe;
const marker=s=>{try{const json=JSON.stringify(s);localStorage.phiRecycled=json;return localStorage.phiRecycled===json}catch{return false}};
const save=()=>{try{if(!composerSafe())return;for(const frame of document.querySelectorAll("iframe.chat-frame"))if(frame.contentWindow?.phiRecycleComposerSafe?.()!==true)return;
  const s={url:location.pathname+location.search,at:Date.now()};if(typeof anchor==="function"&&typeof follow!=="undefined"&&!follow)s.chat=anchor();
  delete localStorage.phiRecycled;if(localStorage.phiRecycled!==undefined)return;
  if(typeof window.phiCaptureTermScroll==="function"){s.term=window.phiCaptureTermScroll();if(typeof s.term!=="string")return}
  if(marker(s))return s;delete localStorage.phiRecycled;
}catch{}};
const check=()=>{if(!due())return false;const s=save();if(!s)return false;asked=true;window.__TAURI_INTERNALS__.invoke("page_recycle",{url:location.origin+s.url}).catch(()=>{asked=false});return true};
document.addEventListener("visibilitychange",()=>{hiddenAt=document.visibilityState==="visible"?0:Date.now()});
setInterval(check,30000);window.phiRecycleCheck=check;
let saved=null;try{if(window.top===window){saved=JSON.parse(ls("phiRecycled")||"null");if(saved?.url===location.pathname+location.search)delete localStorage.phiRecycled}}catch{}
if(saved&&saved.url===location.pathname+location.search&&Date.now()-saved.at<300000){if(saved.term)try{sessionStorage.phiTermScroll=saved.term}catch{}
  if(saved.chat){const t0=Date.now(),put=()=>{try{const el=document.querySelector('#messages [data-key="'+CSS.escape(saved.chat.key)+'"]');if(el&&typeof restore==="function"){if(typeof setFollow==="function")setFollow(false);restore(saved.chat);return}}catch{}if(Date.now()-t0<15000)setTimeout(put,200)};setTimeout(put,200)}}})();`;
