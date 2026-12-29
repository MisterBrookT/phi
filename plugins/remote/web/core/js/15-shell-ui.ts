// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`/* Back on screen: keep the last page drawn and reconnect underneath; a dropped stream is reopened, then the hub's state replaces the stale one. */document.addEventListener("visibilitychange",()=>{if(document.hidden)return;phiTrace('Wake');/* GuardFresh (brook 11-27, spec/PhoneSync.tla Wake): reopen a stream not proven live (dead, or quiet past the watchdog), and always read the shown session fresh, aborting any read in flight, paired or not. */if(token&&(!liveOk||events?.readyState===2||Date.now()-streamHeard>quietMs()))connect();else if(active)void sync(active,false,true)});
/* A session on screen does not sleep: each read says so, at least once a minute (hub/sleep.ts). */setInterval(()=>{if(document.hidden||!token)return;for(const id of new Set([active,$('wsOtherPane')?.dataset.session]))if(id&&sessions.some(s=>s.id===id))void sync(id)},60000);
navigator.serviceWorker?.addEventListener("message",e=>{if(e.data?.phiOpenView)return hooks.run('openView',e.data.phiOpenView);const id=e.data?.phiOpenSession;if(id)void open(id)});
{const v=new URLSearchParams(location.search).get("view");if(v){history.replaceState(null,"",location.pathname+location.hash);setTimeout(()=>hooks.run('openView',v),800)}}{const q=new URLSearchParams(location.search).get("session");if(q){active=q;localStorage.phiRemoteSession=q;history.replaceState(null,"",location.pathname+location.hash)}}
function setDrawer(open){if(open){setFiles(false);soon(()=>{const l=document.querySelector('aside.list');if(document.body.classList.contains('open')&&!l.contains(document.activeElement)&&(kbd||hardwareKeyboard()))focusIn(l,'.row-wrap.on [data-id]')})}document.body.classList.toggle('open',open);$('openSessions').setAttribute('aria-expanded',String(open))}
$('openSessions').onclick=()=>setDrawer(true);
$('shade').onclick=()=>{setDrawer(false);setFiles(false)};
// Esc steps back one layer at a time: stop typing, then close the top menu, sheet, file or panel.
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.isComposing)return;markKeyboard(true);if(!ncBox.hidden){e.preventDefault();return ncDone()}const typing=document.activeElement?.closest?.('textarea,input');
if(typing&&$('sheet').hidden&&$('actions').hidden){e.preventDefault();if(current?.busy&&typing===$('input')){$('stop').onclick();return}readHere();return}
if(!$('actions').hidden){showActions(false);readHere();return}
if(!$('sheet').hidden){sheet('');readHere();return}if(!$('imageViewer').hidden){$('closeImage').click();readHere();return}
if(!$('fileView').hidden){if(closeFile()!==false&&document.body.classList.contains('files-open'))soon(()=>focusIn($('filesPanel'),'.file-row'));else readHere();return}
if(typeof inspGo==='function'&&wsState.insp){inspGo({type:'close'});readHere();return}
if(document.body.classList.contains('open')){setDrawer(false);readHere();return}
/* Nothing open: Esc stops Pi, like the terminal. */if(current?.busy){e.preventDefault();$('stop').onclick()}});
/* Wide screens (iPad, Mac): drag a panel's edge to resize it (remembered); ⌘B hides/shows sessions, ⌘E files. */
const wide=()=>matchMedia('(min-width:761px)').matches;
for(const [k,v] of [['side',localStorage.phiSideW],['files',localStorage.phiFilesW],['insp',localStorage.phiInspW],['term',localStorage.phiTermW],['canvas',localStorage.phiCanvasW]])if(v)document.documentElement.style.setProperty('--'+k+'-w',v+'px');
/* One rule for the pointer and the keys. The inspector's Terminal and Canvas each have a width of their own, up to what leaves the chat 360 px. */
function panelWidth(k,x){const own=k==='insp'&&['term','canvas'].find(n=>document.body.classList.contains('insp-'+n)),max=own?Math.max(560,innerWidth/(+document.documentElement.style.zoom||1)-580):560,w=Math.round(Math.max(220,Math.min(max,x)));if(own)k=own;
  document.documentElement.style.setProperty('--'+k+'-w',w+'px');try{localStorage[{side:'phiSideW',files:'phiFilesW',insp:'phiInspW',term:'phiTermW',canvas:'phiCanvasW'}[k]]=w}catch{}}
if(localStorage.phiSideHidden==='1')document.body.classList.add('side-hidden');
document.addEventListener('pointerdown',e=>{const g=e.target.closest?.('[data-grip]');if(!g||!wide())return;e.preventDefault();const k=g.dataset.grip;g.classList.add('drag');g.setPointerCapture?.(e.pointerId);
const move=ev=>panelWidth(k,(k==='side'?ev.clientX:innerWidth-ev.clientX)/(+document.documentElement.style.zoom||1));
const up=()=>{g.classList.remove('drag');removeEventListener('pointermove',move);removeEventListener('pointerup',up)};addEventListener('pointermove',move);addEventListener('pointerup',up)});
function toggleSide(){if(!wide()){setDrawer(!document.body.classList.contains('open'));return}const h=document.body.classList.toggle('side-hidden');localStorage.phiSideHidden=h?'1':'0'}
/* Keys in KEYMAP (14-keymap): the tabs panel ⌘⇧L / ⌘B is the sessions list. */keyRun.tabsPanel=()=>toggleSide();
/* Hold ⌘ (or Ctrl): rows show 1–9 in the visible list order; ⌘1…⌘9 opens that one. */
function numberedRows(){return [...document.querySelectorAll('#sessions .row[data-id]')].filter(b=>b.offsetParent!==null).slice(0,9)}
function showNumbers(on){document.body.classList.toggle('cmd-held',on);if(on){for(const b of document.querySelectorAll('#sessions [data-num]'))delete b.dataset.num;numberedRows().forEach((b,k)=>{b.dataset.num=String(k+1)})}}
document.addEventListener('keydown',e=>{if(e.key==='Meta'||e.key==='Control')showNumbers(true)},true);
keyRun.tabN=e=>{const b=numberedRows()[+keyCode(e).slice(5)-1];if(!b)return false;showNumbers(false);b.click()};
document.addEventListener('keyup',e=>{if(e.key==='Meta'||e.key==='Control')showNumbers(false)});addEventListener('blur',()=>showNumbers(false));
`;
