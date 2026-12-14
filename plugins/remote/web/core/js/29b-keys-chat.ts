// Phone page script, verbatim, in page order.
// brook 12-13 ("one keymap for phi, used by both pages"): today's page's actions for the shared keymap's ids (14-keymap.ts)
// that no feature owned before. A tab here is a session (the sidebar row); a pane is a split half (features/workspace).
// Search everywhere and Jump to have no page of their own here yet: they open the session switcher (open quickly), the
// nearest thing; Find is a small box over the chat.
export default String.raw`/* ⌘T: a new session in the last folder (the same sheet as + New). */
keyRun.newTab=()=>{if(typeof newSession!=='function')return false;void newSession()};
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
const keyDivider=d=>{if(!document.body.classList.contains('insp-open'))return false;const w=Math.round(Math.max(220,Math.min(560,(parseInt(getComputedStyle(document.documentElement).getPropertyValue('--insp-w'))||280)-d*40)));
  document.documentElement.style.setProperty('--insp-w',w+'px');try{localStorage.phiFilesW=w}catch{}};
keyRun.dividerLeft=()=>keyDivider(-1);keyRun.dividerRight=()=>keyDivider(1);
keyRun.textReset=()=>setFontSize(0);
/* ⌘F: a small find box over the chat (Phi.app's web view has no find bar of its own); ↩ / ⌘G next, ⇧↩ / ⇧⌘G previous. */
let keyFindQ='';
function keyFindBox(){let b=$('findBox');if(b)return b;b=document.createElement('div');b.id='findBox';b.className='find-box';b.hidden=true;
  b.style.cssText='position:fixed;top:calc(var(--safe-top,0px) + 8px);right:16px;z-index:60';b.innerHTML='<input style="width:240px;padding:6px 10px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:var(--text);font:inherit" type="search" placeholder="Find in chat" aria-label="Find in chat" autocomplete="off">';document.body.append(b);const i=b.firstChild;
  i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();keyFindQ=i.value;keyFindGo(e.shiftKey)}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();b.hidden=true;$('input')?.focus({preventScroll:true})}};return b}
function keyFindGo(back){if(!keyFindQ)return false;const was=document.activeElement;try{window.find?.(keyFindQ,false,back,true)}catch{}if(was&&was.closest?.('#findBox'))was.focus({preventScroll:true})}
keyRun.find=()=>{const b=keyFindBox(),i=b.firstChild;b.hidden=false;i.value=keyFindQ;i.focus();i.select()};
keyRun.findNext=()=>keyFindGo(false);keyRun.findPrev=()=>keyFindGo(true);
/* ⌘K (Clear): the message box, like ⌃C in it. */
keyRun.clear=()=>{const ta=$('input');if(!ta||!ta.value)return false;ta.value='';ta.dispatchEvent(new Event('input',{bubbles:true}))};
`;
