// Today's page, the inspector's Terminal section (brook 12-26, Phi next): this session's Pi, or a shell in its folder. Off until an
// inspector tab lists `terminal` (Settings > Inspector), and always a tab of its own. It uses the terminals of 44-term-middle.ts:
// a session has one, so while the middle of the page shows its Pi, this tab says so instead of opening a second.
export default String.raw`
const termTabBox=document.createElement('div');termTabBox.className='term-view term-tab';
termTabBox.innerHTML='<div class="term-pick" role="group" aria-label="Terminal of"><button type="button" class="term-close" data-term-close>‹ Chat</button><button type="button" data-term-pick="pi">This session\'s Pi</button><button type="button" data-term-pick="shell"></button></div><div class="term-stage"></div><div class="term-note" role="status" hidden></div><div class="term-keys" role="toolbar" aria-label="Terminal keys">'
  +[['esc','Esc'],['tab','Tab'],['ctrl','Ctrl'],['left','←'],['down','↓'],['up','↑'],['right','→']].map(([k,l])=>'<button type="button" data-term-key="'+k+'">'+l+'</button>').join('')+'</div>';
const termTabStage=termTabBox.querySelector('.term-stage'),termTabNote=termTabBox.querySelector('.term-note'),termTabKeys=termTabBox.querySelector('.term-keys');
inspSection('terminal','Terminal','inspTerm',termTabBox);$('inspTerm').hidden=false;
const termPick=()=>localStorage.phiTermPick==='shell'?'shell':'pi';
/* Ctrl stays on for the next key, also one typed on the phone's keyboard (termSend). */
function termCtrlSet(on){termCtrl=on;termTabKeys.querySelector('[data-term-key=ctrl]').setAttribute('aria-pressed',String(on))}
let termTabOpen=false;
function termTabFollow(){const sid=termTabOpen&&!newChat&&active||'',shell=termPick()==='shell',mid=!!sid&&!shell&&(sid===termShown||sid===termSide),key=!sid||mid?'':(shell?'sh:':'')+sid;
  document.body.classList.toggle('insp-term',termTabOpen);
  if(termTabOpen){for(const b of termTabBox.querySelectorAll('[data-term-pick]'))b.setAttribute('aria-pressed',String((b.dataset.termPick==='shell')===shell));
    const cwd=sessions.find(s=>s.id===sid)?.cwd,b=termTabBox.querySelector('[data-term-pick=shell]'),t='Shell in '+(cwd?shortName(cwd):'its folder');if(b.textContent!==t)b.textContent=t}
  if(mid)termSay(termTabNote,'This session\'s Pi is shown in the middle of the page.');else if(!sid)termSay(termTabNote,'Open a session first.');
  if(key===termTab)return;const was=termTab;termTab=key;termCtrlSet(false);termLayout();
  /* Pi's terminal out of sight disconnects, so the host lets go of the session within 10 s: else it holds Otty's window at this size (12-26). A shell is only ours. */
  if(was&&!was.startsWith('sh:')&&!termSeen(was))termDrop(was);if(key)void termOpen(key)}
hooks.on('inspector',(open,tab)=>{const t=inspCfgTab(tab);termTabOpen=open&&!!t&&inspKeys(t).includes('terminal');termTabFollow()});hooks.on('list',termTabFollow);wsWatch(termTabFollow);
new ResizeObserver(()=>{if(termTab)termSize(termViews.get(termTab))}).observe(termTabStage);
for(const n of ['keydown','keyup','keypress'])termTabStage.addEventListener(n,e=>{if(!e.metaKey)e.stopPropagation()});
termTabKeys.addEventListener('pointerdown',e=>e.preventDefault());
/* What only Pi's terminal can do, one click away: a command the page refuses, and a dialog open in Pi. Shown only with the tab. */
const termHas=()=>!!inspTabOf('terminal');
hooks.on('hasTerminal',()=>termHas()||undefined);
function termGo(){localStorage.phiTermPick='pi';inspGo({type:'open',tab:inspTabOf('terminal')});const v=termViews.get(termTab);if(v?.t)termFocus(v)}
const termGoButton=()=>{const b=document.createElement('button');b.type='button';b.className='term-go';b.textContent='Open terminal';b.onclick=()=>{composerStatus('');termGo()};return b};
hooks.on('terminalCommand',()=>{if(termHas())$('composerStatus').append(' ',termGoButton())});
const termAsk=document.createElement('p');termAsk.className='term-ask';termAsk.hidden=true;termAsk.setAttribute('role','status');termAsk.append('',' ',termGoButton());$('composerStatus').before(termAsk);
function termAskPaint(){const d=!newChat&&termHas()?current?.dialog:undefined;termAsk.hidden=d===undefined;const t=d?'Pi waits in the terminal: '+d:'Pi waits in the terminal.';if(termAsk.firstChild.data!==t)termAsk.firstChild.data=t}
hooks.on('beforeRender',termAskPaint);hooks.on('list',termAskPaint);
/* The tabs load after the list is drawn: draw it again when they bring or lose the terminal (its rows' marks). */
let termHad=termHas();wsWatch(()=>{termAskPaint();if(termHad!==termHas()){termHad=termHas();renderList()}});
termTabBox.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset,v=termViews.get(termTab);
  if(d.termPick){localStorage.phiTermPick=d.termPick;termTabFollow();const now=termViews.get(termTab);if(now?.t)termFocus(now)}
  else if('termClose'in d)ws.toggleInspector(false);else if('termAgain'in d&&termTab)void termOpen(termTab);
  else if(d.termKey==='ctrl')termCtrlSet(!termCtrl);else if(d.termKey&&v?.t)termSend(v,termKeySeq[d.termKey])});
`;
