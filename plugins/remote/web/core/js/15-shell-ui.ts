// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`  // One switch: tap to turn notifications on (subscribes, sends a test), tap again to turn them off on this device.
  const show=on=>{btn.disabled=false;btn.setAttribute("role","switch");btn.setAttribute("aria-checked",String(on));btn.classList.add("notify-switch");btn.innerHTML='Notifications<span class="sw" aria-hidden="true"></span>'};
  show(false);
  const ready=async()=>{const sub=await reg.pushManager?.getSubscription();if(sub&&Notification.permission==="granted"){show(true);try{await api("/api/push",{method:"POST",body:JSON.stringify({subscription:sub.toJSON()})})}catch{}}};
  if(!("PushManager" in window)){btn.textContent=standalone?"Notifications need iOS 16.4 or later":"Notifications: add phi to the Home Screen first";btn.disabled=true;return}
  void ready();
  // Tell the Mac when Phi is on screen, so it does not notify this phone while you are reading.
  let endpoint="";const presence=async()=>{endpoint||=(await reg.pushManager.getSubscription())?.endpoint||"";if(!endpoint||!token)return;
    const visible=document.visibilityState==="visible";try{await api("/api/push",{method:"POST",body:JSON.stringify({presence:visible?"visible":"hidden",endpoint})})}catch{}};
  document.addEventListener("visibilitychange",()=>void presence());
  // Coming back to the page: the direct event stream may have missed updates while iOS froze it, so fetch the shown session now.
  /* Back on screen: keep the last page drawn and reconnect underneath; a dropped stream is reopened, then the hub's state replaces the stale one. */document.addEventListener("visibilitychange",()=>{if(document.hidden)return;phiTrace('Wake');/* GuardFresh (brook 11-27, spec/PhoneSync.tla Wake): reopen a stream not proven live (dead, or quiet past the watchdog), and always read the shown session fresh, aborting any read in flight, paired or not. */if(token&&(!liveOk||events?.readyState===2||Date.now()-streamHeard>quietMs()))connect();else if(active)void sync(active,false,false,true)});setInterval(()=>{if(document.visibilityState==="visible")void presence()},10000);void presence();
  btn.onclick=async()=>{const on=btn.getAttribute("aria-checked")==="true";btn.disabled=true;
    if(on){try{const sub=await reg.pushManager.getSubscription();if(sub){await api("/api/push",{method:"POST",body:JSON.stringify({unsubscribe:sub.endpoint})}).catch(()=>{});await sub.unsubscribe()}endpoint="";show(false)}catch(e){show(true);btn.title="Could not turn off: "+(e.message||e)}return}
    try{if(await Notification.requestPermission()!=="granted"){show(false);btn.innerHTML='Notifications<small>Blocked in iOS Settings</small>';return}
    const {publicKey}=await api("/api/push");const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(publicKey)});
    await api("/api/push",{method:"POST",body:JSON.stringify({subscription:sub.toJSON(),test:true})});endpoint=sub.endpoint;show(true)}catch(e){show(false);btn.title="Could not turn on: "+(e.message||e)}}}
navigator.serviceWorker?.addEventListener("message",e=>{if(e.data?.phiOpenView)return hooks.run('openView',e.data.phiOpenView);const id=e.data?.phiOpenSession;if(id)void open(id)});
{const v=new URLSearchParams(location.search).get("view");if(v){history.replaceState(null,"",location.pathname+location.hash);setTimeout(()=>hooks.run('openView',v),800)}}{const q=new URLSearchParams(location.search).get("session");if(q){active=q;localStorage.phiRemoteSession=q;history.replaceState(null,"",location.pathname+location.hash)}}
setTimeout(()=>void setupNotify(),0);
function setDrawer(open){if(open){setFiles(false);soon(()=>{const l=document.querySelector('aside.list');if(document.body.classList.contains('open')&&!l.contains(document.activeElement)&&(kbd||hardwareKeyboard()))focusIn(l,'.row-wrap.on [data-id]')})}document.body.classList.toggle('open',open);$('menu')?.setAttribute('aria-expanded',String(open))}
$('shade').onclick=()=>{setDrawer(false);setFiles(false)};
// Esc steps back one layer at a time: stop typing, then close the top menu, sheet, file or panel.
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.isComposing)return;markKeyboard(true);const typing=document.activeElement?.closest?.('textarea,input');
if(typing&&$('sheet').hidden&&$('actions').hidden&&$('modelSheet').hidden){e.preventDefault();if(current?.busy&&typing===$('input')){$('stop').onclick();return}readHere();return}
if(!$('actions').hidden){showActions(false);readHere();return}if(!$('modelSheet').hidden){showModel(false);readHere();return}
if(!$('sheet').hidden){sheet('');readHere();return}if(!$('imageViewer').hidden){$('closeImage').click();readHere();return}
if(!$('fileView').hidden){if(closeFile()!==false&&document.body.classList.contains('files-open'))soon(()=>focusIn($('filesPanel'),'.file-row'));else readHere();return}
if(typeof inspGo==='function'&&wsState.insp){inspGo({type:'close'});readHere();return}
if(document.body.classList.contains('open')){setDrawer(false);readHere();return}
/* Nothing open: Esc stops Pi, like the terminal. */if(current?.busy){e.preventDefault();$('stop').onclick()}});
/* Wide screens (iPad, Mac): drag a panel's edge to resize it (remembered); ⌘B hides/shows sessions, ⌘E files. */
const wide=()=>matchMedia('(min-width:761px)').matches;
for(const [k,v] of [['side',localStorage.phiSideW],['files',localStorage.phiFilesW],['insp',localStorage.phiInspW]])if(v)document.documentElement.style.setProperty('--'+k+'-w',v+'px');
if(localStorage.phiSideHidden==='1')document.body.classList.add('side-hidden');
document.addEventListener('pointerdown',e=>{const g=e.target.closest?.('[data-grip]');if(!g||!wide())return;e.preventDefault();const k=g.dataset.grip;g.classList.add('drag');g.setPointerCapture?.(e.pointerId);
const move=ev=>{const z=+document.documentElement.style.zoom||1,x=(k==='side'?ev.clientX:innerWidth-ev.clientX)/z,w=Math.round(Math.max(220,Math.min(560,x)));document.documentElement.style.setProperty('--'+k+'-w',w+'px');localStorage[{side:'phiSideW',files:'phiFilesW',insp:'phiInspW'}[k]]=w};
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
