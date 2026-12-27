// Today's page: the sessions that are not running, under the live ones (tools 12-24: 14 sessions left the sidebar at once).
// The rows are the board's `stopped` (hub/stopped.ts), so helpers and old files are never in it. Newest first, the first five,
// the rest behind one button; a session of a temporary folder comes last. Resume starts it and opens it once it is live,
// unless brook went elsewhere meanwhile. Archive takes it off the list and keeps the chat; Delete asks first.
// On by default; a device can turn it off (localStorage phiStopped=0): Settings > This device > Stopped sessions.
export default String.raw`
const stoppedOn=()=>localStorage.phiStopped!=='0';
let stoppedAll=false,stoppedWant=null;
const stoppedBox=document.createElement('section');stoppedBox.id='stopped';stoppedBox.setAttribute('aria-label','Stopped sessions');$('sessions').after(stoppedBox);
const stoppedRows=()=>{const tmp=r=>/^(\/private)?\/(tmp|var\/folders)\//.test(r.cwd+'/')?1:0;return[...(stoppedOn()&&sideBoard?.stopped||[])].sort((a,b)=>tmp(a)-tmp(b)||b.stopped-a.stopped)};
function stoppedAgo(at){const m=Math.max(0,Math.round((Date.now()-at)/60000));return m<1?'just now':m<60?m+' min ago':m<1440?Math.floor(m/60)+' h ago':Math.floor(m/1440)+' d ago'}
function stoppedHtml(r){const sub=r.starting?'Starting…':r.error?'Not started: '+esc(r.error):'<span>'+stoppedAgo(r.stopped)+'</span> <span>in '+esc(shortName(r.cwd))+'</span>',name=esc(r.name||r.id);
  return '<div class="stopped-row" data-key="'+esc(r.id)+'"><button type="button" class="stopped-main" data-stopped-menu="'+esc(r.id)+'"><b>'+name+'</b><small'+(r.starting?'':r.error?' class="bad"':' class="when"')+'>'+sub+'</small></button>'+(r.starting?'':'<button type="button" class="stopped-go" data-stopped-go="'+esc(r.id)+'" aria-label="Resume '+name+'">Resume</button>')+'</div>'}
function renderStopped(){const all=stoppedRows(),rows=stoppedAll?all:all.slice(0,5),tmp=document.createElement('div');stoppedBox.hidden=!all.length;
  tmp.innerHTML=all.length?'<h3>Stopped</h3>'+rows.map(stoppedHtml).join('')+(all.length>5?'<button type="button" class="stopped-all" data-stopped-all>'+(stoppedAll?'Show fewer':'Show '+(all.length-5)+' more')+'</button>':''):'';
  sideKeep(stoppedBox,[...tmp.childNodes]);
  if(stoppedWant&&sessions.some(s=>s.id===stoppedWant.id)){const w=stoppedWant;stoppedWant=null;if(w.moves===uiMoves)queueMicrotask(()=>open(w.id))}}
async function stoppedGo(id){stoppedWant={id,moves:uiMoves};try{await pageApi('postResume',[],'',{body:JSON.stringify({id})});composerStatus('')}catch(err){if(stoppedWant?.id===id)stoppedWant=null;composerStatus(err.message||'Could not start Pi')}}
async function stoppedDrop(id,file){try{await pageApi('postStoppedRemove',[],'',{body:JSON.stringify(file?{id,file:true}:{id})});composerStatus('')}catch(err){composerStatus(err.message||(file?'Could not delete':'Could not archive'))}}
function stoppedMenu(id){const r=stoppedRows().find(x=>x.id===id);if(!r)return;const b=(k,t,s)=>'<button type="button" data-stopped-'+k+'="'+esc(id)+'"><b>'+t+'</b><small>'+s+'</small></button>';
  sheet(r.name||r.id,b('go','Resume','Start Pi again in '+esc(shortPath(r.cwd))+', with the whole chat.')+b('archive','Archive','Take it off this list. The chat stays saved.')+b('delete','Delete','Delete the chat from the Mac for good.'))}
function stoppedClick(e){const b=e.target.closest('button');if(!b)return;const d=b.dataset,id=d.stoppedMenu||d.stoppedGo||d.stoppedArchive||d.stoppedDelete;
  if('stoppedAll'in d){stoppedAll=!stoppedAll;renderStopped()}else if(!id)return;else if(d.stoppedMenu)stoppedMenu(id);
  else{const name=stoppedRows().find(x=>x.id===id)?.name||id;sheet('');if(d.stoppedGo)void stoppedGo(id);else if(d.stoppedArchive)void stoppedDrop(id,false);
    else if(confirm('Delete "'+name+'" for good? Its chat is removed from the Mac and cannot be brought back. Archive keeps it.'))void stoppedDrop(id,true)}}
stoppedBox.addEventListener('click',stoppedClick);$('sheetBody').addEventListener('click',stoppedClick);
hooks.on('list',renderStopped);
/* Settings > This device. */
function stoppedRow(){const r=document.createElement('div');r.className='set-row';r.id='stoppedRowBox';
  r.innerHTML=setLbl('stopped-l','Stopped sessions','List them under the running ones, to resume, archive or delete')+'<button type="button" class="set-tog" role="switch" aria-checked="'+stoppedOn()+'" aria-labelledby="stopped-l"></button>';
  const b=r.querySelector('button');b.onclick=()=>{if(stoppedOn())localStorage.phiStopped='0';else localStorage.removeItem('phiStopped');b.setAttribute('aria-checked',String(stoppedOn()));renderStopped()};return r}
`;
