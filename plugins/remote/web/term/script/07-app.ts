// Terminal page script: tabs (open, switch, close), their keys, the phone key bar, search, settings, and boot.
export default String.raw`
/* A tab of any kind (tabKind in 01-core): the frame makes its pane, the kind draws into it. */
async function attach(info,kind=defaultKind()){
  if(tabs.has(info.id))return tabs.get(info.id);
  const el=document.createElement('div');el.className='term kind-'+kind;el.dataset.id=info.id;$('#terms').append(el);
  const tab=await tabKinds.get(kind).mount(info,el);tab.kind=kind;tab.el=el;tabs.set(info.id,tab);return tab}
function activate(id){
  if(!tabs.has(id))return;active=id;for(const tab of tabs.values())tab.el.classList.toggle('on',tab.id===id);
  sideRender();void detailsRefresh();document.body.classList.remove('show-side');
  const tab=tabs.get(id);requestAnimationFrame(()=>{tab.resize?.();tab.focus?.()});
  const q=new URLSearchParams(location.search);q.set('tab',id);history.replaceState(null,'','?'+q+location.hash);hooks.run('activated',id)}
function closeTab(id,kill=true){const tab=tabs.get(id);if(!tab)return;hooks.run('closing',id,kill);
  if(kill)tab.close?.();
  tabs.delete(id);tab.dispose?.();tab.el.remove();void poll();
  if(active===id){const next=[...tabs.keys()].pop();next?activate(next):emptyShow()}}
/* brook 12-20: no tab means no shell is spawned; the pane shows a "New terminal" button instead (boot and last close). */
function emptyShow(){active=null;if($('#empty'))return;const d=document.createElement('div');d.id='empty';
  const b=document.createElement('button');b.textContent='New terminal';b.onclick=()=>void newTab();d.append(b);$('#terms').append(d);sideRender();void detailsRefresh()}
const defaultKind=()=>kindsHere()[0]?.id;
async function newTab(body={},kind=defaultKind()){$('#empty')?.remove();const tab=await attach(await tabKinds.get(kind).open({from:active,...body}),kind);activate(tab.id);void poll();return tab}
window.__newTab=newTab;
/* A pi session running outside the page: the hub attaches to its tmux session if it has one, else opens a shell in its
   folder with "pi --session <id>" typed (not run: the session is still open elsewhere). */
async function openOutside(s){const r=await api('/api/term/open-session',{method:'POST',body:{id:s.id}});const tab=await attach(r);activate(tab.id);void poll()}
/* A pi session as a chat tab (the chat kind), or as its own screen (a terminal). */
const openSessionAs=(s,kind)=>kind==='chat'&&tabKinds.has('chat')?newTab({session:s.session?.id||s.id,name:s.session?.name||s.name},'chat'):openOutside(s);
/* The board (GET /api/groups, plugins/remote/hub/groups.ts) comes with each poll: parents (brook's drag), roles, runs, todos. */
async function poll(){const [m,b]=await Promise.all([api('/api/term/meta').catch(()=>null),pageApi('getGroups').catch(()=>null)]);if(b)sideBoard=b;if(m)sideSet(m)}
window.__openSessionAs=openSessionAs;

/* Keys: the shared keymap (core/js/14-keymap.ts) runs these; the terminal hands every key it does not keep to it. */
keyRun.newTab=()=>{void newTab()};keyRun.closeTab=()=>{if(!active)return false;closeTab(active)};keyRun.find=()=>openSearch();
keyRun.tabN=e=>{const ids=[...tabs.keys()],id=ids[+keyCode(e).slice(5)-1];if(!id)return false;activate(id)};keyRun.settings=()=>showSettings();
function openSearch(){$('#search').hidden=false;$('#search input').focus();$('#search input').select()}
function find(q,back){const tab=tabs.get(active);if(!q||!tab?.t)return;const b=tab.t.buffer.active,n=b.length,start=tab.lastHit??(back?n:-1);
  for(let k=1;k<=n;k++){const y=(start+(back?-k:k)+n)%n,x=b.getLine(y)?.translateToString(true).toLowerCase().indexOf(q.toLowerCase());
    if(x>=0){tab.lastHit=y;tab.t.scrollToLine(Math.max(0,y-(tab.t.rows>>1)));tab.t.select(x,y,q.length);return}}}
/* Phone key bar */
const mods={ctrl:false};
const ctrlify=d=>{mods.ctrl=false;$('#k-ctrl').classList.remove('on');return d.length===1?String.fromCharCode(d.toUpperCase().charCodeAt(0)&31):d};
const barKeys={esc:'\x1b',tab:'\t',up:'\x1b[A',down:'\x1b[B',left:'\x1b[D',right:'\x1b[C',slash:'/'};
/* Settings: the shared component (features/settings/js/20-settings.ts) draws into #settings>.sheet through this host. */
function composerStatus(t){const n=$('#note');n.textContent=t||'';n.hidden=!t;clearTimeout(n.timer);if(t)n.timer=setTimeout(()=>{n.hidden=true},5000)}
const settingsHost={open(html){const s=$('#settings'),b=s.querySelector('.sheet');b.className='sheet set-dialog';b.innerHTML=html;s.hidden=false;return b},
  close(){$('#settings').hidden=true;tabs.get(active)?.focus?.()},apply(){applyTheme()},fontSize:false};
$('#settings').onclick=e=>{if(e.target.id==='settings')settingsHost.close()};
addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#settings').hidden){e.preventDefault();e.stopPropagation();settingsHost.close()}},true);

let booted=false;
function connect(){if(!token)return logout();$('#login').hidden=true;void loadAutoThemes();
  if(paired){window.relayEvents?.close?.();relayConnect(token)}
  if(!booted){booted=true;void boot().catch(e=>{booted=false;composerStatus(String(e?.message||e))})}}
async function boot(){
  await loadUi();home=(await api('/api/term/home').catch(()=>({}))).home||'';
  mountSidebar();mountDetails();
  const setW=(k,v)=>{ui.widths={...ui.widths,[k]:v};document.documentElement.style.setProperty('--'+k+'-w',v+'px')};
  setW('side',ui.widths?.side||187);setW('details',ui.widths?.details||188);
  resizer($('#side-edge'),'left',()=>ui.widths.side,v=>setW('side',v),()=>saveUi(['widths']));
  resizer($('#details-edge'),'right',()=>ui.widths.details,v=>setW('details',v),()=>saveUi(['widths']));
  $('#btn-side').innerHTML=svg('panel-left');$('#btn-details').innerHTML=svg('panel-right');$('#btn-settings').innerHTML=svg('settings');
  /* Phone: the panels slide in over the terminal; wide: they dock and the buttons hide or show them (Otty's toggles). */
  const phone=panelOverlay;
  $('#btn-side').onclick=()=>{if(!phone())return void document.body.classList.toggle('hide-side');document.body.classList.toggle('show-side');document.body.classList.remove('show-details')};
  $('#btn-details').onclick=()=>{if(!phone())document.body.classList.toggle('hide-details');else{document.body.classList.toggle('show-details');document.body.classList.remove('show-side')}void detailsRefresh()};
  $('#btn-settings').onclick=()=>showSettings();
  $('#scrim').onclick=()=>document.body.classList.remove('show-side','show-details');
  /* An overlay panel closes on a swipe toward its edge. */for(const [el,dir] of [[$('#side'),-1],[$('#details'),1]]){let x0=null;el.addEventListener('touchstart',e=>{x0=panelOverlay()&&e.touches.length===1?e.touches[0].clientX:null},{passive:true});el.addEventListener('touchend',e=>{if(x0==null)return;const dx=e.changedTouches[0].clientX-x0;x0=null;if(dx*dir>60)document.body.classList.remove('show-side','show-details')},{passive:true})}
  setInterval(()=>{if(!document.hidden)void poll()},1500);setInterval(()=>{if(!document.hidden)void detailsRefresh()},5000);
  for(const b of document.querySelectorAll('#keybar button')){b.addEventListener('pointerdown',e=>e.preventDefault());
    b.onclick=()=>{const tab=tabs.get(active);if(b.dataset.k==='ctrl'){mods.ctrl=!mods.ctrl;b.classList.toggle('on',mods.ctrl)}else sendInput(tab,barKeys[b.dataset.k]);tab?.focus?.()}}
  const si=$('#search input');si.onkeydown=e=>{if(e.key==='Enter')find(si.value,e.shiftKey);if(e.key==='Escape'){$('#search').hidden=true;tabs.get(active)?.focus?.()}};
  addEventListener('resize',()=>tabs.get(active)?.resize?.());new ResizeObserver(()=>tabs.get(active)?.resize?.()).observe($('#terms'));
  await engine();
  /* brook 11-25 (never a blank pane): a tab list that fails (the Mac slow over the relay) is read again until it answers. */
  const existing=[];for(const k of kindsHere())for(;;){try{for(const t of await k.list())existing.push([t,k.id]);break}catch(e){if(!token)throw e;composerStatus(String(e?.message||e));await new Promise(r=>setTimeout(r,1500))}}
  const want=new URLSearchParams(location.search).get('tab');
  if(!existing.length)emptyShow();else{for(const [t,k] of existing)await attach(t,k);activate(existing.some(([t])=>t.id===want)?want:existing[0][0].id)}
  await poll();document.body.dataset.ready='1'}
`;
