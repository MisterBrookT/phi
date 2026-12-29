// The page's one small menu, at the thing that was pressed: the new chat's folder and thinking level, and the model wherever one is
// chosen (new chat, an open session's footer, the + menu, /model, its key). brook 2026-12-28: the model list is short (shortModels,
// 27-model.ts) and all others come only through the search. An open session's menu also has its thinking levels, Model roles
// (27b-model-roles.ts) and the session's own actions.
export default String.raw`const ncBox=document.createElement('div');ncBox.className='nc-menu';ncBox.id='ncMenu';ncBox.hidden=true;ncBox.tabIndex=-1;ncBox.setAttribute('role','dialog');ncBox.innerHTML='<input type="search" class="nc-search" autocomplete="off" autocapitalize="off" spellcheck="false"><div class="nc-list" role="listbox"></div><div class="nc-end" role="listbox" aria-label="Session"></div>';document.body.append(ncBox);
const [ncFind,ncList,ncEnd]=ncBox.children,NC_FOUND=50,BUSY='Pi is working. Stop it or wait, then try again.';let ncKind='',ncAt=0,ncDir=null,ncNote='',ncAsk=0,ncFor='',ncRead=false,ncTouch=false;
addEventListener('pointerdown',e=>{ncTouch=e.pointerType==='touch'},true);addEventListener('keydown',()=>{ncTouch=false},true);
const ncRow=(act,v,label,sub,on)=>({act,v,label,sub:sub||'',on:!!on}),ncItems=()=>ncBox.querySelectorAll('[role=option]');
const ncModel=(m,on)=>({...ncRow('model',m.id,m.name||m.id,isAutoId(m.id)||!m.id?'':m.id.split('/')[0],on),title:m.id});
function ncModels(q){const s=modelSource(),short=shortModels(s),none=newChat&&!s.models.some(m=>isAutoId(m.id))?[{id:'',name:'Default model'}]:[];
if(!q)return [...none,...short].map(m=>ncModel(m,m.id===s.chosen));
const words=q.split(/\s+/),found=[...new Set([...none,...short,...s.models])].filter(m=>words.every(w=>((m.name||'')+' '+m.id).toLowerCase().includes(w)));if(found.length>NC_FOUND)ncNote=(found.length-NC_FOUND)+' more: type to narrow';return found.slice(0,NC_FOUND).map(m=>ncModel(m,m.id===s.chosen))}
function ncRows(){const q=ncFind.value.trim().toLowerCase(),hit=r=>!q||(r.label+' '+r.sub).toLowerCase().includes(q);
if(ncKind==='model'){ncNote='';return ncModels(q)}
if(ncKind==='session')return [ncRow('menu','model','‹ Model'),...[['rewind','Go back to an earlier message'],['reload','Apply updates, Remote stays on'],['new','Start fresh, asks first'],['compact','Shrink a long conversation']].map(([a,sub])=>ncRow('run',a,actionNames[a],sub))];
if(ncKind==='level')return [ncRow('level','','default','',!newChat.level),...newLevels().map(l=>ncRow('level',l,l,'',l===newChat.level))];
const inside=(ncDir?.folders||[]).map(f=>ncRow('go',f.path,f.name));
if(ncDir&&!ncDir.home)return [...(q?[]:[ncRow('go',ncDir.parent||'','‹ '+(ncDir.parent?shortName(ncDir.parent):'Recent')),ncRow('path',ncDir.path,'Use '+shortName(ncDir.path),shortPath(ncDir.path))]),...inside.filter(hit)];
return [...newFolders().map(p=>ncRow('path',p,shortName(p),shortPath(p),p===newChat.path)).filter(hit),...(q?inside.filter(hit):[ncRow('go','~','Browse folders')])]}
/* Under an open session's models: its thinking levels at one press, Model roles, its actions. */
const ncChips=()=>ncKind==='model'&&!newChat&&!ncFind.value.trim()?(current.thinkingLevels||[]).map(l=>ncRow('level',l,l,'',l===current.thinking)):[];
const ncMore=()=>ncKind==='model'&&!newChat&&!ncFind.value.trim()?[...(ownModels().available?[ncRow('roles','','Model roles','Which model each role uses')]:[]),ncRow('menu','session','Session','Rewind, reload, new chat, compact')]:[];
/* A path in a row: the part before its last folder gives way first, so that folder is always there to read. */
const ncPath=p=>{const s=shortPath(p),i=s.lastIndexOf('/');return '<small><i>'+esc(i<1?'':s.slice(0,i))+'</i><em>'+esc(i<1?s:s.slice(i))+'</em></small>'};
/* A working session keeps its model and level. */const ncBusy=act=>!newChat&&!!current?.busy&&/^(model|level|run)$/.test(act);
function ncPaint(){if(!newChat&&current?.id!==ncFor)return ncMenuClose();const rows=ncRows(),chips=ncChips(),more=ncMore(),all=[...rows,...chips,...more];ncAt=Math.min(ncAt,Math.max(0,all.length-1));
const attrs=(r,i)=>'<button type="button" tabindex="-1" role="option" id="nc'+i+'" data-act="'+r.act+'" data-v="'+esc(r.v)+'" aria-selected="'+(i===ncAt)+'"'+(ncBusy(r.act)?' aria-disabled="true"':'')+(r.on?' data-on':''),title=r=>r.title||(r.v.startsWith('/')?r.v:'');
const row=(r,i)=>attrs(r,i)+' class="nc-row"'+(title(r)?' title="'+esc(title(r))+'"':'')+'><span>'+esc(r.label)+'</span>'+(!r.sub?'':r.v.startsWith('/')?ncPath(r.v):'<small><em>'+esc(r.sub)+'</em></small>')+(r.on?lucideSvg('check',16):/^(go|menu|roles)$/.test(r.act)&&!r.label.startsWith('‹')?lucideSvg('chevron-right',16):'')+'</button>',n=rows.length;
/* Only what changed: a snapshot must not take a row away from under a finger. */const draw=(el,html)=>{if(el.drawn!==html)el.innerHTML=el.drawn=html};
draw(ncList,rows.map(row).join('')+(ncNote||!n?'<p class="nc-note">'+esc(ncNote||'Nothing matches')+'</p>':''));
draw(ncEnd,(!newChat&&current.busy?'<p class="nc-note">'+BUSY+'</p>':'')+(chips.length?'<div class="nc-levels" role="group" aria-label="Thinking level"><small>Thinking</small>'+chips.map((r,i)=>attrs(r,n+i)+' class="nc-level">'+esc(r.label)+'</button>').join('')+'</div>':'')+more.map((r,i)=>row(r,n+chips.length+i)).join(''));
for(const el of [ncFind,ncBox])el.setAttribute('aria-activedescendant','nc'+ncAt);ncPlace()}
const ncShow=()=>ncItems()[ncAt]?.scrollIntoView({block:'nearest'});
/* Under the pressed thing, or over it where there is more room; never under the keyboard. */
const ncFrom=()=>document.querySelector(ncKind==='model'||ncKind==='session'?'[data-nc=model],[data-pf-model]':'[data-nc="'+ncKind+'"]');
function ncPlace(){const at=ncFrom(),b=(at?.getClientRects().length?at:$('form')).getBoundingClientRect(),vv=window.visualViewport,h=vv?vv.height+vv.offsetTop:innerHeight,w=ncBox.offsetWidth,below=h-b.bottom,up=below<Math.min(320,b.top);
Object.assign(ncBox.style,{left:Math.max(12,Math.min(b.left,innerWidth-w-12))+'px',top:up?'auto':b.bottom+6+'px',bottom:up?innerHeight-b.top+6+'px':'auto',maxHeight:Math.max(120,Math.min(ncKind==='model'?600:400,(up?b.top:below)-18))+'px'})}
function ncMenuClose(){if(ncBox.hidden)return;ncBox.hidden=true;ncAsk++;document.querySelector('[aria-expanded]:is([data-nc],[data-pf-model])')?.removeAttribute('aria-expanded')}
/* Closed by a key or a choice: the cursor goes back. On a phone an open session's message box stays as it was: the keyboard would come up. */
function ncDone(){ncMenuClose();if(ncRead)readHere();else if(newChat||!ncTouch)$('input').focus({preventScroll:true})}
/* read: opened by its key while reading, so it goes back to reading. */
function ncMenu(kind,read){const again=!ncBox.hidden&&ncKind===kind;ncMenuClose();if(again||(newChat?newChat.sent:!current||!/^(model|session)$/.test(kind)))return;ncKind=kind;ncAt=0;ncDir=null;ncNote='';ncFor=current?.id||'';ncRead=!!read;ncFind.value='';
const n=kind==='model'?modelSource().models.length:0,what=kind==='folder'?'Search folders':n>SHORT_MODELS?'Search all '+n+' models':'';ncFind.hidden=!what;ncFind.placeholder=what;ncFind.setAttribute('aria-label',what);ncBox.setAttribute('aria-label',{folder:'Folder',model:'Model',level:'Thinking level',session:'Session'}[kind]);
ncBox.hidden=false;ncFrom()?.setAttribute('aria-expanded','true');ncAt=Math.max(0,ncRows().findIndex(r=>r.on));ncPaint();ncShow();
/* By touch the search would put the keyboard over the list: he taps it when he wants it. */if(!ncTouch)(ncFind.hidden?ncBox:ncFind).focus({preventScroll:true});else if(document.activeElement!==$('input')||hardwareKeyboard())ncBox.focus({preventScroll:true});
if(kind==='folder')void readFolders('');if(kind==='model')void readOwnModels()}
/* The Mac's folders: '' = the recent ones and the home folder's own, for the search. */
async function readFolders(path){const ask=++ncAsk;try{const r=await api(pagePath('getFolders')+(path&&path!=='~'?'?path='+encodeURIComponent(path):''));if(r.recent)ncKeep('phiFolders',r.recent.map(f=>f.path));if(newChat&&!newChat.path&&(r.recent?.[0]||r.path)){newChat.path=r.recent?.[0]?.path||r.path;renderChat()}if(ask!==ncAsk)return;ncDir={...r,home:!path};ncNote=''}catch(err){if(ask!==ncAsk)return;ncNote=err.message||'The Mac did not list its folders'}if(!ncBox.hidden&&ncKind==='folder')ncPaint()}
function ncPick(el){if(!el||ncBusy(el.dataset.act))return;const {act,v}=el.dataset;if(act==='go'){ncFind.value='';ncAt=0;ncNote=v?'Loading':'';ncDir=null;ncPaint();void readFolders(v);return}
if(act==='menu')return ncMenu(v,ncRead);if(act==='roles'){ncMenuClose();return showRoles()}if(act==='run'){ncMenuClose();return void runAction(v)}
if(!newChat){if(act==='model')ncDone();return void setSession(act==='model'?'model':'thinking',v)}
if(act==='model')usedModel(v);ncDone();setNew(act,v)}
ncFind.oninput=()=>{ncAt=0;ncPaint();ncShow()};/* A press keeps the focus where it is. */ncBox.onmousedown=e=>{if(e.target!==ncFind)e.preventDefault()};ncBox.onclick=e=>ncPick(e.target.closest('[data-act]'));
ncBox.onkeydown=e=>{if(e.isComposing||e.keyCode===229)return;e.stopPropagation();const n=ncItems().length,step=e.key==='ArrowDown'||keyIs(e,'listDown')?1:e.key==='ArrowUp'||keyIs(e,'listUp')?-1:0;
if(step&&n){e.preventDefault();ncAt=(ncAt+step+n)%n;ncPaint();ncShow()}else if(e.key==='Enter'||e.key===' '&&ncFind.hidden){e.preventDefault();ncPick(ncItems()[ncAt])}else if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();ncDone()}
else if(!ncFind.hidden&&e.target!==ncFind&&e.key.length===1&&!e.metaKey&&!e.ctrlKey&&!e.altKey)ncFind.focus({preventScroll:true})};
/* Before the page's own click handlers: what they open (the + menu's Model) must not be closed by the same click. */
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-nc],[data-pf-model]');if(b){if(b.dataset.nc==='again')$('form').requestSubmit();else if(b.dataset.nc==='there')void open(newChat.there.id);else ncMenu(b.dataset.nc||'model')}else if(!ncBox.contains(e.target))ncMenuClose()},true);
addEventListener('resize',()=>{if(!ncBox.hidden)ncPlace()});window.visualViewport?.addEventListener('resize',()=>{if(!ncBox.hidden)ncPlace()});
`;
