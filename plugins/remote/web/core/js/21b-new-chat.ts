// The new chat (brook 2026-12-27: "+ opens a page at once ... the folder, the message box, model and thinking level under it").
// It draws only from what this browser knows, so nothing waits for the Mac; the first send starts Pi. The page picks the new
// session's id (hub/page-start.ts) and opens that session only. Its text lives in the drafts under 'new', and a message on its way
// in localStorage phiStarts, so leaving, a reload or a failed start never loses it.
export default String.raw`let newChat=null;const NEW_DRAFT='new',ALL_LEVELS=['off','minimal','low','medium','high','xhigh','max'];
const ncStored=(k,d)=>{try{return JSON.parse(localStorage[k])??d}catch{return d}},ncKeep=(k,v)=>{try{localStorage[k]=typeof v==='string'?v:JSON.stringify(v)}catch{}};
const shortName=p=>shortPath(p).split('/').filter(Boolean).pop()||'/';
/* The newest session this browser knows that lists its models. */
const modelsFrom=()=>[current,...[...seenSessions.values()].reverse()].find(s=>s?.models?.length)||ncStored('phiSIdx',[]).map(cacheGet).find(s=>s?.models?.length);
function newFolders(){const seen=new Set();return [newChat?.path,...ncStored('phiFolders',[]),...sessions.map(s=>s.cwd)].filter(p=>p&&!seen.has(p)&&seen.add(p))}
function paintNewChat(){document.body.classList.toggle('new-chat',!!newChat);document.body.classList.toggle('new-chat-ask',!!newChat&&!newChat.sent);if(!newChat)ncMenuClose();renderPiFooter();hooks.run('newChat')}
/* The last chosen model while it is offered, else Auto; '' = no Auto on that Mac, or no session told this browser its models: Pi takes its own default. */
const newModelId=models=>models.some(m=>m.id===localStorage.phiLastModel)?localStorage.phiLastModel:models.some(m=>m.id===autoModelId(models))?autoModelId(models):'';
function newSession(){setDrawer(false);sheet('');if(newChat&&!newChat.sent){$('input').focus({preventScroll:true});return}
if(active){saveDraft(active);previousSession=active}const from=modelsFrom(),models=(from?.models||[]).filter(m=>!m.missing);if(current)seenSessions.set(current.id,current);
newChat={path:localStorage.phiLastFolder||current?.cwd||'',sent:'',models,model:newModelId(models),level:localStorage.phiLastLevel||'',from};newChat.path||=newFolders()[0]||'';
current=null;active='';restoreDraft(NEW_DRAFT);$('input').focus({preventScroll:true});renderChat();renderList();if(!newChat.path)void readFolders('')}
function newChatHtml(){const n=newChat;if(n.sent)return '<div class="msg user pending"><div class="bubble">'+esc(n.sent)+'</div><span class="send-state" data-state="starting">Starting Pi in '+esc(shortName(n.path))+'</span></div>';
return '<div class="nc"><h1>What do you want to do?</h1><p class="nc-in">Work in <button type="button" class="nc-pick" data-nc="folder" aria-haspopup="dialog" title="'+esc(n.path)+'"><b>'+(n.path?esc(shortName(n.path)):'Choose a folder')+'</b>'+lucideSvg('chevron-down',16)+'</button></p>'+(n.why?'<p class="nc-why" role="alert"><span>Pi did not start: '+esc(n.why)+'</span><button type="button" class="nc-pick" data-nc="again"><b>Try again</b></button></p>':'')+'</div>'}
const newModelName=()=>!newChat.model?'Default model':newChat.models.find(m=>m.id===newChat.model)?.name||autoModelName(newChat);
/* On its way: what it starts with, no longer a choice. */
const newChatFoot=()=>newChat.sent?'<div class="pf-row nc-foot nc-set"><span>'+esc(newModelName())+'</span>'+(newChat.level?'<span>Thinking: '+esc(newChat.level)+'</span>':'')+'</div>':'<div class="pf-row nc-foot"><button type="button" class="nc-pick" data-nc="model" aria-haspopup="dialog"><span>'+esc(newModelName())+'</span>'+lucideSvg('chevron-down',16)+'</button>'+(newChat.model?'<button type="button" class="nc-pick" data-nc="level" aria-haspopup="dialog" aria-label="Thinking: '+esc(newChat.level||'default')+'">'+(newChat.level?'<span><i>Thinking: </i>'+esc(newChat.level)+'</span>':'<span>Thinking<i>: default</i></span>')+lucideSvg('chevron-down',16)+'</button>':'')+'</div>';
const newLevels=()=>newChat.from?.selectedModel===newChat.model&&newChat.from.thinkingLevels?.length?newChat.from.thinkingLevels:ALL_LEVELS;
function setNew(k,v){newChat[k]=v;ncKeep({path:'phiLastFolder',model:'phiLastModel',level:'phiLastLevel'}[k],v);if(k==='model'&&newChat.level&&!newLevels().includes(newChat.level))newChat.level='';renderChat()}
function stepNewLevel(){const l=['',...newLevels()];setNew('level',l[(l.indexOf(newChat.level)+1)%l.length])}
/* Starts on their way, by session id. A failed one stays until its text is sent again: its Pi may still come up late. */
const starts=new Map();const startsKeep=()=>ncKeep('phiStarts',[...starts.values()].map(({id,text,at,failed,pics})=>({id,text,at,failed,pics})));
/* randomUUID needs a secure page; over plain http in the tailnet there is only getRandomValues. */
function newId(){const b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;return [...b].map((x,i)=>([4,6,8,10].includes(i)?'-':'')+x.toString(16).padStart(2,'0')).join('')}
const startWatch=s=>{s.timer=setTimeout(()=>startFailed(s,'no answer from it in 30 seconds'),Math.max(0,s.at+(window.__phiStartMs||30000)-Date.now()))};
async function startNewChat(text,images){const n=newChat;if(!n.path){ncMenu('folder');return}
const model=n.model&&n.model+(n.level?':'+n.level:''),was=n.failed,again=was&&was.text===text&&was.path===n.path&&was.model===model,s={id:again?was.id:newId(),text,path:n.path,model,at:Date.now(),...(images.length?{images,pics:images.length}:{})};if(was)starts.delete(was.id);
s.known=new Set(sessions.map(x=>x.id));starts.set(s.id,s);n.start=s;n.sent=text;n.failed=null;n.why='';ncKeep('phiLastFolder',n.path);$('input').value='';$('input').style.height='auto';selectedImages=[];paintAttachments();dropDraft(NEW_DRAFT);startsKeep();composerStatus('');ncMenuClose();renderChat();startWatch(s);
try{const r=await pageApi('postLaunch',[],'',{body:JSON.stringify({id:s.id,path:s.path,/* Pi's first message on its command line is text only: with pictures Pi starts first (sendStart). */...(images.length?{}:{prompt:text}),...(model?{model}:{})})});/* A hub from before the ids (during a release) names the session itself: then it is the new one in this folder. */if(!r?.id){s.near=r?.path||s.path;startsUp()}}catch(err){startFailed(s,String(err?.message||'the Mac did not answer').replace(/^Could not start Pi: /,''))}}
function startFailed(s,why){if(starts.get(s.id)!==s||s.failed)return;clearTimeout(s.timer);s.failed=true;startsKeep();
/* The message goes back to the new chat's box with its pictures; what was written there meanwhile follows it, its labels counted on. */
const here=newChat&&(newChat.start===s||!newChat.sent);if(here)saveDraft(NEW_DRAFT);const d=drafts(),v=d[NEW_DRAFT]?.t||'',pics=s.images||[],more=draftImages.get(NEW_DRAFT)||[],add=v.trim()&&v.trim()!==s.text;
d[NEW_DRAFT]={t:add?s.text+'\n\n'+v.replace(imgLabelRe,(m,k)=>'[Image #'+(+k+pics.length)+']'):s.text,at:Date.now(),...(s.pics?{pics:1}:{})};ncKeep('phiDrafts',d);keepImages(NEW_DRAFT,add?[...pics,...more]:pics);
if(newChat?.start===s)Object.assign(newChat,{start:null,sent:'',failed:s,why});
if(newChat&&!newChat.sent){restoreDraft(NEW_DRAFT);renderChat();$('input').focus({preventScroll:true});if(newChat.failed===s)return}
composerStatus('A new chat did not start ('+why+'). Its message is kept in New session.')}
/* The list has changed: a session of ours in it is up. Opens it when its page is still shown. */
function startsUp(){for(const s of [...starts.values()]){const up=sessions.find(x=>x.id===s.id||s.near&&!x.parent&&x.cwd===s.near&&!s.known.has(x.id));if(!up)continue;clearTimeout(s.timer);starts.delete(s.id);startsKeep();const d=drafts()[NEW_DRAFT];
const box=$('input').value.trim(),shown=newChat&&(newChat.start===s||newChat.failed===s&&(!box||box===s.text));
if(!shown){if(s.failed){if(d?.t.trim()!==s.text)continue;dropDraft(NEW_DRAFT);if(newChat){$('input').value='';selectedImages=[];paintAttachments()}}if(s.pics)void sendStart(s,up.id);continue}
newChat=null;active=up.id;ncKeep('phiRemoteSession',up.id);if(box===s.text)$('input').value='';if(s.failed){selectedImages=[];paintAttachments()}dropDraft(NEW_DRAFT);saveDraft(up.id);
if(s.pics)void sendStart(s,up.id);else/* Shown until the session's own copy of it arrives. */pendingPrompts.push({id:++promptSequence,cid:s.id,session:up.id,text:s.text,image:false,known:new Set(),failed:false,steer:false,sentAt:Date.now()});paintNewChat();composerStatus('')}}
/* A message with pictures: its session is up, so it is sent like any other, once however often it is tried. What cannot be sent goes into that session's box. */
async function sendStart(s,sid){const box=()=>{const d=drafts();if(d[sid]?.t.trim())return;d[sid]={t:s.text,at:Date.now(),pics:1};ncKeep('phiDrafts',d);keepImages(sid,s.images||[]);if(active===sid&&!newChat)restoreDraft(sid)};
if(!s.images){box();return}const p={id:++promptSequence,cid:s.id,session:sid,text:s.text,image:true,known:new Set(),failed:false,steer:false};pendingPrompts.push(p);
const body=JSON.stringify({cid:s.id,text:s.text,images:s.images.map(({mimeType,data})=>({mimeType,data}))});
for(let t=0;;t++)try{await sessionApi('prompt',[sid],'',{body});p.sentAt=Date.now();return}catch(err){if(err?.status&&err.status!==404||t>=20){p.failed=true;p.failedAt=Date.now();box();if(active===sid&&!newChat)renderChat(false);composerStatus('A new chat did not get its message. It is kept in that chat with its pictures.');return}await new Promise(r=>setTimeout(r,1500))}}
setTimeout(()=>{for(const s of ncStored('phiStarts',[]))if(!starts.has(s.id)&&!s.failed){starts.set(s.id,s);startWatch(s)}});
/* One small menu for the folder, the model and the thinking level, at the thing that was pressed. */
const ncBox=document.createElement('div');ncBox.className='nc-menu';ncBox.id='ncMenu';ncBox.hidden=true;ncBox.setAttribute('role','dialog');ncBox.innerHTML='<input type="search" class="nc-search" autocomplete="off" autocapitalize="off" spellcheck="false"><div class="nc-list" role="listbox"></div>';document.body.append(ncBox);
const ncFind=ncBox.firstChild,ncList=ncBox.lastChild;let ncKind='',ncAt=0,ncDir=null,ncNote='',ncAsk=0;
const ncRow=(act,v,label,sub,on)=>({act,v,label,sub:sub||'',on:!!on});
function ncRows(){const q=ncFind.value.trim().toLowerCase(),hit=r=>!q||(r.label+' '+r.sub).toLowerCase().includes(q);
if(ncKind==='model')return [...(!newChat.models.some(m=>m.id===autoModelId(newChat.models))?[{id:'',name:'Default model'}]:[]),...newChat.models].map(m=>ncRow('model',m.id,m.name||m.id,'',m.id===newChat.model)).filter(hit);
if(ncKind==='level')return [ncRow('level','','default','',!newChat.level),...newLevels().map(l=>ncRow('level',l,l,'',l===newChat.level))];
const inside=(ncDir?.folders||[]).map(f=>ncRow('go',f.path,f.name));
if(ncDir&&!ncDir.home)return [...(q?[]:[ncRow('go',ncDir.parent||'','‹ '+(ncDir.parent?shortName(ncDir.parent):'Recent')),ncRow('path',ncDir.path,'Use '+shortName(ncDir.path),shortPath(ncDir.path))]),...inside.filter(hit)];
return [...newFolders().map(p=>ncRow('path',p,shortName(p),shortPath(p),p===newChat.path)).filter(hit),...(q?inside.filter(hit):[ncRow('go','~','Browse folders')])]}
/* A path in a row: the part before its last folder gives way first, so that folder is always there to read. */
const ncPath=p=>{const s=shortPath(p),i=s.lastIndexOf('/');return '<small><i>'+esc(i<1?'':s.slice(0,i))+'</i><em>'+esc(i<1?s:s.slice(i))+'</em></small>'};
function ncPaint(){const rows=ncRows();ncAt=Math.min(ncAt,Math.max(0,rows.length-1));ncList.innerHTML=rows.map((r,i)=>'<button type="button" tabindex="-1" role="option" class="nc-row" id="nc'+i+'" data-act="'+r.act+'" data-v="'+esc(r.v)+'" aria-selected="'+(i===ncAt)+'"'+(r.v.startsWith('/')?' title="'+esc(r.v)+'"':'')+(r.on?' data-on':'')+'><span>'+esc(r.label)+'</span>'+(r.sub?ncPath(r.v):'')+(r.on?lucideSvg('check',16):r.act==='go'&&!r.label.startsWith('‹')?lucideSvg('chevron-right',16):'')+'</button>').join('')+(ncNote||!rows.length?'<p class="nc-note">'+esc(ncNote||'Nothing matches')+'</p>':'');
ncFind.setAttribute('aria-activedescendant','nc'+ncAt);ncList.children[ncAt]?.scrollIntoView({block:'nearest'});ncPlace()}
/* Under the pressed thing, or over it where there is more room; never under the keyboard. */
function ncPlace(){const b=document.querySelector('[data-nc="'+ncKind+'"]')?.getBoundingClientRect(),vv=window.visualViewport,h=vv?vv.height+vv.offsetTop:innerHeight;if(!b)return;const w=ncBox.offsetWidth,below=h-b.bottom,up=below<Math.min(320,b.top);
Object.assign(ncBox.style,{left:Math.max(12,Math.min(b.left,innerWidth-w-12))+'px',top:up?'auto':b.bottom+6+'px',bottom:up?innerHeight-b.top+6+'px':'auto',maxHeight:Math.max(120,Math.min(400,(up?b.top:below)-18))+'px'})}
function ncMenuClose(){if(ncBox.hidden)return;ncBox.hidden=true;ncAsk++;document.querySelector('[data-nc][aria-expanded]')?.removeAttribute('aria-expanded')}
function ncMenu(kind){const again=!ncBox.hidden&&ncKind===kind;ncMenuClose();if(again||!newChat||newChat.sent)return;ncKind=kind;ncAt=0;ncDir=null;ncNote='';ncFind.value='';const what={folder:'folders',model:'models'}[kind];ncFind.hidden=!what||kind==='model'&&newChat.models.length<9;ncFind.placeholder='Search '+what;ncFind.setAttribute('aria-label','Search '+what);ncBox.setAttribute('aria-label',{folder:'Folder',model:'Model',level:'Thinking level'}[kind]);
ncBox.hidden=false;document.querySelector('[data-nc="'+kind+'"]')?.setAttribute('aria-expanded','true');ncAt=Math.max(0,ncRows().findIndex(r=>r.on));ncPaint();/* On a phone the search would put the keyboard over the list: he taps it when he wants it. */if(hardwareKeyboard())(ncFind.hidden?ncList.children[ncAt]:ncFind)?.focus({preventScroll:true});if(kind==='folder')void readFolders('')}
/* The Mac's folders: '' = the recent ones and the home folder's own, for the search. */
async function readFolders(path){const ask=++ncAsk;try{const r=await api(pagePath('getFolders')+(path&&path!=='~'?'?path='+encodeURIComponent(path):''));if(r.recent)ncKeep('phiFolders',r.recent.map(f=>f.path));if(newChat&&!newChat.path&&(r.recent?.[0]||r.path)){newChat.path=r.recent?.[0]?.path||r.path;renderChat()}if(ask!==ncAsk)return;ncDir={...r,home:!path};ncNote=''}catch(err){if(ask!==ncAsk)return;ncNote=err.message||'The Mac did not list its folders'}if(!ncBox.hidden&&ncKind==='folder')ncPaint()}
function ncPick(el){if(!el)return;const {act,v}=el.dataset;if(act==='go'){ncFind.value='';ncAt=0;ncNote=v?'Loading':'';ncDir=null;ncPaint();void readFolders(v);return}ncMenuClose();setNew(act,v);$('input').focus({preventScroll:true})}
ncFind.oninput=()=>{ncAt=0;ncPaint()};ncList.onclick=e=>ncPick(e.target.closest('.nc-row'));
ncBox.onkeydown=e=>{if(e.isComposing||e.keyCode===229)return;e.stopPropagation();const n=ncList.querySelectorAll('.nc-row').length,step=e.key==='ArrowDown'||keyIs(e,'listDown')?1:e.key==='ArrowUp'||keyIs(e,'listUp')?-1:0;
if(step&&n){e.preventDefault();ncAt=(ncAt+step+n)%n;ncPaint();if(ncFind.hidden)ncList.children[ncAt].focus({preventScroll:true})}else if(e.key==='Enter'){e.preventDefault();ncPick(ncList.children[ncAt])}else if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();ncMenuClose();$('input').focus({preventScroll:true})}};
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-nc]');if(b&&newChat){if(b.dataset.nc==='again')$('form').requestSubmit();else ncMenu(b.dataset.nc)}else if(!ncBox.contains(e.target)&&e.target.isConnected)ncMenuClose()});
addEventListener('resize',()=>{if(!ncBox.hidden)ncPlace()});window.visualViewport?.addEventListener('resize',()=>{if(!ncBox.hidden)ncPlace()});
$('newSession').onclick=newSession;
`;
