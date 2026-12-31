// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`$("input").addEventListener('beforeinput',e=>{const own=lineKey&&!lineKey.shift&&performance.now()-lineKey.at<1000;lineKey=null;if(own&&!e.shiftKey&&(e.inputType==='insertLineBreak'||e.inputType==='insertParagraph')&&!e.isComposing&&!composing&&returnSends()){e.preventDefault();$("form").requestSubmit()}});
// Voice input through the browser's speech recognition (Safari/Chrome on iOS, Chrome on the Mac). Voice in the + menu and ⌃M toggle it (brook 12-03: no mic button in the input bar).
const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;let speech=null;
const voiceItem=()=>document.querySelector('#actions [data-action=voice]');
function setMic(on){const b=voiceItem();b.setAttribute('aria-pressed',String(on));b.querySelector('b').textContent=on?'Stop voice':'Voice'}
function toggleVoice(){if(!Speech)return;if(speech){speech.stop();return}const r=new Speech(),input=$('input'),base=input.value?input.value.replace(/\s*$/,' '):'';r.lang=localStorage.phiRemoteVoiceLang||navigator.language||'zh-CN';r.interimResults=true;r.continuous=true;
r.onresult=e=>{let text='';for(const x of e.results)text+=x[0].transcript;input.value=base+text;input.dispatchEvent(new Event('input'))};
r.onerror=e=>{if(e.error==='not-allowed'||e.error==='service-not-allowed')composerStatus('Allow microphone and Siri dictation to use voice input');};
r.onend=()=>{speech=null;setMic(false);input.focus()};speech=r;setMic(true);try{r.start()}catch{speech=null;setMic(false)}}
if(Speech)voiceItem().hidden=false;
// Scroll the open file or the conversation from the keyboard: ↑↓ about half a screen, Space/PageUp/PageDown a page,
// ⌘↑/⌘↓ or Home/End to the ends. ⌘↑↓ and Page keys also work while the message box is focused.
/* The reader scrolls, also right after typing; earlier messages wait for the end of the glide (13b-older.ts). */
function keyScrolling(up){userScrollUntil=Date.now()+1200;layoutUntil=0;olderStir=Date.now();if(up&&$('chat').scrollTop>0)setFollow(false)}
function scrollKey(e){const typingIn=e.target.closest?.('textarea,input,[contenteditable]'),mod=e.metaKey||e.ctrlKey;
// ⌥↑/⌥↓ scroll the chat a page, even while typing (↑/↓ in the box are Pi's history).
if(e.altKey&&!mod&&(e.key==='ArrowUp'||e.key==='ArrowDown')&&(!typingIn||typingIn===$('input'))&&$('sheet').hidden){const el=!$('fileView').hidden?$('fileScroll'):$('chat');e.preventDefault();if(el===$('chat'))keyScrolling(e.key==='ArrowUp');el.scrollBy({top:(e.key==='ArrowUp'?-1:1)*el.clientHeight*.85,behavior:'smooth'});return true}
if(e.altKey)return false;
const boxed=typingIn===$('input');if(typingIn&&!(boxed&&(mod&&(e.key==='ArrowUp'||e.key==='ArrowDown')||e.key==='PageUp'||e.key==='PageDown')))return false;
if(!$('sheet').hidden||!$('imageViewer').hidden||!$('actions').hidden||!ncBox.hidden)return false;
const el=!$('fileView').hidden?$('fileScroll'):document.body.classList.contains('files-open')?$('filesPanel'):$('chat');if(!el)return false;
const page=el.clientHeight*.85,line=Math.round(el.clientHeight*.45),max=el.scrollHeight;let top=null,by=null;
if(mod&&e.key==='ArrowUp'||e.key==='Home')top=0;else if(mod&&e.key==='ArrowDown'||e.key==='End')top=max;
else if(e.key==='ArrowUp')by=-line;else if(e.key==='ArrowDown')by=line;else if(e.key==='PageUp'||e.key===' '&&e.shiftKey)by=-page;else if(e.key==='PageDown'||e.key===' ')by=page;else return false;
e.preventDefault();if(el===$('chat'))keyScrolling(by<0);if(top!==null){/* 12-10: set again next frame, which stops a smooth Page/Space scroll still running (it carried on past the jump) */el.scrollTop=top;requestAnimationFrame(()=>{el.scrollTop=top});if(el===$('chat'))setFollow(top>=max)}else el.scrollBy({top:by,behavior:'smooth'});return true}
// Keyboard model: Typing (the message box or editor has focus) and Reading (nothing does). Esc goes to
// Reading; there ↑↓/Space scroll, single keys press buttons, and Enter returns to Typing. Open menus,
// sheets and panels take ↑↓ to move between their buttons and Enter to press one.
let kbd=false;
function readingMode(){return kbd&&!document.activeElement?.closest?.('textarea,input')}
function markKeyboard(on){if(kbd===on)return;kbd=on;document.body.classList.toggle('kbd',on);updateSend()}
addEventListener('pointerdown',e=>{if(e.pointerType==='touch')markKeyboard(false)},{passive:true});
$('input').addEventListener('focus',()=>updateSend());$('input').addEventListener('blur',()=>setTimeout(updateSend));
function openPanel(){for(const id of ['sheet','actions'])if(!$(id).hidden)return $(id);if(document.body.classList.contains('files-open')&&$('fileView').hidden&&($('filesPanel').contains(document.activeElement)||!document.activeElement?.closest?.('textarea,input')))return $('filesPanel');if(document.body.classList.contains('open'))return document.querySelector('aside.list');return null}
function panelButtons(el){return [...el.querySelectorAll('button')].filter(b=>!b.disabled&&!b.hidden&&b.offsetParent!==null&&!b.closest('[hidden]'))}
function focusIn(el,pick){const items=panelButtons(el);const b=(pick&&el.querySelector(pick))||items[0];b?.focus();b?.scrollIntoView({block:'nearest'})}
function moveFocus(el,dir){const items=el===$('filesPanel')?panelButtons(el).filter(b=>b.classList.contains('file-row')):el===document.querySelector('aside.list')?panelButtons(el).filter(b=>b.dataset.id):panelButtons(el);if(!items.length)return;const i=items.indexOf(document.activeElement);const n=i<0?(dir>0?0:items.length-1):Math.max(0,Math.min(items.length-1,i+dir));items[n].focus();items[n].scrollIntoView({block:'nearest'})}
/* A panel that opens gets the focus a moment later, unless he went to a text box meanwhile: his keys stay there. 'always':
   after a dialog, when the iPhone puts the cursor back in the message box by itself. */
function soon(f,always){const was=document.activeElement;setTimeout(()=>{const a=document.activeElement;if(always||a===was||!a?.closest?.('textarea,input'))f()},60)}
function readHere(){markKeyboard(true);($('fileView').hidden?$('chat'):$('fileScroll')).focus({preventScroll:true});updateSend()}
// Quick switcher (⌘K / ⌘P / ⇧⌘P, or P in reading mode): type to filter sessions by name or folder,
// ↑↓ to choose, ⏎ to open. With no query the previous session is selected, so ⌘K ⏎ flips back.
let switcherItems=[],switcherIndex=0,switcherReturn=null;
/* A switcher scope other than Sessions (features/switcher: Files, Folders, Conversations, Text) fills the list itself. */
function renderSwitcher(){const q=$('switcherInput').value.trim();if(hooks.run('switcherRender',q))return;const order=orderedSessions(sessions);
let list=order.map((s,i)=>({s,score:q?Math.max(fuzzy(q,s.name)*2,fuzzy(q,shortPath(s.cwd))):1,i})).filter(x=>x.score>0);
if(q)list.sort((a,b)=>b.score-a.score||a.i-b.i);switcherItems=list.map(x=>({kind:'session',s:x.s})).slice(0,50);switcherItems.push({kind:'new'});
if(!q){const prev=switcherItems.findIndex(x=>x.s?.id===previousSession&&previousSession!==active);switcherIndex=prev>=0?prev:Math.min(switcherItems.length-1,switcherItems.findIndex(x=>x.s?.id!==active))}else switcherIndex=0;
if(switcherIndex<0)switcherIndex=0;paintSwitcher()}
`;
