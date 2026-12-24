// brook 12-24 (v2 = v1 with a terminal in the middle): Pi's real terminal in place of the chat, on Mac and iPad (wide), per
// device (localStorage phiMiddle=terminal; off by default). It has no list, tabs or clicks of its own: it follows the page's
// `active` session (hooks 'list', run on every open). One terminal per session, reused; the last TERM_KEEP stay connected.
export default String.raw`
const TERM_KEEP=4,termViews=new Map(),termChat=new Set();let termShown='';
const termOn=()=>localStorage.phiMiddle==='terminal'&&innerWidth>760;
/* Per window (kept over a reload): two windows never share a terminal, so each has its own size. */
const termDevice=()=>sessionStorage.phiTermDevice||=Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const termBox=document.createElement('section');termBox.id='termView';termBox.className='term-view';termBox.hidden=true;termBox.setAttribute('aria-label','Terminal');
termBox.innerHTML='<div class="term-stage"></div><div class="term-note" role="status" hidden></div><div class="term-keys" role="toolbar" aria-label="Terminal keys">'+[['esc','Esc'],['tab','Tab'],['left','←'],['down','↓'],['up','↑'],['right','→'],['photo','Photo']].map(([k,l])=>'<button type="button" data-term-key="'+k+'">'+l+'</button>').join('')+'</div><input type="file" accept="image/*" multiple hidden>';
$('card').insertBefore(termBox,$('chat'));
/* The message box is hidden, but v1's actions (snip, voice, 4u picks, drafts, a failed send) still write into it and send from
   it. So one rule for all of them: it shows under the terminal while it holds something, and goes once that is sent. */
const termInput=$('input');let termSent=false;
function termWrite(){const has=!!termInput.value||selectedImages.length>0,on=has||document.body.classList.contains('term-write')&&document.activeElement===termInput&&!termSent;
  const was=document.body.classList.contains('term-write');document.body.classList.toggle('term-write',on);if(was&&!on&&termNow()?.t)termFocus(termNow())}
termInput.addEventListener('input',()=>{termSent=false;termWrite()});termInput.addEventListener('blur',()=>setTimeout(termWrite));
$('form').addEventListener('submit',()=>{termSent=true;setTimeout(termWrite)});hooks.on('beforeRender',termWrite);
/* v1 puts the cursor in the message box after many actions; while that is hidden, the terminal takes it. */
{const own=termInput.focus.bind(termInput);termInput.focus=o=>{const v=termNow();if(v&&!document.body.classList.contains('term-write')){if(v.t)termFocus(v)}else own(o)}}
/* Settings > This device. */
function termRow(){const r=document.createElement('div');r.className='set-row';r.id='termRowBox';r.hidden=innerWidth<=760;
  r.innerHTML='<div class="set-lbl"><p id="term-l">Terminal view</p><small class="set-desc">Show Pi\'s own terminal instead of the chat</small></div><button type="button" class="set-tog" role="switch" aria-checked="'+termOn()+'" aria-labelledby="term-l"></button>';
  const b=r.querySelector('button');b.onclick=()=>{if(termOn())localStorage.removeItem('phiMiddle');else localStorage.phiMiddle='terminal';b.setAttribute('aria-checked',String(termOn()));termFollow()};return r}
const termStage=termBox.querySelector('.term-stage'),termNoteBox=termBox.querySelector('.term-note'),termFile=termBox.querySelector('input'),termNow=()=>termViews.get(termShown);
const termPost=(path,body)=>api('/api/term/'+path,{method:'POST',body:JSON.stringify(body||{})});
function termNote(text,buttons=''){termNoteBox.hidden=!text;termNoteBox.innerHTML=text?'<p>'+esc(text)+'</p>'+buttons:''}
const termChatButton='<button type="button" data-term-chat>Open as chat</button>',termAgainButton='<button type="button" data-term-again>Try again</button>';
const termBack=document.createElement('button');termBack.type='button';termBack.id='termBack';termBack.className='term-back';termBack.textContent='Show terminal';termBack.hidden=true;$('card').append(termBack);
termBack.onclick=()=>{termChat.delete(active);termFollow()};
function termFollow(){termBack.hidden=!(termOn()&&!newChat&&termChat.has(active));const id=active&&!newChat&&termOn()&&!termChat.has(active)?active:'';
  document.body.classList.toggle('term-middle',!!id);termBox.hidden=!id;if(id===termShown)return;termShown=id;
  for(const [k,v] of termViews)v.el.hidden=k!==id;if(id)void termOpen(id)}
async function termOpen(id){let v=termViews.get(id);
  if(v){termViews.delete(id);termViews.set(id,v);termNote(v.t?'':'Opening the terminal…');if(v.t){sendSize(v);termFocus(v)}return}
  v={el:document.createElement('div')};v.el.className='term-one';termStage.append(v.el);termViews.set(id,v);termNote('Opening the terminal…');
  v.live=()=>termViews.get(id)===v;v.exit=()=>{termDrop(id);if(termShown===id)termNote('This terminal closed.',termAgainButton+termChatButton)};
  const ask=()=>termPost('open-session',{id,device:termDevice()});
  /* The host may have restarted: ask again, which gives the same tab or a new one. */
  v.again=async()=>{const r=await ask();if(r.id!==v.id){v.id=r.id;v.pos=-1}};
  try{const r=await ask(),m=await makeTerm();if(!v.live())return;Object.assign(v,{id:r.id},m);termOpenIn(v);if(ENGINE==='ghostty')ottyCells(v.t);termLinks(v.t);termKeysAndWheel(v);
    v.t.onData(d=>{v.stopScroll?.();sendInput(v,d)});v.el.addEventListener('paste',e=>termPasteImage(e,v),true);
    if(ENGINE==='ghostty')v.t.onSelectionChange?.(()=>{const s=v.t.getSelection();if(s)navigator.clipboard?.writeText(s).catch(()=>{})});
    connectTab(v);if(termShown===id&&v.t){termNote('');termFocus(v)}
    for(const k of [...termViews.keys()].slice(0,-TERM_KEEP))termDrop(k);/* the host closes a terminal no page watches */
  }catch(e){if(!v.live())return;termDrop(id);if(termShown===id)termNote(e?.status===409?'This session runs outside tmux, so its screen cannot be shown here.':'Could not open the terminal: '+(e?.message||e),(e?.status===409?'':termAgainButton)+termChatButton)}}
function termDrop(id){const v=termViews.get(id);if(!v)return;termViews.delete(id);clearTimeout(v.retry);v.sock?.close();try{v.t?.dispose()}catch{}v.el.remove()}
/* A touch screen keeps its keyboard down until the terminal itself is tapped; a field being typed in keeps the focus. */
const termTyping=()=>{const a=document.activeElement;return !!a?.closest?.('input,textarea,select,[contenteditable],ninja-keys')&&!termBox.contains(a)};
const termFocus=v=>{if(matchMedia('(pointer:fine)').matches&&!termTyping())v.t.focus()};
/* The engine's open() focuses itself, now and again a moment later: it opens without its focus(), termFocus decides. */
function termOpenIn(v){v.t.focus=()=>{};try{v.t.open(v.el)}finally{delete v.t.focus}}
/* The engine sends Shift+Enter as Enter, and the wheel as arrow keys (tmux's screen has no scrollback of its own). Pi needs the
   first as itself (a new line); the wheel asks the host to scroll the session's history in tmux ('s' in main.rs). */
function termKeysAndWheel(v){const taken=ENGINE==='ghostty';
  v.t.attachCustomKeyEventHandler(e=>{if(e.type!=='keydown'||e.key!=='Enter'||!e.shiftKey||e.ctrlKey||e.altKey||e.metaKey)return !taken;e.preventDefault();v.stopScroll();sendInput(v,'\x1b[13;2u');return taken});
  let left=0,timer;v.t.attachCustomWheelEventHandler(e=>{const row=termFontSize()*TERM_LINE;left+=e.deltaMode===1?e.deltaY:e.deltaMode===2?e.deltaY*v.t.rows:e.deltaY/row;
    timer||=setTimeout(()=>{timer=0;const n=Math.trunc(left);left-=n;if(n&&v.up)v.sock?.send(JSON.stringify({t:'s',n}))},40);return taken});
  /* A key goes back to the end: a wheel step still waiting must not scroll away again after it. */v.stopScroll=()=>{clearTimeout(timer);timer=0;left=0}}
hooks.on('list',termFollow);addEventListener('resize',termFollow);
new ResizeObserver(()=>{const v=termNow();if(v?.t&&!termBox.hidden&&termStage.clientHeight)sendSize(v)}).observe(termStage);
new MutationObserver(()=>{for(const v of termViews.values())if(v.t)v.t.options.theme=termTheme()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
/* Keys typed in the terminal are the terminal's; only ⌘ shortcuts reach the page. */
for(const n of ['keydown','keyup','keypress'])termStage.addEventListener(n,e=>{if(!e.metaKey)e.stopPropagation()});
const termKeySeq={esc:'\x1b',tab:'\t',left:'\x1b[D',down:'\x1b[B',up:'\x1b[A',right:'\x1b[C'};
termBox.addEventListener('pointerdown',e=>{if(e.target.closest('[data-term-key]'))e.preventDefault()});
termBox.addEventListener('click',e=>{const k=e.target.closest('[data-term-key]')?.dataset.termKey;
  if(k==='photo')termFile.click();else if(k)sendInput(termNow(),termKeySeq[k]);
  else if(e.target.closest('[data-term-chat]')){termChat.add(termShown);termFollow()}
  else if(e.target.closest('[data-term-again]'))void termOpen(termShown)});
termFile.onchange=()=>{const files=[...termFile.files],v=termNow();termFile.value='';if(v?.t&&files.length)termPasteImage({clipboardData:{files},preventDefault(){},stopImmediatePropagation(){}},v)};
window.__termView={focus:()=>termNow()?.t?.focus(),text:()=>{const b=termNow()?.t?.buffer.active,out=[];if(b)for(let y=0;y<b.length;y++)out.push(b.getLine(y)?.translateToString(true)??'');return out.join('\n')},
  screen:()=>{const t=termNow()?.t,b=t?.buffer.active,out=[];if(b){const top=b.length-t.rows-Math.round(t.getViewportY?.()??(b.baseY-b.viewportY));for(let y=0;y<t.rows;y++)out.push(b.getLine(top+y)?.translateToString(true)??'')}return out.join('\n')}};
`;
