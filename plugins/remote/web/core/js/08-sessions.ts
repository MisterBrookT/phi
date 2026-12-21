// Phone page script, verbatim, in page order (split, brook 11-10).
import { syncState } from "../sync-state.ts";
export default String.raw`/* brook 11-23 (sidebar v2, like otty): one quiet list. 4u and learn are ordinary rows; every row is its name and a small path, no icon (brook 12-16: an icon only where it carries state, the spinner and the needs-you mark); 4u's count is its unread badge. */
/* brook 11-25 (the 1-9 hints vanished after ~0.5 s while ⌘ was held): a list redraw (spinner, a session update) made new rows without their numbers; redraws keep them. */
/* Data parts (role, run state, needs you) sit on the name line, after the name; no todo (brook 12-14). A config level with
   head: true draws a meta session's row as its group's header (row.head, data-group: a drop target). brook 12-13: the rows come from the shared sidebar model (core/js/07-side-model.ts), the same code as the new page. phi's own
   config is today's look: one flat list in first-seen order; on the Mac app (wide) project headers (brook 12-11, Otty).
   A plugin config (sideConfigAdd, pages incl. 'v1') marked default, or picked in localStorage phiSide, replaces it. */
const isMacApp=()=>document.documentElement.classList.contains('is-mac-app')&&innerWidth>760;
const projectKey=s=>{const p=shortPath(s.cwd||'');return p==='~'||!p?'~':p.split('/').filter(Boolean).pop().replace(/^./,c=>c.toUpperCase())};
const SIDE_PHI_V1={id:'phi',label:'Phi',levels:[{key:s=>s.session?.role==='meta'?'Desk':(s.session?.area||'Other')},{key:s=>s.session?.repo||projectKey(s)}],nest:(s,x)=>!!x.info(s)?.parent,parts:['name','count','busy']};
let sideCollapsed={};try{sideCollapsed=JSON.parse(localStorage.phiSideCollapsed||'{}')}catch{}
const sideConfigV1=()=>sidePick('v1',localStorage.phiSide??sharedSideLayout??undefined)||SIDE_PHI_V1;
function sideRowHtml(r){const s=r.item;if(r.kind==='header')return '<div class="row-group'+(r.collapsed?' collapsed':'')+'" role="heading" data-group="'+esc(r.id)+'" data-key="'+esc(r.key)+'">'+esc(r.label)+(r.parts||[]).map(sidePartHtml).join('')+'</div>';
  const sub=!s.named||!s.cwd||shortPath(s.cwd)==='~'?'':shortPath(s.cwd),part={name:()=>'<span class="row-main"><b>'+esc(sideName(s.id,s.name,s.named))+r.parts.filter(p=>!part[p.k]).map(sidePartHtml).join('')+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</span>',count:()=>hooks.run('rowCount',s)||'',busy:()=>sessionState(s)};
  return '<div class="row-wrap'+(s.id===active?' on':'')+(s.unregistered||s.pane==='dead'?' off':'')+(r.depth?' child':'')+(r.head?' head':'')+'" data-key="'+esc(r.key)+'" style="--depth:'+r.depth+'"'+(r.children?' data-parent':'')+(r.head?' data-group="'+esc(r.group)+'"':'')+'><button class="row '+(s.id===active?"on":"")+'" data-id="'+esc(s.id)+'" data-session="'+esc(s.id)+'"'+(sideConfigV1().nest?' draggable="true"':'')+'>'+r.parts.map(p=>part[p.k]?part[p.k]():'').join('')+'</button>'+('<button type="button" class="row-more" data-more="'+esc(s.id)+'" aria-label="More for '+esc(s.name)+'">'+moreIcon+'</button>')+'</div>'}
/* Spaces: core/js/07-side-model.ts (both pages); this page redraws its list after a change. */
const sideSpaceRedraw=()=>renderList();
function renderList(){queueMicrotask(()=>{if(document.body.classList.contains('cmd-held'))showNumbers(true)});hooks.run('list');if(sideSpace&&sideBoard&&!sideSpaces().some(x=>x.name===sideSpace))sideSpace='';const list=orderedSessions(sessions).filter(inSpace).map(s=>({...s,session:{id:s.id,parent:s.parent}}));const box=$("sessions"),tmp=document.createElement('div');tmp.innerHTML=sessionsLoaded||sessions.length?spaceStripHtml()+(list.length?sideModel(list,sideConfigV1(),{collapsed:sideCollapsed,board:sideBoard}).map(sideRowHtml).join(""):'<p class="space-empty">No sessions in '+esc(sideSpace)+'. Move one here from its ⋯ menu.</p>'):waitDoodle(true);/* brook 12-20: unchanged rows stay, so a busy spinner keeps turning (core/js/07-side-model.ts sideKeep). */sideKeep(box,[...tmp.childNodes])}
sideSpaceEvents($("sessions"),()=>active);
$("sessions").addEventListener('click',e=>{const h=e.target.closest('.row-group[data-key]');if(!h||!sideConfigV1().nest)return;sideCollapsed[h.dataset.key]=!sideCollapsed[h.dataset.key];try{localStorage.phiSideCollapsed=JSON.stringify(sideCollapsed)}catch{}renderList()});
sideGroupDrop($("sessions"),renderList);
/* The board (hub event 'groups', plugins/remote/hub/groups.ts) feeds the sidebar's parents and row parts. Equal
   snapshots are common at SSE connect (initial board, then the first hub tick). Do not redraw for them: Otty's stable
   list has the same invariant, and an unnecessary redraw can disturb drawer/layout work. */
let sideBoardJson='';hooks.on('stream',ev=>ev.addEventListener('groups',e=>{if(e.data===sideBoardJson)return;sideBoardJson=e.data;sideBoard=JSON.parse(e.data);renderList()}));
new MutationObserver(()=>{if(isMacApp())document.title=$('title').textContent||'Phi'}).observe($('title'),{childList:true,characterData:true,subtree:true});
const seenSessions=new Map();
let uiMoves=0;
async function open(id){uiMoves++;if(newChat&&!newChat.sent){newChat=null;paintNewChat()}const moving=active!==id;if(active&&active!==id)previousSession=active;if(current)seenSessions.set(current.id,current);active=id;filesPath='';localStorage.phiRemoteSession=id;setDrawer(false);renderList();/* Switching agents: show the cached copy at once (or a clean page), with a short fade, instead of the old chat until the network answers. */if(moving){if(previousSession)saveDraft(previousSession);restoreDraft(id);const was=seenSessions.get(id)||cacheGet(id);current=was||null;if(was)renderChat(true);else{$("messages").innerHTML='';$("title").textContent=sessions.find(x=>x.id===id)?.name||''}const m=$("messages");m.classList.remove('swap');void m.offsetWidth;m.classList.add('swap')}return sync(id)}
/* brook 11-25 (one-cursor protocol): the one read is GET /api/sessions/<id>?after=<cursor> (0 = open; &all=1 = every message).
   It answers {cursor, n, reset?, meta?, changed:[[index, message]…]}. One request per session at a time (a cursor nudge during it runs
   one more after); a failed one (a busy Mac over the relay) tries again until the chat is painted (brook 11-25, phd blank on iPad). */
const syncing=new Map(),syncAgain=new Set(),syncCtl=new Map();
/* GuardFresh (brook 11-27, spec/PhoneSync.tla): fresh=true aborts the read in flight and starts a new one; it never returns the old promise.
   GuardTimeout: a read past its limit (apiRaw) is traced and sent again at once. */
function sync(id,all=false,nudge=false,fresh=false){if(fresh&&syncing.has(id)){syncCtl.get(id)?.abort();syncing.delete(id);syncCtl.delete(id);if(!all)syncAgain.delete(id)}if(syncing.has(id)){if(all)return syncing.get(id).then(()=>sync(id,true));if(nudge)syncAgain.add(id);return syncing.get(id)}const ctl=new AbortController();ctl.at=Date.now();syncCtl.set(id,ctl);const go=(async()=>{for(let wait=1000;;wait=Math.min(wait*2,15000)){if(ctl.signal.aborted)return;const have=current?.id===id?current:seenSessions.get(id)||cacheGet(id);try{const r=await api("/api/sessions/"+encodeURIComponent(id)+(all?'?after=0&all=1':'?after='+(have?.cursor||0)),{signal:ctl.signal});if(ctl.signal.aborted)return;applySync(id,r.reset?null:have,r);phiTrace('Respond');return}catch(e){if(ctl.signal.aborted||e?.aborted)return;if(e?.timeout){phiTrace('Timeout');if(active!==id)return;wait=500;continue}console.warn(e);if(active!==id||e?.status===404)return;await new Promise(r=>setTimeout(r,wait));if(active!==id)return}}})();syncing.set(id,go);go.finally(()=>{if(syncing.get(id)!==go)return;syncing.delete(id);syncCtl.delete(id);if(syncAgain.delete(id)&&active===id)void sync(id)});return go}
/* The state itself is the pure core/sync-state.ts syncState, embedded verbatim (invariant #3, property in tests/remote/web/flow-sync-state-props.test.mjs). */
${String(syncState)}
function applySync(id,have,r){const s=syncState(id,have,r);cachePut(s);if(active!==id){seenSessions.set(id,s);return}const stick=current?.id!==id||nearBottom();current=s;renderChat(stick)}
function imagesHtml(images,label){return (images||[]).map(image=>{const done=loadedImages.get(current.id+':'+image.id);return '<button type="button" class="image-card'+(done?' loaded':'')+'" data-image="'+esc(image.id)+'" aria-label="View '+esc(label)+'">'+(done?'<img src="'+done.url+'" alt="View '+esc(label)+'" style="aspect-ratio:'+done.w+'/'+done.h+'">':'<span>Loading image…</span>')+'</button>'}).join('')}
/* brook 11-05: tool blocks are tinted by state (ok, error, running). One switch expands every block, like Ctrl+O on the Mac (09-chat.ts). */
let expandAll=localStorage.phiExpandAll==='1';queueMicrotask(()=>{document.body.classList.toggle('expand-all',expandAll);$('expandButton')?.setAttribute('aria-pressed',String(expandAll))});
function toolDur(ms){return ms<60000?(ms/1000).toFixed(1)+'s':Math.floor(ms/60000)+'m '+Math.round(ms%60000/1000)+'s'}
`;
