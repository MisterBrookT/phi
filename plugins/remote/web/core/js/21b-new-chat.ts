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
return '<div class="nc"><h1>What do you want to do?</h1><p class="nc-in">Work in <button type="button" class="nc-pick" data-nc="folder" aria-haspopup="dialog" title="'+esc(n.path)+'"><b>'+(n.path?esc(shortName(n.path)):'Choose a folder')+'</b>'+lucideSvg('chevron-down',16)+'</button></p>'+(n.there?'<p class="nc-why nc-there" role="alert"><span>'+esc(n.why)+'</span><button type="button" class="nc-pick" data-nc="there"><b>Open '+esc(n.there.name)+'</b></button></p>':n.why?'<p class="nc-why" role="alert"><span>Pi did not start: '+esc(n.why)+'</span><button type="button" class="nc-pick" data-nc="again"><b>Try again</b></button></p>':'')+'</div>'}
const newModelName=()=>!newChat.model?'Default model':newChat.models.find(m=>m.id===newChat.model)?.name||autoModelName(newChat);
/* On its way: what it starts with, no longer a choice. */
const newChatFoot=()=>newChat.sent?'<div class="pf-row nc-foot nc-set"><span>'+esc(newModelName())+'</span>'+(newChat.level?'<span>Thinking: '+esc(newChat.level)+'</span>':'')+'</div>':'<div class="pf-row nc-foot"><button type="button" class="nc-pick" data-nc="model" aria-haspopup="dialog"><span>'+esc(newModelName())+'</span>'+lucideSvg('chevron-down',16)+'</button>'+(newChat.model?'<button type="button" class="nc-pick" data-nc="level" aria-haspopup="dialog" aria-label="Thinking: '+esc(newChat.level||'default')+'">'+(newChat.level?'<span><i>Thinking: </i>'+esc(newChat.level)+'</span>':'<span>Thinking<i>: default</i></span>')+lucideSvg('chevron-down',16)+'</button>':'')+'</div>';
const newLevels=()=>newChat.from?.selectedModel===newChat.model&&newChat.from.thinkingLevels?.length?newChat.from.thinkingLevels:ALL_LEVELS;
function setNew(k,v){newChat[k]=v;if(k==='path'&&newChat.there)Object.assign(newChat,{there:null,why:''});ncKeep({path:'phiLastFolder',model:'phiLastModel',level:'phiLastLevel'}[k],v);if(k==='model'&&newChat.level&&!newLevels().includes(newChat.level))newChat.level='';renderChat();warmUp()}
function stepNewLevel(){const l=['',...newLevels()];setNew('level',l[(l.indexOf(newChat.level)+1)%l.length])}
/* Starts on their way, by session id. A failed one stays until its text is sent again: its Pi may still come up late. */
const starts=new Map();const startsKeep=()=>ncKeep('phiStarts',[...starts.values()].map(({id,text,at,failed,pics})=>({id,text,at,failed,pics})));
/* randomUUID needs a secure page; over plain http in the tailnet there is only getRandomValues. */
function newId(){const b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;return [...b].map((x,i)=>([4,6,8,10].includes(i)?'-':'')+x.toString(16).padStart(2,'0')).join('')}
/* A reload cuts the request off, which is no answer: Pi may well have started. The page that comes next waits for it (phiStarts). */
let leaving=0;for(const ev of ['beforeunload','pagehide'])addEventListener(ev,()=>{leaving=Date.now()});
const startWatch=s=>{s.timer=setTimeout(()=>startFailed(s,'no answer from it in 30 seconds'),Math.max(0,s.at+(window.__phiStartMs||30000)-Date.now()))};
/* Pi starts with the first letter, so it is up when the message is sent (hub/warm-start.ts). Another folder, model or level starts another;
   the hub closes the one before, and any not used in 5 minutes: after 4 a new one is asked for. */
const newModelArg=n=>n.model&&n.model+(n.level?':'+n.level:''),warmKey=n=>n.path+' '+newModelArg(n);
const warmId=n=>n.warm?.key===warmKey(n)&&Date.now()-n.warm.at<240000?n.warm.id:'';
function warmUp(){const n=newChat;if(!n||n.sent||n.failed||!n.path||!$('input').value.trim()||n.warm?.key===warmKey(n)&&Date.now()-n.warm.at<240000)return;const w=n.warm={key:warmKey(n),id:newId(),at:Date.now()};
/* It did not start: the send starts one as ever, and says why if that fails too. */pageApi('postLaunch',[],'',{body:JSON.stringify({id:w.id,path:n.path,...(newModelArg(n)?{model:newModelArg(n)}:{}),warm:true})}).catch(()=>{w.id=''})}
$('input').addEventListener('input',warmUp);
async function startNewChat(text,images){const n=newChat;if(!n.path){ncMenu('folder');return}
const model=newModelArg(n),was=n.failed,again=was&&was.text===text&&was.path===n.path&&was.model===model,s={id:again?was.id:warmId(n)||newId(),text,path:n.path,model,at:Date.now(),...(images.length?{images,pics:images.length}:{})};if(was)starts.delete(was.id);
s.known=new Set(sessions.map(x=>x.id));starts.set(s.id,s);n.start=s;n.sent=text;n.failed=null;n.why='';n.there=null;ncKeep('phiLastFolder',n.path);$('input').value='';$('input').style.height='auto';selectedImages=[];paintAttachments();dropDraft(NEW_DRAFT);startsKeep();composerStatus('');ncMenuClose();renderChat();startWatch(s);
try{const r=await pageApi('postLaunch',[],'',{body:JSON.stringify({id:s.id,path:s.path,/* Pi's first message on its command line is text only: with pictures Pi starts first (sendStart). */...(images.length?{}:{prompt:text}),...(model?{model}:{})})});/* A hub from before the ids (during a release) names the session itself: then it is the new one in this folder. */if(!r?.id){s.near=r?.path||s.path;startsUp()}}catch(err){if(!err?.status&&Date.now()-leaving<3000)return;startFailed(s,String(err?.message||'the Mac did not answer').replace(/^Could not start Pi: /,''),err?.status===409&&err.body?.session)}}
/* there: the folder has its session (hub/per-folder.ts), and he can open that one. */function startFailed(s,why,there){if(starts.get(s.id)!==s||s.failed)return;clearTimeout(s.timer);s.failed=true;startsKeep();
/* The message goes back to the new chat's box with its pictures; what was written there meanwhile follows it, its labels counted on. */
const here=newChat&&(newChat.start===s||!newChat.sent);if(here)saveDraft(NEW_DRAFT);const d=drafts(),v=d[NEW_DRAFT]?.t||'',pics=s.images||[],more=draftImages.get(NEW_DRAFT)||[],add=v.trim()&&v.trim()!==s.text;
d[NEW_DRAFT]={t:add?s.text+'\n\n'+v.replace(imgLabelRe,(m,k)=>'[Image #'+(+k+pics.length)+']'):s.text,at:Date.now(),...(s.pics?{pics:1}:{})};ncKeep('phiDrafts',d);keepImages(NEW_DRAFT,add?[...pics,...more]:pics);
if(newChat?.start===s)Object.assign(newChat,{start:null,sent:'',failed:s,why,there:there||null});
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
$('newSession').onclick=newSession;
`;
