// Both pages (today's page and the new page): the Inbox (brook 12-18, otty top 5 item 3; Otty's Inbox, "what every tab is
// doing"). One panel: every session of the board (hub event 'groups', plugins/remote/hub/groups.ts, sideBoard) and what it
// is doing: needs you (its question, a 4u card, a run that asks or failed: the board's needs, plus the card the session list
// carries, the same "needs you" the sidebar mark and the dock badge count), working, waiting for a session it started or a
// run to finish, background jobs, idle. No data of its own. The Inbox key (keymap id inbox) or the sidebar's Shortcuts menu
// opens it; a row opens that session; Esc closes it.
export default String.raw`
let inboxEl=null,inboxBefore=null;
/* One row per session (subagents ride their parent's "waiting" line): [group, lines]. */
function inboxRows(board,list){const ss=board?.sessions||[],by=new Map(ss.map(s=>[s.id,s])),info=id=>(list||[]).find(x=>x.id===id)||{};
  return ss.filter(s=>s.kind!=='subagent').map(s=>{const need=(board.needs||[]).filter(n=>n.session===s.id).map(n=>n.text),card=info(s.id).card;
    if(card&&!s.asks)need.push((typeof hooks==='object'&&hooks.run('cardLabel'))||'Card waiting');
    const kids=ss.filter(k=>k.parent===s.id&&k.busy).map(k=>'Waiting for '+k.name+' to finish'),runs=(board.runs||[]).filter(r=>r.session===s.id&&r.status==='running').map(r=>'Waiting for '+r.label);
    const n=Number(s.waiting)||0,jobs=n&&!s.asks?[n+(n>1?' background jobs running':' background job running')]:[];
    const g=need.length?'needs':s.busy?'working':kids.length||runs.length?'waiting':jobs.length?'background':'idle';
    return {s,g,lines:[...need,...(s.busy?['Working']:[]),...kids,...runs,...jobs]}})}
const INBOX_GROUPS=[['needs','Needs you'],['working','Working'],['waiting','Waiting'],['background','Background'],['idle','Idle']];
/* Plugin rows (hook 'inboxRows' -> [{id, g, name, lines[], open()}], brook 12-19: 4u's items) join the same groups; open() runs on pick. */
const inboxPlugin=()=>(typeof hooks==='object'?(hooks.l.inboxRows||[]).flatMap(f=>{try{return f()||[]}catch{return[]}}):[]).filter(r=>r&&r.id&&INBOX_GROUPS.some(([g])=>g===r.g)).map(r=>({s:{id:'plugin:'+r.id,name:r.name},g:r.g,lines:r.lines||[],open:r.open}));
let inboxShown=[];
function inboxHtml(){const rows=[...inboxRows(sideBoard,typeof sessions==='object'?sessions:[]),...inboxPlugin()],mark=t=>typeof needsMark==='function'?needsMark(esc(t)):'';inboxShown=rows;
  const row=r=>'<button type="button" class="inbox-row" data-inbox="'+esc(r.s.id)+'"><span class="inbox-main"><b>'+esc(r.s.name)+'</b>'+r.lines.map(l=>'<small>'+esc(l)+'</small>').join('')+'</span>'+(r.g==='needs'?mark(r.lines[0]):'')+'</button>';
  return (rows.some(r=>r.g==='needs')?'':'<p class="inbox-none">Nothing needs you right now.</p>')
    +INBOX_GROUPS.map(([g,label])=>{const in_=rows.filter(r=>r.g===g);return in_.length?'<p class="inbox-h">'+label+'</p>'+in_.map(row).join(''):''}).join('')}
function inboxGo(id){showInbox(false);
  if(id.startsWith('plugin:')){inboxShown.find(r=>r.s.id===id)?.open?.();return}
  if(typeof sideItems!=='undefined'){const t=sideItems.find(x=>x.session?.id===id||x.id===id);if(t)void(t.outside?openOutside(t):activate(t.id));return}
  if(typeof open==='function'&&id!==active)void open(id)}
/* A redraw keeps the keyboard on its row (12-26: every 1.5 s it fell back to the page); its row gone = the first one. */
function inboxPaint(){if(!inboxEl||inboxEl.hidden)return;const at=inboxEl.contains(document.activeElement)&&document.activeElement.dataset.inbox;inboxEl.querySelector('.inbox-list').innerHTML=inboxHtml();
  if(at){const rows=[...inboxEl.querySelectorAll('[data-inbox]')];(rows.find(b=>b.dataset.inbox===at)||rows[0])?.focus({preventScroll:true})}}
function inboxMake(){const shade=document.createElement('div');shade.className='inbox-shade';shade.id='inboxShade';shade.hidden=true;shade.onclick=()=>showInbox(false);
  const el=document.createElement('div');el.className='inbox';el.id='inbox';el.setAttribute('role','dialog');el.setAttribute('aria-label','Inbox');el.hidden=true;
  el.innerHTML='<p class="inbox-title">Inbox</p><div class="inbox-list"></div>';
  el.onclick=e=>{const b=e.target.closest('[data-inbox]');if(b)inboxGo(b.dataset.inbox)};
  el.addEventListener('keydown',e=>{const rows=[...el.querySelectorAll('[data-inbox]')],i=rows.indexOf(document.activeElement);
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();showInbox(false)}
    else if((e.key==='ArrowDown'||e.key==='ArrowUp')&&rows.length){e.preventDefault();e.stopPropagation();rows[(i+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length].focus()}});
  document.body.append(shade,el);return el}
function showInbox(on){inboxEl||=inboxMake();if(on===!inboxEl.hidden)return;
  if(on){inboxBefore=document.activeElement;if(typeof setDrawer==='function')setDrawer(false);inboxEl.hidden=false;$('inboxShade').hidden=false;inboxPaint();inboxEl.querySelector('[data-inbox]')?.focus({preventScroll:true})}
  else{inboxEl.hidden=true;$('inboxShade').hidden=true;const b=inboxBefore;inboxBefore=null;if(b?.isConnected&&b!==document.body&&!inboxEl.contains(b))b.focus?.({preventScroll:true})}}
/* Esc on the page (focus outside the panel) closes it too, before the page's own Esc handling. */
addEventListener('keydown',e=>{if(e.key==='Escape'&&inboxEl&&!inboxEl.hidden){e.preventDefault();e.stopImmediatePropagation();showInbox(false)}},true);
/* Live: the board changes (event 'groups' on today's page; the new page reads it on its poll). */
setInterval(inboxPaint,1500);
if(typeof hooks==='object')hooks.on('stream',ev=>ev.addEventListener('groups',()=>queueMicrotask(inboxPaint)));
keyRun.inbox=()=>showInbox(!inboxEl||inboxEl.hidden);
`;
