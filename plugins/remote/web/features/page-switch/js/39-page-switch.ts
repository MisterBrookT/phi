// Both pages: Settings > This device > "New page" (brook 12-12, docs/page-plugins.md). It opens
// the terminal page at /v2/, or goes back to / (today's page). Nothing is saved: / is today's page for every device (tools 12-26).
export default String.raw`
const pageNew=()=>document.documentElement.dataset.page==='v2';
function pageSet(v2){location.href=(v2?'/v2/':'/')+location.hash}
/* A chat tab inside the new page is the old page in a frame: it has no switch of its own. */
function pageRow(){const r=document.createElement('div');r.className='set-row';r.id='pageRowBox';r.hidden=window.top!==window;
  r.innerHTML='<div class="set-lbl"><p id="page-l">New page</p><small class="set-desc">'+(pageNew()?'On: terminal tabs, chat as a tab kind':'Off: today\'s page')+'</small></div><button type="button" class="set-tog" role="switch" id="pageRow" aria-checked="'+pageNew()+'" aria-labelledby="page-l"></button>';
  r.querySelector('#pageRow').onclick=()=>pageSet(!pageNew());return r}
`;
