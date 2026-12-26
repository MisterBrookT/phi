// brook 12-24 (v2 = v1 with a terminal in the middle): Pi's real terminal in place of the chat, on Mac and iPad (wide), per
// device (localStorage phiMiddle=terminal; off by default). It has no list, tabs or clicks of its own: it follows the page's
// `active` session (hooks 'list', run on every open). One terminal per session, reused; the last TERM_KEEP stay connected.
export default String.raw`
const TERM_KEEP=4,termViews=new Map(),termChat=new Set();let termShown='',termSide=null,termTab='',termCtrl=false;/* termTab: the inspector's (45-term-tab.ts); 'sh:'+id is that session's shell */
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
/* The split's other pane (workspace/36e-split.ts) shows its session's terminal too. A focus switch moves the two terminals between
   the panes, so neither is opened again. */
const termSideBox=document.createElement('section');termSideBox.className='term-view term-side';termSideBox.setAttribute('aria-label','Other terminal');
termSideBox.innerHTML='<div class="term-stage"></div><div class="term-note" role="status" hidden></div>';
const termSideStage=termSideBox.firstChild,termSideNote=termSideBox.lastChild;
function termSideWant(){const sp=wsState.split;if(!sp||!termOn()||wsOther.hidden)return null;const b=sp.focus==='a',sid=sp[b?'b':'a'];
  return wsFocused(sid,b?'b:'+sid:sid)?.kind==='chat'&&!termChat.has(sid)?sid:null}
function termSay(box,text,buttons=''){box.hidden=!text;box.innerHTML=text?'<p>'+esc(text)+'</p>'+buttons:''}
/* The other pane's note has no buttons: a click there focuses the pane, which tries again. */
function termNote(id,text,buttons=''){if(id===termShown)termSay(termNoteBox,text,buttons);else if(id===termSide)termSay(termSideNote,text);else if(id===termTab)termSay(termTabNote,text,buttons.replace(termChatButton,''))}
const termSeen=k=>k===termShown||k===termSide||k===termTab,termStageOf=k=>k===termShown?termStage:k===termSide?termSideStage:termTabStage;
function termLayout(){for(const [k,v] of termViews){const on=termSeen(k);v.el.hidden=!on;if(on)termPlace(v,termStageOf(k));else histClose(v);
  if(on)v.t?.startRenderLoop?.();else v.t?.cancelRenderLoop?.()/* ghostty draws a hidden terminal too */}}
/* The inspector is narrow: the page's own text size there, 60 columns and more. */
const termSizeIn=stage=>stage===termTabStage?14:termFontSize();
function termPlace(v,stage){const s=termSizeIn(stage);if(v.t&&v.t.options.fontSize!==s)v.t.options.fontSize=s;for(const el of [v.el,v.hist?.el])if(el&&el.parentNode!==stage)stage.append(el);termBar(v)}
/* The inspector's tab hides tmux's bar (12-26). Only here: switched off in tmux it would go in Otty too. The terminal gets the bar's
   rows more than fit (v.bar, from the host: {rows, top}), out of sight; a bar the host does not know, and xterm's, stays in view. */
function termBar(v){const stage=v.el.parentNode,b=stage===termTabStage&&v.bar,h=b&&v.t?.renderer?.getMetrics?.().height||0,px=b?b.rows*h:0;
  for(const el of [v.el,v.hist?.el])if(el){el.style.top=px&&b.top?-px+'px':'';el.style.bottom=px&&!b.top?-px+'px':'';el.style.clipPath=px&&!b.top?'inset(0px 0px '+(stage.clientHeight%h+px)+'px)':''}}
function termSize(v){if(!v?.t||!v.el.offsetHeight)return;termBar(v);sendSize(v);v.hist?.t?.resize(v.t.cols,v.t.rows)}
const termChatButton='<button type="button" data-term-chat>Open as chat</button>',termAgainButton='<button type="button" data-term-again>Try again</button>';
const termBack=document.createElement('button');termBack.type='button';termBack.id='termBack';termBack.className='term-back';termBack.textContent='Show terminal';termBack.hidden=true;$('card').append(termBack);
termBack.onclick=()=>{termChat.delete(active);termFollow()};
function termFollow(){termBack.hidden=!(termOn()&&!newChat&&termChat.has(active));const id=active&&!newChat&&termOn()&&!termChat.has(active)?active:'';
  document.body.classList.toggle('term-middle',!!id);termBox.hidden=!id;
  const side=termSideWant(),moved=id!==termShown;if(!moved&&side===termSide)return;termShown=id;termSide=side;termTabFollow();
  wsOther.classList.toggle('term-on',!!side);if(side)wsOther.append(termSideBox);else termSideBox.remove();
  termLayout();
  /* One session has one size, so it is never shown twice. The two shown are opened last: TERM_KEEP never drops them. */
  if(side&&side===id)termSay(termSideNote,'Pick a session for this pane');else if(side)void termOpen(side);
  if(id)void termOpen(id)}
async function termOpen(id){let v=termViews.get(id);const shell=id.startsWith('sh:');
  if(v){termViews.delete(id);termViews.set(id,v);termNote(id,v.ready?'':'Opening the terminal…');if(v.t){termSize(v);if(termShown===id)termFocus(v)}return}
  v={el:document.createElement('div')};v.el.className='term-one';termPlace(v,termStageOf(id));termViews.set(id,v);termNote(id,'Opening the terminal…');
  v.live=()=>termViews.get(id)===v;v.exit=()=>{termDrop(id);termNote(id,'This terminal closed.',termAgainButton+termChatButton)};
  const ask=()=>api('/api/term/open-session',{method:'POST',body:JSON.stringify(shell?{id:id.slice(3),shell:true}:{id,device:termDevice()})});
  /* Never an empty screen: past the limit the page says how far it got. Pi's terminal is open once it has drawn, a shell (whose
     prompt may be empty) once the host answered on its socket. */
  let at='the Mac did not answer';const ready=()=>{if(v.ready||!v.live())return;v.ready=true;clearTimeout(v.limit);termNote(id,'')};v.wrote=ready;
  const fail=(why,log=why,again=true)=>{if(!v.live())return;console.warn('terminal:',log);if(typeof phiLink==='function')phiLink('terminal',{m:log});termDrop(id);termNote(id,why,(again?termAgainButton:'')+termChatButton)};
  v.limit=setTimeout(()=>{if(shell&&v.pos>=0)return ready();if(at===noEngine)engineReady=null;fail('Could not open the terminal: '+at)},window.__phiTermMs||15000);
  /* The host may have restarted: ask again, which gives the same tab or a new one. */
  v.again=async()=>{const r=await ask();v.bar=r.bar;termBar(v);if(r.id!==v.id){v.id=r.id;v.pos=-1}};
  const noEngine='its files did not load';
  try{const r=await ask();if(!v.live())return;at=noEngine;const m=await makeTerm(termSizeIn(termStageOf(id)));if(!v.live())return;at='it did not connect';Object.assign(v,{id:r.id,bar:r.bar},m);termOpenIn(v);if(ENGINE==='ghostty')ottyCells(v.t);termLayout();termLinks(v.t);if(!shell){termKeys(v,v.t);termWheel(v)}/* a shell scrolls in its own terminal */
    v.t.onData(d=>termSend(v,d));v.el.addEventListener('paste',e=>termPasteImage(e,v),true);
    if(ENGINE==='ghostty')v.t.onSelectionChange?.(()=>{const s=v.t.getSelection();if(s)navigator.clipboard?.writeText(s).catch(()=>{})});
    connectTab(v);if(termShown===id)termFocus(v);
    for(const k of [...termViews.keys()].slice(0,-TERM_KEEP))if(!termSeen(k))termDrop(k);/* the host closes a terminal no page watches */
  }catch(e){const m=e?.message||e;if(e?.status===409)fail('This session runs outside tmux, so its screen cannot be shown here.',m,false);else fail('Could not open the terminal: '+(at===noEngine?at:m),at+': '+m)}}
function termDrop(id){const v=termViews.get(id);if(!v)return;termViews.delete(id);clearTimeout(v.retry);clearTimeout(v.limit);v.sock?.close();histClose(v);termEnd(v.t);v.el.remove()}
/* A touch screen keeps its keyboard down until the terminal itself is tapped; a field being typed in keeps the focus. */
const termTyping=()=>{const a=document.activeElement;return !!a?.closest?.('input,textarea,select,[contenteditable],ninja-keys')&&!termBox.contains(a)&&!termSideBox.contains(a)&&!termTabBox.contains(a)};
const termFocus=v=>{if(matchMedia('(pointer:fine)').matches&&!termTyping())v.t.focus()};
/* The engine's open() focuses itself, now and again a moment later: it opens without its focus(), termFocus decides. */
function termOpenIn(v){const own=v.t.focus;v.t.focus=()=>{};try{v.t.open(v.el)}finally{v.t.focus=own}}
/* What is typed goes to Pi, and the view back to the live screen. */
const termSend=(v,d)=>{if(termCtrl&&/^[a-z@[\\\]^_ ]$/i.test(d)){d=String.fromCharCode(d.toUpperCase().charCodeAt(0)&31);termCtrlSet(false)}histClose(v);sendInput(v,d)};
/* The engine sends Shift+Enter as Enter; Pi needs it as itself (a new line). */
function termKeys(v,t){const taken=ENGINE==='ghostty';
  t.attachCustomKeyEventHandler(e=>{if(e.type!=='keydown'||e.key!=='Enter'||!e.shiftKey||e.ctrlKey||e.altKey||e.metaKey)return !taken;e.preventDefault();termSend(v,'\x1b[13;2u');return taken})}
/* Scrolling back happens in the page only (tools 12-24): tmux's own scrolling is shared by every client of the session, so keys
   typed in Otty would be lost. The first wheel up reads the pane's history once and shows it in a second terminal over the live
   one, which goes on underneath. A key, or the end of the history, goes back to it. */
function termWheel(v){let left=0;v.t.attachCustomWheelEventHandler(e=>{left=Math.min(0,left+(e.deltaMode===1?e.deltaY:e.deltaMode===2?e.deltaY*v.t.rows:e.deltaY/(v.t.options.fontSize*TERM_LINE)));
  const n=Math.trunc(left);if(n){left-=n;if(v.hist)v.hist.n+=n;else void histOpen(v,n)}return ENGINE==='ghostty'})}
async function histOpen(v,n){const h=v.hist={n};try{const r=await api('/api/term/history',{method:'POST',body:JSON.stringify({id:v.id})}),m=await makeTerm(v.t.options.fontSize);if(v.hist!==h)return;
    Object.assign(h,m,{el:document.createElement('div')});h.el.className='term-one term-hist';termPlace(v,v.el.parentNode);termOpenIn(h);if(ENGINE==='ghostty')ottyCells(h.t);h.t.resize(v.t.cols,v.t.rows);
    /* As many rows more than the pane as tmux's bar has under it (one when not known): the end of the history lies exactly over
       the live screen. */
    h.t.write('\x1b[?25l'+r.text.replace(/\n$/,'').replace(/\n/g,'\r\n')+'\r\n'.repeat(v.bar?v.bar.top?0:v.bar.rows:1));h.t.scrollLines(h.n);if(ENGINE==='ghostty'&&!h.t.getViewportY())return histClose(v);
    termLinks(h.t);termKeys(v,h.t);h.t.onData(d=>termSend(v,d));histInput(v,h.el);h.t.onScroll(y=>{if(ENGINE==='ghostty'&&y<=0)histClose(v)});v.el.style.opacity=0;
  }catch{if(v.hist===h)histClose(v)}}
/* Only the live terminal knows the modes Pi asked for (bracketed paste, cursor keys): a paste or a key here closes the history and
   goes through it. Text from an input method has no modes and comes through onData.
   A key the live terminal leaves alone (Ctrl+V) stays the browser's. */
function histInput(v,el){el.addEventListener('paste',e=>{termPasteImage(e,v);const text=e.defaultPrevented?'':e.clipboardData?.getData('text/plain');if(!text)return;
    e.preventDefault();e.stopImmediatePropagation();histClose(v);v.t.paste(text)},true);
  if(ENGINE==='ghostty')el.addEventListener('keydown',e=>{if(e.metaKey||e.isComposing||e.keyCode===229||/^(Shift|Control|Alt|CapsLock|Fn|Dead|Process)$/.test(e.key))return;
    e.stopImmediatePropagation();histClose(v);if(!v.el.dispatchEvent(new KeyboardEvent('keydown',e)))e.preventDefault()},true)}
function histClose(v){const h=v.hist;if(!h)return;v.hist=null;v.el.style.opacity='';if(!h.el)return;const had=h.el.contains(document.activeElement);h.el.remove();if(had)v.t?.focus();setTimeout(()=>termEnd(h.t))}
hooks.on('list',termFollow);wsWatch(termFollow);addEventListener('resize',termFollow);new ResizeObserver(termFollow).observe(wsOther);
for(const [stage,shown] of [[termStage,()=>termShown],[termSideStage,()=>termSide===termShown?'':termSide]])new ResizeObserver(()=>termSize(termViews.get(shown()))).observe(stage);
new MutationObserver(()=>{for(const v of termViews.values())if(v.t)v.t.options.theme=termTheme()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
/* Keys typed in the terminal are the terminal's; only ⌘ shortcuts reach the page. */
for(const n of ['keydown','keyup','keypress'])for(const stage of [termStage,termSideStage])stage.addEventListener(n,e=>{if(!e.metaKey)e.stopPropagation()});
const termKeySeq={esc:'\x1b',tab:'\t',left:'\x1b[D',down:'\x1b[B',up:'\x1b[A',right:'\x1b[C'};
termBox.addEventListener('pointerdown',e=>{if(e.target.closest('[data-term-key]'))e.preventDefault()});
termBox.addEventListener('click',e=>{const k=e.target.closest('[data-term-key]')?.dataset.termKey;
  if(k==='photo')termFile.click();else if(k&&termNow())termSend(termNow(),termKeySeq[k]);
  else if(e.target.closest('[data-term-chat]')){termChat.add(termShown);termFollow()}
  else if(e.target.closest('[data-term-again]'))void termOpen(termShown)});
termFile.onchange=()=>{const files=[...termFile.files],v=termNow();termFile.value='';if(v?.t&&files.length)termPasteImage({clipboardData:{files},preventDefault(){},stopImmediatePropagation(){}},v)};
window.__termView={focus:()=>termNow()?.t?.focus(),text:()=>{const b=termNow()?.t?.buffer.active,out=[];if(b)for(let y=0;y<b.length;y++)out.push(b.getLine(y)?.translateToString(true)??'');return out.join('\n')},
  screen:()=>{const t=(termNow()?.hist||termNow())?.t,b=t?.buffer.active,out=[];if(b){const top=b.length-t.rows-Math.round(t.getViewportY?.()??(b.baseY-b.viewportY));for(let y=0;y<t.rows;y++)out.push(b.getLine(top+y)?.translateToString(true)??'')}return out.join('\n')}};
`;
