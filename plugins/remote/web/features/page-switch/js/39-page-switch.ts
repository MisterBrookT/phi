// Both pages: Settings > This device > "New page" (brook 12-12, docs/page-plugins.md). The choice lives on this device
// (cookie phiPage=v2|v1, read by the hub and the relay to pick the page at /; localStorage mirrors it). Unset = config
// knobs.page.v2 on the Mac's own page, today's page on the relay. /v1/ and /v2/ always serve one page.
export default String.raw`
const pageNew=()=>document.documentElement.dataset.page==='v2';
function pageSet(v2){const v=v2?'v2':'v1';document.cookie='phiPage='+v+';path=/;max-age=315360000;samesite=lax';try{localStorage.phiPage=v}catch{}location.href='/'+location.hash}
/* A chat tab inside the new page is the old page in a frame: it has no switch of its own. */
function pageRow(){const r=document.createElement('div');r.className='set-row';r.id='pageRowBox';r.hidden=window.top!==window;
  r.innerHTML='<div class="set-lbl"><p id="page-l">New page</p><small class="set-desc">'+(pageNew()?'On: terminal tabs, chat as a tab kind':'Off: today\'s page')+'</small></div><button type="button" class="set-tog" role="switch" id="pageRow" aria-checked="'+pageNew()+'" aria-labelledby="page-l"></button>';
  r.querySelector('#pageRow').onclick=()=>pageSet(!pageNew());return r}
`;
