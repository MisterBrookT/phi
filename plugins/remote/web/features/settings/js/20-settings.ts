import { themeFiles } from "../../../themes/index.ts";
import { themeLabel } from "../../../core/css/00-theme.ts";

// Settings, one component for both pages (brook 12-13: "the same settings component must serve the old and the new page").
// Each page gives a host, settingsHost = {open(html) -> the element it drew into, close(), apply() (re-apply the theme),
// fontSize (the page has the Font size row)}: the old page's #sheet (core/js/17-sheets-memory.ts), the new page's #settings
// (term/script/07-app.ts). Sections are a registry: {id, label, icon (Lucide), html(), mount?(card), when?(), card?}; a section
// whose when() is false (it needs an old-page-only piece) is drawn hidden, so both pages carry the same section ids.
// The look is Otty's own settings window (~/.phi/otty-ref/otty-settings-values.md): features/settings/css/16-settings.ts.
export default String.raw`const setThemes=${JSON.stringify(Object.entries(themeFiles).map(([n, t]) => [n, themeLabel(n, t)]))};
const settingsSections=[];function settingsSection(s){settingsSections.push(s)}
const setLbl=(id,label,desc)=>'<div class="set-lbl"><p id="'+id+'">'+label+'</p>'+(desc?'<small class="set-desc">'+desc+'</small>':'')+'</div>';
const setRow=(id,label,desc,ctl)=>'<div class="set-row">'+setLbl(id,label,desc)+(ctl||'')+'</div>';
/* A many-choice row: a native select drawn as Otty's 28px pill with chevrons-up-down. */
const setSelect=(attr,id,list,on)=>'<span class="set-sel"><select '+attr+' aria-labelledby="'+id+'">'+list.map(([v,l])=>'<option value="'+esc(v)+'"'+(String(on)===String(v)?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select>'+lucideSvg('chevrons-up-down',12,'set-chev')+'</span>';
/* An On/Off row: Otty's 38x22 toggle. */
const setToggle=(attr,id,on)=>'<button type="button" class="set-tog" role="switch" '+attr+' aria-checked="'+!!on+'" aria-labelledby="'+id+'"></button>';
/* Appearance, per device: theme (localStorage phiTheme, Auto follows the system) and, on the page that has it, Font size. */
const setThemeNow=()=>{try{const v=localStorage.phiTheme;return setThemes.some(t=>t[0]===v)?v:'auto'}catch{return 'auto'}};
document.addEventListener('change',e=>{const s=e.target.closest?.('select[data-theme]');if(!s)return;try{if(s.value==='auto')delete localStorage.phiTheme;else localStorage.phiTheme=s.value}catch{}settingsHost.apply()});
document.addEventListener('change',e=>{const s=e.target.closest?.('select[data-font-size]');if(s)setFontSize(+s.value)});
settingsSection({id:'look',label:'Appearance',icon:'palette',html:()=>setRow('appearance-theme','Theme','Auto follows this device\'s light or dark mode.',setSelect('data-theme','appearance-theme',[['auto','Auto'],...setThemes],setThemeNow()))+(settingsHost.fontSize&&typeof fontSizes!=='undefined'?setRow('appearance-size','Font size','One size for the whole page; ⌘+ and ⌘− step it.',setSelect('data-font-size','appearance-size',fontSizes.map(v=>[v,v+' px']),fontSizeValue()||themeFontSize())):'')});
settingsSection({id:'accounts',label:'Accounts',icon:'users',card:'accountsRows',when:()=>typeof accountRowsHtml==='function'&&typeof loadAccounts==='function'&&!accountsGone,html:()=>accountRowsHtml()});
/* Behavior (Phi-wide, saved on the Mac in ~/.phi/config.json). */
let behaviorData=null,behaviorFailed=false,behaviorGone=false;
function behaviorChip(k,v){return k.off!==undefined&&v===k.off?(k.key==='questionTimeoutMin'?'Off, wait':'Off'):v+(k.unit?' '+k.unit:'')}
/* Behavior choices are a few short values: a segmented pill (radios keep data-behavior / data-value / aria-checked). */
const setSeg=(attr,id,list,on)=>'<div class="set-seg" role="radiogroup" aria-labelledby="'+id+'">'+list.map(([v,l])=>'<button type="button" role="radio" '+attr+' data-value="'+esc(v)+'" aria-checked="'+(String(on)===String(v))+'">'+esc(l)+'</button>').join('')+'</div>';
function behaviorHtml(){const K=behaviorData?.knobs;if(!K)return setRow('bh-none',behaviorFailed?'Not available':'Loading','');return K.map(k=>{const ch=[...new Set([...k.choices,k.value])].sort((a,b)=>a-b);return setRow('bh-'+k.key,esc(k.label),esc(k.help),setSeg('data-behavior="'+k.key+'"','bh-'+k.key,ch.map(v=>[v,behaviorChip(k,v)]),k.value))}).join('')}
const paintBehavior=()=>{const el=document.getElementById('behaviorRows');if(el)el.innerHTML=behaviorHtml()};
async function loadBehavior(){try{behaviorData=await api('/api/behavior');behaviorFailed=false;behaviorGone=false}catch(err){behaviorFailed=!behaviorData;/* 404: no add-on has this page */if(err?.status===404)behaviorGone=true}setSectionGone('behavior',behaviorGone);paintBehavior()}
document.addEventListener('click',async e=>{const b=e.target.closest?.('button[data-behavior]');if(!b)return;const key=b.dataset.behavior,value=Number(b.dataset.value);for(const x of document.querySelectorAll('button[data-behavior="'+key+'"]'))x.setAttribute('aria-checked',String(x===b));try{behaviorData=await api('/api/behavior',{method:'POST',body:JSON.stringify({key,value})});paintBehavior();document.querySelector('#behaviorRows [data-behavior="'+key+'"][aria-checked="true"]')?.focus()}catch{loadBehavior()}});
settingsSection({id:'behavior',label:'Behavior',icon:'sliders-horizontal',card:'behaviorRows',when:()=>!behaviorGone,html:behaviorHtml});
settingsSection({id:'insp',label:'Inspector',icon:'panel-right',card:'inspSetRows',when:()=>typeof inspSetHtml==='function'&&!!document.getElementById('inspWork'),html:()=>{inspEdit=null;return inspSetHtml()}});
/* Mac: the privacy cover and keep-awake, turned on by hand only (here or ⌃⌥C / ⌃⌥W), saved on the Mac in phi.db. */
let macData=null,macFailed=false;
const macKnobs=[['cover','Cover the Mac screen','⌃⌥C','A sleeping-dog picture over the Mac displays. Moving the Mac mouse or typing on it lifts it.'],['awake','Keep the Mac awake','⌃⌥W','Stops idle sleep while on. Off by default.']];
/* Mac app only, per device (localStorage.phiRecycle, page-recycle.ts): a fresh web view after 10 min hidden frees its memory. */
const recycleRow=()=>document.documentElement.classList.contains('is-mac-app')?setRow('mac-recycle','Refresh when hidden','After 10 minutes hidden, the window\'s web view is replaced by a fresh one to free memory; the session, tab, scroll and draft come back.',setToggle('data-recycle="1"','mac-recycle',(()=>{try{return localStorage.phiRecycle!=='off'}catch{return true}})())):'';
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-recycle]');if(!b)return;const on=b.getAttribute('aria-checked')!=='true';try{if(on)delete localStorage.phiRecycle;else localStorage.phiRecycle='off'}catch{}b.setAttribute('aria-checked',String(on))});
function macHtml(){if(!macData)return setRow('mac-none',macFailed?'Not available':'Loading','')+recycleRow();return recycleRow()+macKnobs.map(([k,l,key,help])=>setRow('mac-'+k,l+' <kbd>'+key+'</kbd>',help,setToggle('data-mac="'+k+'"','mac-'+k,macData[k]))).join('')
  +setRow('mac-autoAwake','Keep awake while an agent works','Holds off idle sleep only while some session is working; lets the Mac sleep when none is.',setToggle('data-mac="autoAwake"','mac-autoAwake',macData.autoAwake))}
/* Notifications (brook 12-18, Otty's per-event toggles): which agent events push to the phone; saved with the Mac controls. */
const notifyKnobs=[['working','Agent starts working','A session starts a turn.'],['done','Task complete','A session finishes and waits for you.'],['ask','Awaiting input','A session asks you a question.']];
/* This device (brook 12-19, one copy for both pages): web push for this browser. On subscribes through the service worker
   with the Mac's key (GET /api/push) and sends a test; off unsubscribes. While on, the page tells the Mac when it is on
   screen (presence) so the Mac does not notify a phone that is being read. iOS allows web push only in a Home Screen app. */
const b64u=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
const pushSt={reg:null,on:false,busy:false,why:'',note:''};
function pushHtml(){const help=pushSt.note||'Push to this '+(innerWidth<700?'phone':'device')+' when an event below happens.';
  if(pushSt.why)return '<div class="set-row" id="pushRow">'+setLbl('push-l','This device',esc(pushSt.why))+'</div>';
  return '<div class="set-row" id="pushRow">'+setLbl('push-l','This device',esc(help))+(pushSt.reg?setToggle('data-push="1"'+(pushSt.busy?' disabled':''),'push-l',pushSt.on):'')+'</div>'}
const paintPush=()=>{const r=document.getElementById('pushRow');if(r)r.outerHTML=pushHtml()};
async function pushPresence(){if(!pushSt.on||!token)return;try{const sub=await pushSt.reg.pushManager.getSubscription();if(sub)await pageApi('postPush',[],'',{body:JSON.stringify({presence:document.visibilityState==='visible'?'visible':'hidden',endpoint:sub.endpoint})})}catch{}}
async function pushInit(){const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  if(!('serviceWorker' in navigator)||!('PushManager' in window)){pushSt.why=standalone?'Notifications need iOS 16.4 or later':'Add phi to the Home Screen first to get notifications here';return paintPush()}
  pushSt.reg=await navigator.serviceWorker.register('/sw.js').catch(()=>null);if(!pushSt.reg){pushSt.why='Not available in this browser';return paintPush()}
  const sub=await pushSt.reg.pushManager.getSubscription().catch(()=>null);pushSt.on=!!sub&&Notification.permission==='granted';paintPush();
  if(pushSt.on){try{await pageApi('postPush',[],'',{body:JSON.stringify({subscription:sub.toJSON()})})}catch{}void pushPresence()}}
async function pushToggle(){if(!pushSt.reg||pushSt.busy)return;pushSt.busy=true;pushSt.note='';paintPush();const reg=pushSt.reg;
  try{if(pushSt.on){const sub=await reg.pushManager.getSubscription();if(sub){await pageApi('postPush',[],'',{body:JSON.stringify({unsubscribe:sub.endpoint})}).catch(()=>{});await sub.unsubscribe()}pushSt.on=false}
    else if(await Notification.requestPermission()!=='granted')pushSt.note='Blocked in the system settings';
    else{const {publicKey}=await pageApi('getPush');const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(publicKey)});
      await pageApi('postPush',[],'',{body:JSON.stringify({subscription:sub.toJSON(),test:true})});pushSt.on=true;void pushPresence()}}
  catch(e){pushSt.note='Could not turn '+(pushSt.on?'off':'on')+': '+(e.message||e)}
  pushSt.busy=false;paintPush();document.querySelector('#pushRow [data-push]')?.focus()}
document.addEventListener('click',e=>{if(e.target.closest?.('[data-push]'))void pushToggle()});
document.addEventListener('visibilitychange',()=>void pushPresence());setInterval(()=>{if(document.visibilityState==='visible')void pushPresence()},10000);
setTimeout(()=>void pushInit(),0);
function notifyHtml(){if(!macData)return pushHtml()+setRow('ntf-none',macFailed?'Not available':'Loading','');return pushHtml()+notifyKnobs.map(([k,l,help])=>setRow('ntf-'+k,l,help,setToggle('data-notify="'+k+'"','ntf-'+k,macData.notify?.[k]))).join('')}
const paintMac=()=>{const el=document.getElementById('macRows');if(el)el.innerHTML=macHtml();const n=document.getElementById('notifyRows');if(n)n.innerHTML=notifyHtml()};
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-notify]');if(!b)return;const k=b.dataset.notify;pageApi('postMac',[],'',{body:JSON.stringify({notify:{[k]:b.getAttribute('aria-checked')!=='true'}})}).then(d=>{macData=d;paintMac();document.querySelector('#notifyRows [data-notify="'+k+'"]')?.focus()}).catch(()=>loadMac())});
async function loadMac(){try{macData=await pageApi('getMac');macFailed=false}catch{macFailed=!macData}paintMac()}
async function setMac(key,value){try{macData=await pageApi('postMac',[],'',{body:JSON.stringify({[key]:value})});paintMac();return macData}catch{loadMac()}}
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-mac]');if(b)void setMac(b.dataset.mac,b.getAttribute('aria-checked')!=='true').then(()=>document.querySelector('#macRows [data-mac="'+b.dataset.mac+'"]')?.focus())});
async function macToggle(k){if(!macData)await loadMac();const d=await setMac(k,!macData?.[k]);if(d)composerStatus((k==='cover'?'Mac cover ':'Keep awake ')+(d[k]?'on':'off'))}
if(typeof keyRun!=='undefined'){keyRun.cover=()=>{void macToggle('cover')};keyRun.awake=()=>{void macToggle('awake')}}
settingsSection({id:'mac',label:'Mac',icon:'monitor',card:'macRows',html:macHtml});
settingsSection({id:'notify',label:'Notifications',icon:'bell',card:'notifyRows',html:notifyHtml});
settingsSection({id:'keys',label:'Keyboard',icon:'keyboard',when:()=>typeof shortcutsHtml==='function',html:()=>'<div id="shortcutRows">'+shortcutsHtml()+'</div><button type="button" class="setting-row" id="keysRow">Keyboard shortcuts<small>⌘; settings, ? all keys</small></button>',
  mount:()=>{$('keysRow').onclick=()=>{keyHelp();soon(()=>focusIn($('sheet')))}}});
/* This device: the page build, and the rows other features give (path probe, new page, passkeys). */
settingsSection({id:'device',label:'This device',icon:'smartphone',card:'deviceRows',html:()=>'<div class="set-row" id="buildRow">'+setLbl('build-l','Page build ','')+'<span class="set-val">'+esc(typeof PHI_BUILD==='string'?PHI_BUILD:'local (served by the Mac)')+'</span></div>',
  mount:card=>{if(typeof probeRow==='function')card.append(probeRow());if(typeof pageRow==='function')card.append(pageRow());if(typeof termRow==='function')card.append(termRow());if(typeof passkeyOk==='function'&&passkeyOk()&&typeof passkeyRows==='function')card.append(passkeyRows())}});
/* Wide Settings is paged like Otty: the left column shows one section at a time. Narrow (phone) is one scrolling list. */
let setCur='look';
const setRoot=()=>document.querySelector('.set-root');
function setPage(id){const r=setRoot();if(!r)return;setCur=id;const wide=matchMedia('(min-width:761px)').matches;for(const x of r.querySelectorAll('[data-set-nav]'))x.setAttribute('aria-current',String(x.dataset.setNav===id));
  for(const sec of r.querySelectorAll('.set-sec'))sec.classList.toggle('set-off',wide&&sec.id!=='set-'+id);const s=settingsSections.find(x=>x.id===id);r.querySelector('.set-crumb b').textContent=s?s.label:''}
/* A section whose add-on is not installed leaves the list, also while Settings is open. */
function setSectionGone(id,gone){const r=setRoot();if(!r)return;const sec=r.querySelector('#set-'+id),nav=r.querySelector('[data-set-nav="'+id+'"]');if(!sec||!nav)return;sec.hidden=nav.hidden=gone;if(gone&&setCur===id)setPage('look')}
/* The search pill: rows that do not match hide; every section with a match shows. */
function setFind(q){const r=setRoot();if(!r)return;q=q.trim().toLowerCase();for(const sec of r.querySelectorAll('.set-sec')){let any=false;
  for(const row of sec.querySelectorAll('.set-card>*:not(#shortcutRows),#shortcutRows>*')){const hit=!q||row.textContent.toLowerCase().includes(q)||sec.querySelector('.set-h').textContent.toLowerCase().includes(q);row.classList.toggle('set-miss',!hit);any=any||hit}
  sec.classList.toggle('set-miss',!!q&&!any);if(q)sec.classList.remove('set-off')}
  if(q)r.querySelector('.set-crumb b').textContent='Search';else setPage(setCur)}
function showSettings(){if(typeof loadAccounts==='function')loadAccounts(true);void loadBehavior();void loadMac();
  const on=s=>!s.when||s.when();
  const html='<div class="set-root"><nav class="set-nav" aria-label="Settings sections"><label class="set-search">'+lucideSvg('search',13,'set-ic-s')+'<input type="search" placeholder="Search" aria-label="Search settings" autocomplete="off"></label>'
    +settingsSections.map(s=>'<button type="button" data-set-nav="'+s.id+'" aria-current="false"'+(on(s)?'':' hidden')+'>'+lucideSvg(s.icon,20,'set-ic')+'<span>'+s.label+'</span></button>').join('')
    +'</nav><div class="set-pane"><p class="set-crumb"><span>Settings</span><i aria-hidden="true">/</i><b></b></p><div class="set-main"><h1 class="set-title">Settings</h1>'
    +settingsSections.map(s=>'<section class="set-sec" id="set-'+s.id+'"'+(on(s)?'':' hidden')+'><h2 class="set-h">'+s.label+'</h2><div class="set-card"'+(s.card?' id="'+s.card+'"':'')+'>'+(on(s)?s.html():'')+'</div></section>').join('')+'</div></div></div>';
  const box=settingsHost.open(html);
  for(const s of settingsSections)if(on(s)&&s.mount)s.mount(box.querySelector('#set-'+s.id+' .set-card'));
  for(const b of box.querySelectorAll('[data-set-nav]'))b.onclick=()=>{const i=box.querySelector('.set-search input');if(i.value){i.value='';setFind('')}setPage(b.dataset.setNav)};
  box.querySelector('.set-search input').oninput=e=>setFind(e.target.value);
  setPage('look');if(matchMedia('(min-width:761px)').matches)box.querySelector('[data-set-nav="look"]')?.focus()}
const showAppearance=showSettings;
`;
