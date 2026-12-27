// Phone page script, verbatim, in page order.
// brook 11-26 (iPad, 4u): the stacked strips above the input (jobs line, todo bar, 4u strip, a second jobs line) "moved to
// the inspector; I don't need them here; or at most one short line like: 3 helpers 1 cron 3 4u". One line of counts, styled
// like the footer (plain words and numbers, spaces, no dots or separators). Each count opens the inspector at its section.
// Hidden when every count is zero. The todo list and the 4u strip themselves now live in the inspector (Todo, 4u sections);
// brook 12-03: the spinner keeps only Pi's working text; waits and the 4u count (every session) ride this line, spaces only.
// the idle "N background job running until ..." status row is dropped (the inspector's Cron jobs carries it).
import { stripParts } from "../../../../../core/strip-line.ts";
export default String.raw`const wsStrip=(()=>{const b=document.createElement('div');b.className='ws-strip';b.id='wsStrip';b.dataset.wsStrip='';b.hidden=true;const h=$('box')||document.querySelector('form.composer .box');h.parentNode.insertBefore(b,h);
b.onclick=e=>{const g=e.target.closest('[data-insp-go]');const k=g?.dataset.inspGo==='jobs'?'cron':g?.dataset.inspGo;if(k&&inspTabOf(k))inspGo({type:'tab',tab:inspTabOf(k)});else ws.toggleInspector(true);if(k)requestAnimationFrame(()=>document.querySelector('#inspector [data-insp-sec="'+k+'"]')?.scrollIntoView({block:'start'}))};return b})();
/* The todo bar and the 4u strip keep their behaviour (fold, x, keys); they just sit in the inspector now. */
{const t=$('todoBar');$('inspTodo').append(t);/* The Mac-built helper rows (glyph, stale) sit under the hub's helper rows. */$('inspHelpers').after($('helpers'));}
/* brook 12-03: one strip function for Mac and phone (core/strip-line.ts stripParts, embedded verbatim): helpers, '1 question', 'waiting on <session>', check, jobs, 4u, todo; spaces only. */
${String(stripParts)}
function wsCounts(c){const t=hasScreen()?scr('todo'):undefined,hs=(c?.helpers||[]).filter(h=>h.running).length||(hasScreen()?(scr('subagents')||[]).filter(r=>r.running!==false).length:0),st=hasScreen()?scr('status'):undefined;
return {helpers:hs,questions:c?.question?1:0,status:st?st.text:'',jobs:(c?.jobList||[]).filter(j=>j.state==='running').length,extra:hooks.run('stripParts',c)||[],todo:t&&t.done<t.total?t:null}}
function wsWorkLine(c){return stripParts(wsCounts(c))}
function renderWsStrip(){const p=current&&!newChat?wsWorkLine(current):[],t=p.map(x=>x[1]).join('  ');wsStrip.hidden=!p.length;
const h=p.map(x=>'<button type="button" data-insp-go="'+x[0]+'" aria-label="'+esc(x[1])+', open in the inspector">'+esc(x[1])+'</button>').join('');if(wsStrip.innerHTML!==h)wsStrip.innerHTML=h;document.body.classList.toggle('ws-strip-on',!!p.length);
const n=wsCounts(current);$('inspTodo').hidden=!n.todo;for(const [s,el] of inspAdded)s.hidden=el.hidden;/* One helper list: the Mac rows only when the hub sent none. */$('helpers').classList.toggle('insp-dup',!!(current?.helpers||[]).length)}
wsWatch(renderWsStrip);hooks.on('newChat',renderWsStrip);
`;
