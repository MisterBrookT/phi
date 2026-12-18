// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`function paintSwitcher(){if(!switcherItems.length){$('switcherList').innerHTML='<p class="switch-note">'+esc(switcherNote||'No results')+'</p>';$('switcherInput').removeAttribute('aria-activedescendant');return}
$('switcherList').innerHTML=switcherItems.map((x,i)=>x.kind==='item'?'<div class="switch-row" role="option" id="sw'+i+'" data-i="'+i+'" aria-selected="'+(i===switcherIndex)+'">'+lucideSvg(x.icon,16)+'<span class="switch-main"><b>'+esc(x.title)+'</b><small>'+esc(x.sub||'')+'</small></span></div>':x.kind==='new'?'<div class="switch-row new" role="option" id="sw'+i+'" data-i="'+i+'" aria-selected="'+(i===switcherIndex)+'">'+svgIcon('<path d="M10 4.5v11M4.5 10h11"/>')+'<span class="switch-main"><b>New session…</b><small>Start Pi in a folder</small></span></div>':'<div class="switch-row'+(x.s.id===active?' current':'')+'" role="option" id="sw'+i+'" data-i="'+i+'" aria-selected="'+(i===switcherIndex)+'"><span class="switch-main"><b>'+esc(x.s.name)+'</b><small>'+esc(shortPath(x.s.cwd))+'</small></span>'+(x.s.id===active?'<span class="switch-tag">Current</span>':'')+sessionState(x.s)+'</div>').join('');
$('switcherInput').setAttribute('aria-activedescendant','sw'+switcherIndex);$('sw'+switcherIndex)?.scrollIntoView({block:'nearest'})}
function showSwitcher(open){if(open===!$('switcher').hidden)return;if(open){switcherReturn=document.activeElement;setDrawer(false);setFiles(false);showActions(false);showModel(false);$('switcher').hidden=false;$('switcherShade').hidden=false;$('switcherInput').value='';switcherData={};switcherScopeSet('sessions');$('switcherInput').focus()}
else{$('switcher').hidden=true;$('switcherShade').hidden=true;const back=switcherReturn;switcherReturn=null;if(back&&back!==document.body&&document.contains(back)&&!back.closest('#switcher'))back.focus({preventScroll:true});else if(kbd)readHere()}}
function pickSwitcher(i){const x=switcherItems[i];if(!x)return;const wasTyping=switcherReturn===$('input');showSwitcher(false);if(x.kind==='item'){x.run();return}if(x.kind==='new'){folders('');soon(()=>{if(!$('sheet').hidden)focusIn($('sheet'))});return}
if(x.s.id!==active)void open(x.s.id).then(()=>{/* a switch that finishes after the switcher reopened must not steal its focus (check 11-10) */if(!$('switcher').hidden)return;if(wasTyping)$('input').focus({preventScroll:true});else if(kbd)readHere()})}
/* brook 12-18 (Otty's Open Quickly): scopes in a tab row, Tab / ⇧Tab to cycle, every open starts on Sessions.
   Files and Folders: the session's folder (hub/open-quickly.ts, the Files panel's path rules); Conversations: live sessions and
   saved ones (/api/past, a pick resumes like the New session menu); Text: conversation text from history.db. */
const SWITCH_SCOPES=[['sessions','Sessions','Go to session…'],['files','Files','Search files in this folder…'],['folders','Folders','Search folders…'],['conversations','Conversations','Search conversations…'],['text','Text','Search conversation text…']];
let switcherScope='sessions',switcherNote='',switcherData={},switcherTextTimer=0,switcherTextSeq=0;
const switcherTabs=(()=>{const row=document.createElement('div');row.className='switch-tabs';row.setAttribute('role','tablist');row.setAttribute('aria-label','Search in');
  row.innerHTML=SWITCH_SCOPES.map(([id,label])=>'<button type="button" role="tab" tabindex="-1" data-scope="'+id+'" aria-selected="false">'+label+'</button>').join('');
  row.onmousedown=e=>e.preventDefault();row.onclick=e=>{const b=e.target.closest('[data-scope]');if(!b)return;switcherScopeSet(b.dataset.scope);$('switcherInput').focus({preventScroll:true})};
  $('switcherInput').after(row);return row})();
function switcherScopeSet(id){switcherScope=id;const sc=SWITCH_SCOPES.find(x=>x[0]===id);
  for(const b of switcherTabs.children)b.setAttribute('aria-selected',String(b.dataset.scope===id));switcherTabs.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  $('switcherInput').placeholder=sc[2];$('switcher').setAttribute('aria-label',id==='sessions'?'Switch session':'Open quickly: '+sc[1]);renderSwitcher()}
function switcherScopeStep(d){const i=SWITCH_SCOPES.findIndex(x=>x[0]===switcherScope);switcherScopeSet(SWITCH_SCOPES[(i+d+SWITCH_SCOPES.length)%SWITCH_SCOPES.length][0])}
function switcherLoad(key,get){if(switcherData[key]===undefined){switcherData[key]=null;get().then(v=>{switcherData[key]=v},err=>{switcherData[key]={error:err.message||'Could not load'}}).finally(()=>{if(!$('switcher').hidden)renderSwitcher()})}return switcherData[key]}
function switcherShow(items,note){switcherItems=items.slice(0,50);switcherNote=note;switcherIndex=0;paintSwitcher()}
const switcherRank=(list,score)=>list.map((x,i)=>({x,s:score(x),i})).filter(r=>r.s>0).sort((a,b)=>b.s-a.s||a.i-b.i).map(r=>r.x);
function switcherResume(file){pendingNew={at:Date.now()+30000,known:new Set(sessions.map(s=>s.id))};api('/api/resume',{method:'POST',body:JSON.stringify({path:file})}).then(()=>composerStatus(''),err=>{pendingNew=null;composerStatus(err.message||'Could not resume')})}
const switcherBase=p=>p.split('/').pop()||p,switcherDir=p=>p.includes('/')?p.slice(0,p.lastIndexOf('/')):'';
hooks.on('switcherRender',q=>{if(switcherScope==='sessions')return false;
  if(switcherScope==='files'||switcherScope==='folders'){if(!current)return switcherShow([],'Open a session first'),true;
    const t=switcherLoad('tree:'+current.id,()=>api('/api/open/files/'+encodeURIComponent(current.id)));if(!t||t.error)return switcherShow([],t?.error||'Loading…'),true;
    const dir=switcherScope==='folders',list=t.entries.filter(e=>e.dir===dir);
    const hits=q?switcherRank(list,e=>Math.max(fuzzy(q,e.name)*2,fuzzy(q,e.rel))):list;
    return switcherShow(hits.map(e=>({kind:'item',icon:dir?'folder':'file',title:e.name,sub:switcherDir(e.rel)||shortPath(t.root),run:()=>void openFile(e.path,e.kind)})),dir?'No folder matches':'No file matches'),true}
  if(switcherScope==='conversations'){const past=switcherLoad('past',()=>api('/api/past'));
    const live=orderedSessions(sessions).map(s=>({kind:'item',icon:'app-window',title:s.name,sub:shortPath(s.cwd),words:[s.name,switcherBase(s.cwd)],run:()=>void open(s.id)}));
    const saved=(Array.isArray(past)?past:[]).map(p=>({kind:'item',icon:'history',title:p.name||p.firstMessage||p.id,sub:shortPath(p.cwd),words:[p.name||'',p.firstMessage||'',switcherBase(p.cwd)],run:()=>switcherResume(p.path)}));
    const all=[...live,...saved];
    return switcherShow(q?switcherRank(all,x=>Math.max(fuzzy(q,x.words[0])*2,...x.words.slice(1).map(w=>fuzzy(q,w)))):all,past===null?'Loading…':past?.error||'No conversation matches'),true}
  clearTimeout(switcherTextTimer);if([...q].length<3)return switcherShow([],'Type 3 or more letters to search what was said'),true;
  const seq=++switcherTextSeq;switcherShow([],'Searching conversations for “'+q+'”…');
  switcherTextTimer=setTimeout(()=>{api('/api/open/text',{method:'POST',body:JSON.stringify({q})}).then(r=>{if(seq!==switcherTextSeq||$('switcher').hidden)return;
    switcherShow(r.hits.map(h=>{const live=sessions.find(s=>s.id===h.session);return {kind:'item',icon:'search',title:live?.name||h.name||'Untitled',sub:h.snippet,run:()=>live?void open(live.id):switcherResume(h.file)}}),'No conversation mentions “'+q+'”')},
    err=>{if(seq===switcherTextSeq)switcherShow([],err.message||'Search failed')})},200);return true});
$('switcherInput').oninput=renderSwitcher;
$('switcherInput').onkeydown=e=>{if(e.isComposing||e.keyCode===229&&e.key!=='Enter')return;const n=switcherItems.length;
if(e.key==='Tab'&&!e.metaKey&&!e.ctrlKey&&!e.altKey){e.preventDefault();e.stopPropagation();switcherScopeStep(e.shiftKey?-1:1);return}
if(!n&&e.key!=='Escape')return;
if(e.key==='ArrowDown'||keyIs(e,'listDown')){e.preventDefault();switcherIndex=(switcherIndex+1)%n;paintSwitcher()}
else if(e.key==='ArrowUp'||keyIs(e,'listUp')){e.preventDefault();switcherIndex=(switcherIndex-1+n)%n;paintSwitcher()}
else if(e.key==='Enter'){e.preventDefault();e.stopPropagation();pickSwitcher(switcherIndex)}
else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();showSwitcher(false)}};
$('switcherInput').addEventListener('beforeinput',e=>{if(e.inputType==='insertLineBreak'||e.inputType==='insertParagraph'){e.preventDefault();pickSwitcher(switcherIndex)}});
$('switcherList').onclick=e=>{const r=e.target.closest('[data-i]');if(r)pickSwitcher(Number(r.dataset.i))};
$('switcherShade').onclick=()=>showSwitcher(false);
// ⌘, on window, capture phase, first of all key handlers; iPadOS hardware keyboards may report only keyCode 188.
keyRun.settings=()=>{if(!$('sheet').hidden&&$('sheet').classList.contains('appearance-sheet'))sheet('');else showAppearance()};
keyRun.openQuickly=()=>showSwitcher($('switcher').hidden);
function keyHelp(){sheet('Keyboard','<div class="key-help">'+keyEntries().filter(x=>x.scope!=='reserved'||['newline','escape','pageKeys'].includes(x.id)).map(x=>'<p><kbd>'+esc((x.scope==='global'?[keyShown(x)]:x.keys).map(keyText).join(' '))+'</kbd><span>'+esc(x.help)+'</span></p>').join('')+'</div>')}
document.addEventListener('keydown',e=>{
if(['Escape','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Tab','PageUp','PageDown'].includes(e.key)||e.metaKey||e.ctrlKey||(document.activeElement===$('input')&&e.keyCode!==229&&hardwareKeyboard()))markKeyboard(true);
const mod=e.metaKey||e.ctrlKey;
let typing=document.activeElement?.closest?.('textarea,input');
const panel=openPanel();
if(panel&&typing&&!panel.contains(typing)&&!mod&&!e.altKey&&!e.isComposing&&['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Enter'].includes(e.key)){typing.blur();typing=null;markKeyboard(true);{e.preventDefault();focusIn(panel,panel===$('filesPanel')?'.file-row':panel===document.querySelector('aside.list')?'.row-wrap.on [data-id]':'[aria-checked="true"]');return}}
if(panel&&!typing&&!mod&&!e.altKey){
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();moveFocus(panel,e.key==='ArrowDown'?1:-1);return}
  if(panel===$('filesPanel')&&(e.key==='ArrowLeft'||e.key==='Backspace')){const up=$('fileCrumbs').querySelector('.crumb-up');if(up){e.preventDefault();up.click()}return}
  if(e.key==='ArrowRight'&&document.activeElement?.dataset?.kind==='folder'){e.preventDefault();document.activeElement.click();return}
  if(panel===$('filesPanel')&&keyMatch(e,'read')==='readFiles'){e.preventDefault();setFiles(false);readHere();return}
  if(panel===document.querySelector('aside.list')&&keyMatch(e,'read')==='readSessions'){e.preventDefault();setDrawer(false);readHere();return}
  return}
if(scrollKey(e))return;
if(typing||mod||e.altKey||e.isComposing)return;
const onButton=document.activeElement&&document.activeElement!==document.body&&document.activeElement.closest('button,a,summary,details');
// iPad/Mac: like Pi, any printable key types straight into the message box (no Enter or i first).
if(wide()&&e.key.length===1&&!onButton&&$('sheet').hidden&&$('imageViewer').hidden){e.preventDefault();const ta=$('input');ta.focus({preventScroll:true});ta.setRangeText(e.key,ta.selectionStart,ta.selectionEnd,'end');ta.dispatchEvent(new Event('input',{bubbles:true}));return}
const k=keyMatch(e,'read');
const act={
  readType:keyCode(e)==='Enter'&&onButton?null:()=>{$('input').focus()},
  readSwitch:()=>showSwitcher(true),
  readSessions:()=>{setDrawer(true);soon(()=>focusIn(document.querySelector('aside.list'),'.row-wrap.on [data-id]'))},
  readFiles:()=>{setFiles(true);soon(()=>focusIn($('filesPanel'),'.file-row'))},
  readModel:()=>{if(!current)return;showModel(true);soon(()=>focusIn($('modelSheet'),'[aria-checked="true"]'))},
  // iPad/Mac: like Pi, typing never opens the + menu, uploads or voice (paste with ⌘V instead).
  readAdd:wide()?null:()=>{showActions(true);soon(()=>focusIn($('actions')))},
  readAttach:wide()?null:()=>$('file').click(),
  readVoice:wide()?null:()=>{if(typeof toggleVoice==='function'&&Speech)toggleVoice()},
  readNew:()=>{$('newSession').click();soon(()=>{if(!$('sheet').hidden)focusIn($('sheet'))})},
  readEdit:()=>{if(!$('fileView').hidden&&!$('editFile').hidden)$('editFile').click()},
  readHelp:()=>keyHelp(),
}[k];
if(act&&$('fileView').hidden===false&&!['readEdit','readHelp','readType'].includes(k))return;
if(act){e.preventDefault();act()}});
// Keyboard shortcuts for a Bluetooth keyboard: ⌘/Ctrl+. stops Pi, ⌥↑/⌥↓ switches session, / focuses the message box.
document.addEventListener('keydown',e=>{const mod=e.metaKey||e.ctrlKey,typing=e.target.closest?.('textarea,input');
if(!typing&&!mod&&!e.altKey&&keyCode(e)==='Slash'&&!e.shiftKey&&$('sheet').hidden){e.preventDefault();$('input').focus()}});
keyRun.stop=()=>{if(!current?.busy)return false;$('stop').click()};
keyRun.save=()=>{if(!editor)return false;void saveEdit()};
/* Pi's model keys (Pi in Otty): Ctrl+P next model, Shift+Ctrl+P previous. Only from the chat itself (composer or page), never the browser's Print. */
keyRun.nextModel=e=>{const typing=e.target.closest?.('textarea,input');if(!current||!$('sheet').hidden||typing&&e.target.id!=='input')return false;cycleModelKey(e.shiftKey?'backward':'forward')};
keyRun.voice=()=>{if(!Speech||wide())return false;toggleVoice()};
/* While typing: Ctrl+U attaches a photo (Ctrl+letters that move the cursor in Apple text fields stay untouched). */
keyRun.attach=()=>{if(wide())return false;(editor&&!$('insertImage').hidden?$('insertImage'):$('file')).click()};
function stepSession(up){if(sessions.length<2)return false;const order=orderedSessions(sessions),i=order.findIndex(s=>s.id===active),next=order[(i+(up?order.length-1:1))%order.length];if(next)void open(next.id).then(()=>$('input').focus())}
keyRun.prevTab=()=>stepSession(true);keyRun.nextTab=()=>stepSession(false);
`;
