// Terminal page script: the details panel (Otty's inspector): Info, Git, Files, plus custom views (a command in a small
// terminal). The tab list is ui.views [{id, name, hidden, cmd?}], saved with the layout. A plugin adds a view through
// hooks.on('detailsViews', () => [{id, name, render(tabId), requiresTab?}]); plugin views are global unless requiresTab is true.
export default String.raw`
const BUILTIN_VIEWS=[{id:'info',name:'Info'},{id:'board',name:'Board'},{id:'git',name:'Git'},{id:'files',name:'Files'}];
const VIEW_ICON={info:'info',board:'users',git:'git-branch',files:'folder'};
let detailsView,detailsSeq=0;const viewTerms=new Map();
const pluginViews=()=>(hooks.l.detailsViews||[]).flatMap(f=>f()||[]);
function allViews(){ui.views||=BUILTIN_VIEWS.map(v=>({...v}));for(const p of pluginViews())if(!ui.views.some(v=>v.id===p.id))ui.views.push({id:p.id,name:p.name});return ui.views}
const shownViews=()=>allViews().filter(v=>!v.hidden);
function renderDetailTabs(){const strip=$('#dtabs');if(!shownViews().some(v=>v.id===detailsView))detailsView=shownViews()[0]?.id;
  const more=document.createElement('button');more.type='button';more.className='dtab more';more.id='dmore';more.title='Details tabs';more.textContent='⋯';more.onclick=viewsMenu;
  /* Otty: a narrow panel (brook's 188) shows the current tab as a dropdown ("Info ⌄") instead of the strip (CSS @container). */
  const cur=shownViews().find(v=>v.id===detailsView),pick=document.createElement('button');pick.type='button';pick.className='dpick';pick.id='dpick';pick.title='Details tabs';
  pick.innerHTML=(cur?svg(VIEW_ICON[cur.id]||'terminal',14)+'<span>'+esc(cur.name)+'</span>':'')+'<i class="dpick-chev">'+svg('chevron-down',14)+'</i>';
  pick.onclick=e=>{const r=pick.getBoundingClientRect();menu(r.left,r.bottom+4,[...shownViews().map(v=>({text:v.name,on:v.id===detailsView,run:()=>{detailsView=v.id;ui.view=v.id;saveUi(['view']);renderDetailTabs();detailsRefresh()}})),'-',{text:'Edit Tabs...',run:()=>viewsMenu(e)}])};
  strip.replaceChildren(pick,...shownViews().map(v=>{const b=document.createElement('button');b.type='button';b.className='dtab'+(v.id===detailsView?' on':'');b.dataset.key=v.id;b.draggable=true;b.title=v.name;
    b.innerHTML=svg(VIEW_ICON[v.id]||'terminal',14)+'<span>'+esc(v.name)+'</span>';b.onclick=()=>{detailsView=v.id;ui.view=v.id;saveUi(['view']);renderDetailTabs();detailsRefresh()};
    b.oncontextmenu=e=>{e.preventDefault();viewsMenu(e)};return b}),more)}
function viewsMenu(e){const save=()=>{saveUi(['views']);renderDetailTabs();detailsRefresh()};
  menu(e.clientX,e.clientY+8,[{label:'Show'},...allViews().map(v=>({text:v.name,on:!v.hidden,run:()=>{v.hidden=!v.hidden;save()}})),'-',{text:'Add View...',run:addView},
    ...allViews().filter(v=>v.cmd).map(v=>({text:'Remove '+v.name,run:()=>{ui.views=ui.views.filter(x=>x!==v);save()}}))])}
function addView(){const f=document.createElement('form');f.className='addview';
  f.innerHTML='<input name="name" placeholder="Name" required><input name="cmd" placeholder="Command, e.g. htop or git log --oneline" required><button>Add</button>';
  f.onsubmit=e=>{e.preventDefault();const id='v'+Date.now().toString(36);ui.views.push({id,name:f.elements.name.value.trim(),cmd:f.elements.cmd.value.trim()});detailsView=id;saveUi(['views']);f.remove();renderDetailTabs();detailsRefresh()};
  f.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape')f.remove()};$('#dbody').before(f);f.elements.name.focus()}
const openOnMac=(app,p)=>api('/api/term/open',{method:'POST',body:{app,path:p}}).catch(()=>{});
function action(icon,text,fn){const b=document.createElement('button');b.type='button';b.className='act';b.innerHTML=svg(icon,14)+'<span>'+text+'</span>';b.onclick=fn;return b}
function section(name){const s=document.createElement('section');s.innerHTML='<h4>'+name+'</h4>';return s}
async function infoView(id){const d=await api('/api/term/tabs/'+id+'/info'),out=[],wd=section('Working Directory');
  const p=document.createElement('div');p.className='cwd';p.textContent=tilde(d.cwd,home);p.title=d.cwd;
  wd.append(p,action('copy','Copy Path',()=>navigator.clipboard?.writeText(d.cwd)),action('folder','Reveal in Finder',()=>openOnMac('finder',d.cwd)),action('square-arrow-out-up-right','Open in VS Code',()=>openOnMac('Visual Studio Code',d.cwd)));out.push(wd);
  if(d.session){const s=section('Pi');s.insertAdjacentHTML('beforeend','<div class="kv"><span>Session</span><span>'+esc(d.session.name||d.session.id.slice(0,8))+'</span></div>'
    +(d.session.parent?'<div class="kv"><span>Started by</span><span>'+esc(d.session.parentName||d.session.parent.slice(0,8))+'</span></div>':''));
    s.append(action('copy','Copy Session ID',()=>navigator.clipboard?.writeText(d.session.id)));out.push(s)}
  /* brook 12-20 (outputs): what the session made (session/outputs.ts, from the hub's snapshot); hidden when empty. A file opens in
     the file tab (hooks 'openPath'), a link through the page's link path (termLink: the web tab). */
  const outs=d.session?(await api('/api/sessions/'+encodeURIComponent(d.session.id)+'?outputs=1').catch(()=>null))?.outputs||[]:[];
  if(outs.length){const o=section('Outputs');o.dataset.sec='outputs';for(const x of outs){const r=document.createElement('div');r.className='frow out';r.dataset.kind=x.kind;r.title=x.url||x.path||'';
    r.innerHTML='<span class="chev"></span>'+svg(x.url?'globe':'file',13)+'<span>'+esc(x.title)+'</span>';
    r.onclick=e=>x.url?termLink(x.url,e):hooks.run('openPath',x.path);o.append(r)}out.push(o)}
  const pr=section('Process');for(const x of d.procs)pr.insertAdjacentHTML('beforeend','<div class="proc"><i></i><b>'+esc(x.comm)+'</b><span>'+x.pid+'</span><span>'+esc(x.etime)+'</span></div>');
  const po=section('Ports');po.insertAdjacentHTML('beforeend',d.ports.length?d.ports.map(x=>'<div class="kv"><span>'+esc(x)+'</span></div>').join(''):'<div class="muted">No listening ports</div>');
  out.push(pr,po);return out}
async function gitView(id){const g=await api('/api/term/tabs/'+id+'/git');
  if(!g.repo)return[Object.assign(document.createElement('div'),{className:'muted',textContent:'Not a git repository'})];
  const s=section('Branch');s.insertAdjacentHTML('beforeend','<div class="branch">'+svg('git-branch',13)+' '+esc(g.branch)+'</div>');
  const c=section('Changes ('+g.files.length+')');c.insertAdjacentHTML('beforeend',g.files.length?g.files.map(f=>'<div class="gfile"><span class="st st-'+esc(f.status[0])+'">'+esc(f.status)+'</span><span>'+esc(f.path)+'</span></div>').join(''):'<div class="muted">Clean</div>');
  return[s,c]}
async function filesView(id){const tree=document.createElement('div');tree.className='tree';
  const fill=async(box,dir,depth)=>{const got=await api('/api/term/tabs/'+id+'/files?dir='+encodeURIComponent(dir)),entries=got.entries;
    for(const e of entries){const r=document.createElement('div');r.className='frow';r.style.paddingLeft=4+depth*12+'px';
      r.innerHTML=(e.dir?'<span class="chev">'+svg('chevron-right',10)+'</span>':'<span class="chev"></span>')+svg(e.dir?'folder':'file',13)+'<span>'+esc(e.name)+'</span>';
      const kids=document.createElement('div');kids.hidden=true;
      if(e.dir)r.onclick=async()=>{kids.hidden=!kids.hidden;r.classList.toggle('open',!kids.hidden);if(!kids.hidden&&!kids.childElementCount)await fill(kids,dir+'/'+e.name,depth+1)};
      /* A file opens through hooks 'openPath' (the file tab kind), when one is there. */
      else r.onclick=()=>hooks.run('openPath',got.dir+'/'+e.name);
      box.append(r,kids)}};
  await fill(tree,'.',0);return[tree]}
/* brook 12-13 (phi-personal docs/agents.md step 6): Board: the selected tab's session's group as a tree (core/js/07b-board-tree.ts, the
   same as today's page), with roles, run states, todos and what waits on brook; a plain terminal tab shows every group. */
async function boardView(id){const b=sideBoard||await api('/api/groups').catch(()=>null),t=sideItems.find(x=>x.id===id),el=document.createElement('div');el.className='board-tree';
  el.innerHTML=b?boardTreeHtml(boardTree(b,t?.session?.id)):'<div class="muted">No board</div>';
  el.onclick=e=>{const r=e.target.closest('[data-session]'),row=r&&sideItems.find(x=>x.session?.id===r.dataset.session);if(row)row.outside?openOutside(row):activate(row.id)};return[el]}
async function customView(v,id){const cwd=(await api('/api/term/tabs/'+id)).cwd,key=v.id+':'+cwd;let t=viewTerms.get(key);
  if(!t){t={el:document.createElement('div')};t.el.className='vterm';viewTerms.set(key,t);void mountViewTerm(t.el,v.cmd,cwd)}return[t.el]}
async function mountViewTerm(el,cmd,cwd){const {id}=await api('/api/term/tabs',{method:'POST',body:{cmd,cwd,view:true}}),{t,fit}=await makeTerm(11);
  const tab={id,el,t,fit,view:true};t.open(el);t.onData(d=>sendInput(tab,d));connectTab(tab);new ResizeObserver(()=>sendSize(tab)).observe(el)}
async function detailsRefresh(){const id=active,my=++detailsSeq,v=allViews().find(x=>x.id===detailsView),p=pluginViews().find(x=>x.id===detailsView);
  if(!v||(!id&&(!p||p.requiresTab))){const b=$('#dbody');delete b.dataset.view;return b.replaceChildren()}
  let nodes;try{nodes=p?[await p.render(id)]:v.cmd?await customView(v,id):await{info:infoView,board:boardView,git:gitView,files:filesView}[v.id](id)}catch{return}
  /* The same nodes again (a plugin view that keeps its own): leave them, so a textarea in it keeps focus (12-19). */
  if(my===detailsSeq){const b=$('#dbody');b.dataset.view=v.id;if(nodes.length===b.childNodes.length&&nodes.every((n,i)=>b.childNodes[i]===n))return;b.replaceChildren(...nodes)}}
function mountDetails(){const el=$('#details');el.innerHTML='<div class="dtabs" id="dtabs" data-axis="x" data-tauri-drag-region="deep"></div><div class="dbody" id="dbody"></div>';detailsView=ui.view||'info';
  draggable($('#dtabs'),'.dtab[draggable]',(from,before)=>{const v=ui.views.find(x=>x.id===from),rest=ui.views.filter(x=>x!==v),at=before?rest.findIndex(x=>x.id===before):rest.length;
    rest.splice(at<0?rest.length:at,0,v);ui.views=rest;saveUi(['views']);renderDetailTabs()});renderDetailTabs()}
`;
