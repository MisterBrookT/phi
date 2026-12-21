// Terminal page script: the sidebar (Otty's tabs panel). One row per tab, plus pi sessions running outside the page;
// groups, worker nesting, drag, rename / prefix by right-click.
export default String.raw`
let sideItems=[],home='';const sideSpaceRedraw=()=>sideRender();
function sideRender(){
  const list=$('#rows'),act=active;if(!list||list.querySelector('input.rename'))return;
  if(act)ui.seen[act]=Date.now();
  if(sideSpace&&sideBoard&&!sideSpaces().some(x=>x.name===sideSpace))sideSpace='';
  /* brook 12-19 (Spaces on the new page, core/js/07-side-model.ts): the strip on top; a space lists only its sessions
     (rows without a session, plain terminals and file or web tabs, stay in All). */
  const strip=$('#spaces');if(strip)strip.innerHTML=spaceStripHtml().replace(/^<div class="spaces"[^>]*>|<\/div>$/g,'');
  const shown=sideItems.filter(t=>!sideSpace||(t.session&&inSpace(t.session)));
  if(sideSpace&&!shown.length){const p=document.createElement('p');p.className='space-empty';p.textContent='No sessions in '+sideSpace+'. Move one here from its right-click menu.';list.replaceChildren(p);$('#wtitle').textContent=titleOf(act);document.title=titleOf(act)||'phi';return}
  sideKeep(list,sideRows(shown,ui).map(r=>{
    const d=document.createElement('div');d.dataset.key=r.key;
    if(r.kind==='header'){d.className='ghead'+(r.collapsed?' collapsed':'');d.dataset.group=r.id;d.innerHTML='<span class="chev">'+svg('chevron-right',10)+'</span><span>'+esc(r.label)+'</span>'+(r.parts||[]).map(sidePartHtml).join('');d.onclick=()=>sideToggle(r.key);return d}
    const t=r.item,attention=!t.running&&t.id!==act&&t.doneAt>(ui.seen[t.id]||0);
    d.className='row'+(t.id===act?' on':'')+(r.depth?' child':'')+(t.outside?' outside':'');d.draggable=!t.outside||!!t.session;d.dataset.id=t.id;d.style.setProperty('--depth',r.depth);
    if(t.session)d.dataset.session=t.session.id;if(r.head){d.dataset.group=r.group;d.classList.add('head')}
    /* brook 12-19 (hub-stability): a session the hub marks stale (its Pi alive but quiet) keeps its place and its children, dim. */
    if(t.session&&sideBoard?.sessions?.some(x=>x.id===t.session.id&&x.stale)){d.classList.add('stale');d.style.opacity='.5';d.title=d.title||'Not responding: its Pi is still running'}
    d.title=t.outside?'Running outside this page: open it here':tabTitle(t,ui);
    const part={icon:()=>KIND_ICONS[t.kind]?'<span class="kind-ic">'+svg(KIND_ICONS[t.kind],14)+'</span>':'',name:()=>'<span class="title">'+esc(tabTitle(t,ui))+'</span>',
      busy:()=>t.running?'<span class="badge spin" title="Running"></span>':attention?'<span class="badge dot" title="Finished"></span>':''};
    d.innerHTML=(r.children?'<span class="twisty'+(r.collapsed?' collapsed':'')+'">'+svg('chevron-right',10)+'</span>':'')+r.parts.map(p=>part[p.k]?part[p.k]():sidePartHtml(p)).join('');
    d.onclick=e=>{if(e.target.closest('.twisty'))return sideToggle(r.key);t.outside?openOutside(t):activate(t.id)};
    d.oncontextmenu=e=>{e.preventDefault();t.outside?sessionMenu(e,t):tabMenu(e,t)};
    return d}));
  /* The window title is the active tab's name, centred in the title bar (Otty): the Mac app shows document.title itself. */
  $('#wtitle').textContent=titleOf(act);document.title=titleOf(act)||'phi'}
const titleOf=id=>{const t=sideItems.find(x=>x.id===id);return t?tabTitle(t,ui):''};
const sideToggle=key=>{ui.collapsed[key]=!ui.collapsed[key];saveUi(['collapsed']);sideRender()};
const setName=(id,mode,text)=>{if(text)ui.names[id]={mode,text};else delete ui.names[id];saveUi(['names']);sideRender()};
function editName(id,mode){const row=$('#rows .row[data-id="'+id+'"]'),span=row?.querySelector('.title');if(!span)return;
  const inp=document.createElement('input');inp.className='rename';inp.value=ui.names[id]?.mode===mode?ui.names[id].text:'';inp.placeholder=mode==='name'?'Tab name':'Prefix';
  span.replaceWith(inp);inp.focus();inp.select();let done=false;
  const finish=save=>{if(done)return;done=true;inp.remove();save?setName(id,mode,inp.value.trim()):sideRender()};
  inp.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter')finish(true);if(e.key==='Escape')finish(false)};inp.onblur=()=>finish(true)}
/* A pi session opens as its own screen (terminal) on click; right-click offers the other kinds that can show a session. */
/* Move a session between spaces: one item per other space, a new one, and out of its space (today's page: its ⋯ menu). */
function spaceItems(t){const id=t.session?.id;if(!id)return[];const now=sideBoard?.sessions?.find(x=>x.id===id)?.space||'';
  return['-',{label:'Space'},...sideSpaces().filter(x=>x.name!==now).map(x=>({text:'Move to '+x.name,run:()=>void sideMoveSpace(id,x.name)})),
    {text:'New Space...',run:()=>{const n=(prompt('New space name')||'').trim();if(n)void sideMoveSpace(id,n)}},...(now?[{text:'Remove from '+now,run:()=>void sideMoveSpace(id,'')}]:[])]}
function sessionMenu(e,t){menu(e.clientX,e.clientY,[{text:'Open as Terminal',run:()=>openSessionAs(t,'terminal')},...(tabKinds.has('chat')?[{text:'Open as Chat',run:()=>openSessionAs(t,'chat')}]:[]),...spaceItems(t)])}
function tabMenu(e,t){menu(e.clientX,e.clientY,[{text:'Rename Tab...',run:()=>editName(t.id,'name')},{text:'Set Prefix...',run:()=>editName(t.id,'prefix')},
  {text:'Reset Title',run:()=>setName(t.id,null,'')},...spaceItems(t),'-',{text:'Close Tab',run:()=>closeTab(t.id)}])}
const setUiKey=(k,v)=>()=>{ui[k]=v;if(k==='sort'&&v==='manual')ui.order=tabOrder(sideItems.filter(t=>!t.outside),{...ui,sort:'created'}).map(t=>t.id);saveUi([k,'order']);sideRender()};
function groupMenu(e){menu(e.clientX,e.clientY+10,[{label:'Group'},{text:'No Grouping',on:ui.group==='none',run:setUiKey('group','none')},
  {text:'By Project',on:ui.group==='project',run:setUiKey('group','project')},{text:'By Date',on:ui.group==='date',run:setUiKey('group','date')},
  ...(sideConfigs.size?['-',{label:'Sidebar'},...[SIDE_PHI,...[...sideConfigs.values()].filter(c=>!c.pages||c.pages.includes('v2'))].map(c=>({text:c.label||c.id,on:sideConfig(ui)===c,run:setUiKey('side',c.id)}))]:[]),
  '-',{label:'Order'},{text:'Created Time',on:ui.sort==='created',run:setUiKey('sort','created')},{text:'Updated Time',on:ui.sort==='updated',run:setUiKey('sort','updated')},
  {text:'Manual',on:ui.sort==='manual',run:setUiKey('sort','manual')}])}
/* + : a new terminal, or a menu of every kind that offers a new tab here (a kind's plus label, docs/page-plugins.md). */
function plusMenu(e){const extra=kindsHere().filter(k=>k.plus&&k.id!==defaultKind());if(!extra.length)return void newTab();
  const r=e.currentTarget.getBoundingClientRect();menu(r.left,r.bottom+4,[{text:'New '+(tabKinds.get(defaultKind())?.label||'Tab'),run:()=>newTab()},...extra.map(k=>({text:k.plus,run:()=>newTab({},k.id)}))])}
function mountSidebar(){
  const el=$('#side');el.innerHTML='<div class="side-top" data-tauri-drag-region="deep"><button type="button" class="icon-btn" id="group-btn" title="Group & Sort Tabs" aria-label="Group and sort tabs">'+svg('list-filter')+'</button><button type="button" class="icon-btn" id="side-new" title="New tab" aria-label="New tab">'+svg('plus')+'</button></div><div class="spaces" id="spaces" role="tablist" aria-label="Spaces"></div><div class="rows" id="rows" role="list"></div>';
  sideSpaceEvents($('#spaces'),()=>sideItems.find(x=>x.id===active)?.session?.id);
  $('#group-btn').onclick=groupMenu;$('#side-new').onclick=e=>plusMenu(e);
  el.addEventListener('contextmenu',e=>{if(!e.target.closest('.row')){e.preventDefault();groupMenu(e)}});
  /* Dragging switches to manual order (Otty: "Manual is set implicitly by dragging"). */
  sideGroupDrop($('#rows'),sideRender);
  draggable($('#rows'),'.row[draggable=true]',(fromKey,beforeKey)=>{if(sideItems.find(t=>'tab:'+t.id===fromKey)?.outside)return;const ids=tabOrder(sideItems.filter(t=>!t.outside),ui).map(t=>t.id),id=fromKey.slice(4),rest=ids.filter(x=>x!==id);
    const at=beforeKey?rest.indexOf(beforeKey.slice(4)):rest.length;rest.splice(at<0?rest.length:at,0,id);ui.order=rest;ui.sort='manual';saveUi(['order','sort']);sideRender()})}
/* Sidebar data: the page's tabs, and pi sessions the hub's state shows running outside the page (Otty, tmux). */
function sideSet(meta){sideItems=[...(meta.tabs||[]),...kindsHere().flatMap(k=>k.rows?.()||[]),...(meta.sessions||[]).map(s=>{const b=sideBoard?.sessions?.find(x=>x.id===s.id);return {id:s.id,outside:true,created:s.started||0,updated:s.started||0,cwd:s.cwd,folder:(s.cwd||'').split('/').pop(),program:'pi',running:!!s.busy,doneAt:0,session:{id:s.id,name:s.name,parent:s.parent||b?.parent,role:b?.role,repo:b?.repo,area:b?.area}}})];sideRender()}
`;
