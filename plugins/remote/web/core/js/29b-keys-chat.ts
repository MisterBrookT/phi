// Phone page script, verbatim, in page order.
// brook 12-13 (one keymap for phi): the actions for the keymap's ids (14-keymap.ts)
// that no feature owned before. A tab here is a session (the sidebar row); a pane is a split half (features/workspace).
// Search everywhere and Jump to have no page of their own here yet: they open the session switcher (open quickly), the
// nearest thing; Find is a small box over the chat.
export default String.raw`/* ⌘T: the new chat's page, as the + does. */
keyRun.newTab=()=>newSession();
/* ⌘⇧T: the session closed last (the one left before this one). */
keyRun.reopenTab=()=>{if(!previousSession||previousSession===active||!sessions.some(s=>s.id===previousSession))return false;void open(previousSession)};
/* ⌘⇧U: the next session that needs brook (a question or a card), after the open one. */
keyRun.nextUnread=()=>{const order=orderedSessions(sessions),i=order.findIndex(s=>s.id===active),need=s=>s.asks||s.card;
  const next=[...order.slice(i+1),...order.slice(0,Math.max(0,i))].find(need);if(!next)return false;void open(next.id)};
keyRun.jumpTo=keyRun.searchAll=()=>{if(typeof showSwitcher!=='function')return false;showSwitcher(true)};
/* ⌘↑ ⌘↓: the chat, the open file or Files to the top / the latest (scrollKey, 29-keys); ⌃⌘arrows need a split. */
keyRun.pageUp=keyRun.pageDown=e=>scrollKey(e);
keyRun.paneLeft=keyRun.paneUp=()=>keyRun.prevPane?.();keyRun.paneRight=keyRun.paneDown=()=>keyRun.nextPane?.();
/* ⇧⌘← / ⇧⌘→: the inspector edge is the divider here (its width, like dragging it). */
const keyDivider=d=>{if(!document.body.classList.contains('insp-open'))return false;panelWidth('insp',(document.querySelector('.inspector')?.offsetWidth||280)-d*40)};
keyRun.dividerLeft=()=>keyDivider(-1);keyRun.dividerRight=()=>keyDivider(1);
keyRun.textReset=()=>setFontSize(0);
/* ⌘F: a small find box over the chat (Phi.app's web view has no find bar of its own); ↩ / ⌘G next, ⇧↩ / ⇧⌘G previous. */
let keyFindQ='';
function keyFindBox(){let b=$('findBox');if(b)return b;b=document.createElement('div');b.id='findBox';b.className='find-box';b.hidden=true;
  b.style.cssText='position:fixed;top:calc(var(--safe-top,0px) + 8px);right:16px;z-index:60';b.innerHTML='<input style="width:240px;padding:6px 10px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:var(--text);font:inherit" type="search" placeholder="Find in chat" aria-label="Find in chat" autocomplete="off">';document.body.append(b);const i=b.firstChild;
  i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(keyFindQ!==i.value)keyFindAt=null;keyFindQ=i.value;keyFindGo(e.shiftKey)}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();b.hidden=true;$('input')?.focus({preventScroll:true})}};return b}
/* One step from the last match, in the chat only: WebKit also finds the words in the find box itself, and the session list has text too. */
let keyFindAt=null;
function keyFindLook(back,wrap){const box=$('findBox').firstChild,words=box.value,sel=getSelection(),chat=$('messages');box.blur();box.value='';sel.removeAllRanges();if(keyFindAt&&chat.contains(keyFindAt.startContainer))sel.addRange(keyFindAt);else sel.collapse(chat,back?chat.childNodes.length:0);
  let hit=false;try{for(let n=0;n<40&&!hit&&window.find(keyFindQ,false,back,wrap);n++)hit=chat.contains(sel.anchorNode)}catch{}if(hit){keyFindAt=sel.getRangeAt(0).cloneRange();if(!atBottom())setFollow(false)}box.value=words;return hit}
/* Not in what is loaded (going back: not further up either): the messages before it come in and it looks again. */
async function keyFindGo(back){if(!keyFindQ)return;const was=document.activeElement,id=current?.id;let hit=keyFindLook(back,!back);while(!hit&&current?.id===id&&await olderLoad(true))hit=keyFindLook(back,!back);if(!hit&&back)keyFindLook(true,true);if(was&&was.closest?.('#findBox'))was.focus({preventScroll:true})}
keyRun.find=()=>{const b=keyFindBox(),i=b.firstChild;b.hidden=false;i.value=keyFindQ;i.focus();i.select()};
keyRun.findNext=()=>keyFindQ&&$('findBox')?void keyFindGo(false):false;keyRun.findPrev=()=>keyFindQ&&$('findBox')?void keyFindGo(true):false;
/* ⌘K (Clear): the message box, like ⌃C in it. */
keyRun.clear=()=>{const ta=$('input');if(!ta||!ta.value)return false;ta.value='';ta.dispatchEvent(new Event('input',{bubbles:true}))};
`;
