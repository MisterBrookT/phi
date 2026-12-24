// brook 12-13 (phi-personal docs/agents.md "Two tiers, the board, the sidebar"): the sidebar is configurable, one code path
// for both pages. This piece is in today's page (before core/js/08-sessions.ts) and in the new page (after
// term/script/01-core.ts); each page turns its own list into items, picks a config, calls sideModel and draws the rows.
// No DOM at load: tests run it with new Function (tests/remote/web/core/js/07-side-model.test.mjs).
//   item:   { id, session?: { id, parent? }, busy?, running?, ... } (anything else the page draws)
//   config: { id, label?, default?, board?, pages?, levels, nest, parts, sort?, filter? }
//     levels: [{ key(item, x) -> header key | null, header?(key, items, x) -> label | { label, parts }, head? }]: one header
//             row per key, in first-seen order; a null key = no header. Levels nest (level 1 inside level 0, ...).
//             head: true (brook 12-14, "ml / ml" drawn twice): the key is a session id and that session's row IS the header
//             (row.head = true, its busy and needs-you on it, its group's other rows indented under it); rows with a null
//             key come after every group.
//     nest:   true | (item, x) -> bool: the row sits under the row of the session it names as parent (collapsible).
//     parts:  ['icon', 'name', 'role', 'run', 'asks', 'busy', ...] in row order; the data parts (role, run, asks, or a
//             function) get their text here; the page draws the rest (icon, name, busy, count) its own way.
//     sort(a, b, x), filter(item, x): order and keep.
//   x: what a config sees: { board, info(item) -> the board's session, parentId(item), runs(item) -> its running runs }.
// No todo part (brook 12-14: todo counts on rows were "so ugly"; the todo bar and the inspector show todos).
// The board (GET /api/groups, event `groups`, plugins/remote/hub/groups.ts) is the one source of truth: its parent
// (brook's drag included) wins over the item's own.
export default String.raw`
let sideBoard=null,sharedSideLayout=null;
function applySharedUi(r){
  if(r.problem)console.warn(r.problem);
  if(typeof r.css==='string'){let el=document.getElementById('local-theme-css');if(!el){el=document.createElement('style');el.id='local-theme-css';document.head.append(el)}if(el.textContent!==r.css)el.textContent=r.css}
  if(sharedSideLayout!==r.sidebar){sharedSideLayout=r.sidebar??null;sideSpaceRedraw()}
}
const sideConfigs=new Map();
/* brook 12-20 (two worker rows both read "phi-personal"): a session brook did not name, with a task label on the board
   (board.labels, hub groups.ts: its helper task), shows the label; a named session keeps its name. Both pages. */
function sideName(id,name,named,board=sideBoard){const l=!named&&id?board?.labels?.[id]:'';return l||name||''}
/* A plugin registers a config: sideConfigAdd({id, label, default?, pages?: ['v1','v2'], board?: true, levels, nest, parts, sort?, filter?}). */
function sideConfigAdd(c){sideConfigs.set(c.id,c)}
/* The plugin config for this page: the one picked by id, else (nothing picked) the one marked default (true, or a function of the board). null = the page's own. */
function sidePick(page,id){const here=[...sideConfigs.values()].filter(c=>!c.pages||c.pages.includes(page));return here.find(c=>c.id===id)||(id==null?here.find(c=>typeof c.default==='function'?c.default(sideBoard):c.default):null)||null}
const SIDE_PARTS={
  role:(t,x)=>{const r=x.info(t)?.role;return r&&r!=='pi'?r:''},
  run:(t,x)=>x.runs(t).map(r=>r.label).join(', '),
  asks:(t,x)=>x.info(t)?.asks?'needs you':''};
function sideContext(board,extra){const bs=new Map((board?.sessions||[]).map(s=>[s.id,s])),runs=board?.runs||[];
  const info=t=>t?.session?.id?bs.get(t.session.id):undefined;
  return{board,info,parentId:t=>{const s=info(t);return s?s.parent:t?.session?.parent},runs:t=>t?.session?.id?runs.filter(r=>r.session===t.session.id&&r.status==='running'):[],...extra}}
function sideParts(names,t,x){return(names||[]).map(k=>typeof k==='function'?{k:'custom',text:k(t,x)||''}:{k,text:SIDE_PARTS[k]?SIDE_PARTS[k](t,x)||'':''}).filter(p=>!(p.k in SIDE_PARTS||p.k==='custom')||p.text)}
/* The rows: headers {kind:'header', level, id, key, label, parts?, collapsed} and rows {kind:'row', item, depth, key, children, collapsed, parts, head?}. */
function sideModel(items,cfg,ctx={}){
  const col=ctx.collapsed||{},x=sideContext(ctx.board||null,ctx);
  let list=items.filter(t=>!cfg.filter||cfg.filter(t,x));if(cfg.sort)list=[...list].sort((a,b)=>cfg.sort(a,b,x));
  const bySession=new Map(list.filter(t=>t.session).map(t=>[t.session.id,t])),nests=t=>cfg.nest===true||typeof cfg.nest==='function'&&cfg.nest(t,x);
  const parentOf=t=>{if(!nests(t))return null;const p=x.parentId(t),row=p&&bySession.get(p);return row&&row!==t?row:null},kids=new Map(),out=[];
  for(const t of list){const p=parentOf(t);if(p)(kids.get(p.id)||kids.set(p.id,[]).get(p.id)).push(t)}
  const row=(t,depth,seen,more=0,head)=>{if(seen.has(t.id))return;seen.add(t.id);const c=kids.get(t.id)||[],key='tab:'+t.id;
    out.push({kind:'row',item:t,depth,children:c.length+more,collapsed:!!col[key],key,parts:sideParts(cfg.parts,t,x),...(head?{head:true,group:head}:{})});if(!col[key])for(const k of c)row(k,depth+1,seen)};
  const level=(rows,i,path)=>{const L=cfg.levels?.[i];if(!L){const seen=new Set();for(const t of rows)row(t,0,seen);return}
    const groups=new Map();for(const t of rows){const g=L.key(t,x);(groups.get(g)||groups.set(g,[]).get(g)).push(t)}
    if(L.head){const rest=groups.get(null)||groups.get(undefined)||[];for(const [g,sub] of groups){if(g==null)continue;const h=sub.find(t=>t.session?.id===g);
        if(!h){level(sub,i+1,path);continue}const seen=new Set(),others=sub.filter(t=>t!==h);row(h,0,seen,others.length,g);if(!col['tab:'+h.id])for(const t of others)row(t,1,seen)}
      if(rest.length)level(rest,i+1,path);return}
    for(const [g,sub] of groups){if(g==null){level(sub,i+1,path);continue}
      const key='group:'+(path?path+'/':'')+g,h=L.header?L.header(g,sub,x):g;
      out.push({kind:'header',level:i,id:g,key,collapsed:!!col[key],...(typeof h==='object'&&h?h:{label:String(h)})});if(!col[key])level(sub,i+1,path?path+'/'+g:String(g))}};
  level(list.filter(t=>!parentOf(t)),0,'');return out}
/* A data part as both pages draw it: a small quiet span (role, run state, needs you). */
/* brook 12-20 (the running ring jittered): a list redraw keeps every node that did not change, so a busy row's spinner is
   never rebuilt and its rotation never restarts. Rows match by data-key, else by position; a changed element stays, takes the
   new attributes and click handlers, and does the same for its children. Both pages draw their lists through it. */
function sideKeep(box,next){const old=[...box.childNodes],byKey=new Map(),used=new Set();for(const o of old)if(o.nodeType===1&&o.dataset.key)byKey.set(o.dataset.key,o);
  next.forEach((n,i)=>{const key=n.nodeType===1&&n.dataset.key,c=key?byKey.get(key):old[i]&&!(old[i].nodeType===1&&old[i].dataset.key)?old[i]:null;
    const pick=c&&!used.has(c)&&c.nodeName===n.nodeName?sideKeepNode(c,n):n;used.add(pick);const at=box.childNodes[i];if(at!==pick)box.insertBefore(pick,at||null)});
  while(box.childNodes.length>next.length)box.lastChild.remove();
  /* A spinner that is new anyway (a new busy row, a row that moved) turns in the one phase of the page clock: no jump. */
  for(const a of box.getAnimations?.({subtree:true})||[])if(a.animationName==='spin'&&a.startTime!==0)a.startTime=0}
function sideKeepNode(o,n){if(o.nodeType!==1){if(o.data!==n.data)o.data=n.data;return o}o.onclick=n.onclick;o.oncontextmenu=n.oncontextmenu;if(o.outerHTML===n.outerHTML)return o;
  for(const a of [...o.attributes])if(!n.hasAttribute(a.name))o.removeAttribute(a.name);for(const a of n.attributes)if(o.getAttribute(a.name)!==a.value)o.setAttribute(a.name,a.value);
  sideKeep(o,[...n.childNodes]);return o}
const sidePartHtml=p=>p.text?'<span class="part part-'+esc(p.k)+'">'+esc(p.text)+'</span>':'';
/* Drag a session row ([data-session]) onto a group header ([data-group]): POST /api/groups/parent, then draw with the answer. */
function sideGroupDrop(box,redraw){let from='';
  box.addEventListener('dragstart',e=>{from=e.target.closest?.('[data-session]')?.dataset.session||''});
  box.addEventListener('dragend',()=>{from='';box.querySelectorAll('.drop-in').forEach(h=>h.classList.remove('drop-in'))});
  box.addEventListener('dragover',e=>{const h=from&&e.target.closest?.('[data-group]');box.querySelectorAll('.drop-in').forEach(x=>x!==h&&x.classList.remove('drop-in'));if(!h||h.dataset.group===from)return;e.preventDefault();h.classList.add('drop-in')});
  box.addEventListener('drop',e=>{const h=from&&e.target.closest?.('[data-group]');if(!h)return;e.preventDefault();e.stopImmediatePropagation();const session=from;from='';h.classList.remove('drop-in');
    if(h.dataset.group!==session)void sideSetParent(session,h.dataset.group).then(redraw)})}
async function sideSetParent(session,parent){try{sideBoard=await pageApi('postGroupsParent',[],'',{body:JSON.stringify({session,parent,caller:'web'})})}catch(e){(typeof composerStatus==='function'?composerStatus:console.warn)(String(e?.message||e))}}
/* brook 12-18 (Otty's Spaces): named sets of sessions from the board (sideBoard.spaces, hub groups.ts). A strip on top
   switches the list to one space (localStorage phiSpace, '' = all); + makes a space with the open session in it; a
   double-click renames one; a session's ⋯ menu moves it. An empty space says how to bring a session in. One copy for both pages
   (brook 12-19, v2 audit): each page defines sideSpaceRedraw() and wires its list box with sideSpaceEvents(box, currentSessionId). */
let sideSpace=(()=>{try{return localStorage.phiSpace||''}catch{return ''}})();
const sideSpaces=()=>sideBoard?.spaces||[];
function spaceStripHtml(){const sp=sideSpaces();if(!sp.length&&!sideSpace)return '<div class="spaces" role="tablist" aria-label="Spaces"><button type="button" class="space-add" data-space-add aria-label="New space" title="New space with this session">+ Space</button></div>';
  const tab=(n,l)=>'<button type="button" role="tab" class="space'+(n===sideSpace?' on':'')+'" aria-selected="'+(n===sideSpace)+'" data-space="'+esc(n)+'">'+esc(l)+'</button>';
  return '<div class="spaces" role="tablist" aria-label="Spaces">'+tab('','All')+sp.map(s=>tab(s.name,s.name)).join('')+'<button type="button" class="space-add" data-space-add aria-label="New space" title="New space with this session">+</button></div>'}
function inSpace(s){if(!sideSpace)return true;return sideSpaces().find(x=>x.name===sideSpace)?.members.includes(s.id)}
async function sideMoveSpace(session,space){try{sideBoard=await pageApi('postGroupsSpace',[],'',{body:JSON.stringify({session,space})});sideSpaceRedraw()}catch(e){composerStatus(String(e?.message||e))}}
function pickSpace(n){sideSpace=n;try{localStorage.phiSpace=n}catch{}sideSpaceRedraw()}
/* The strip's clicks on a page's list box: a space picks it, + makes one with the page's open session in it, a double-click renames. */
function sideSpaceEvents(box,current){box.addEventListener('click',e=>{const t=e.target.closest('[data-space]');if(t){e.stopImmediatePropagation();return pickSpace(t.dataset.space)}
  if(e.target.closest('[data-space-add]')){e.stopImmediatePropagation();const n=(prompt('New space name')||'').trim(),id=current();if(n&&id){sideSpace=n;try{localStorage.phiSpace=n}catch{}void sideMoveSpace(id,n)}}},true);
  box.addEventListener('dblclick',async e=>{const t=e.target.closest('[data-space]');if(!t||!t.dataset.space)return;const to=(prompt('Rename space',t.dataset.space)||'').trim();if(!to||to===t.dataset.space)return;
    try{sideBoard=await pageApi('postGroupsSpace',[],'',{body:JSON.stringify({from:t.dataset.space,to})});pickSpace(to)}catch(err){composerStatus(String(err?.message||err))}})}
`;
