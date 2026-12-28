
// Phone page script, verbatim, in page order (split, brook 11-10).
import { chatBlocksSource } from "../chat-blocks.ts";
import { FIRST_STYLE, STYLES } from "../chat-styles.ts";
export default String.raw`/* The Mac's subagent lines, the Mac-built text in the same place: directly above the input (brook 11-09). */
function renderHelpers(){/* Helpers are the subagents part only (core/screen-state.ts): the Mac-built line, glyph and stale, drawn as given (brook 11-17 step 5). */const box=$('helpers'),rows=hasScreen()?(scr('subagents')||[]):[];box.hidden=!rows.length;box.innerHTML=rows.map(r=>{const [a,...rest]=String(r.line||'').split('  ');return '<p class="sa-row'+(r.stale?' stale':'')+'" data-sa>'+/* brook 11-17: the Mac glyph; a running row spins with the Mac frames on the shared clock (02-stream.ts). */(r.running===false?'<span class="sa-g">'+esc(r.glyph||'')+'</span> ':'<span class="spin sa-g">'+SPIN[spinK]+'</span> ')+'<b>'+esc(a)+'</b>'+(rest.length?'  '+esc(rest[0]):'')+(rest.length>1?'  <span class="sa-dim">'+esc(rest.slice(1).join('  '))+'</span>':'')+'</p>'}).join('')}
/* One card component for everything that lands in a chat (brook 11-05): tool, session chat, watchdog note, a plugin's own (hooks 'quietCard').
   Same width, radius, padding and left edge; only the tint differs. Older Macs still send the folded "quiet" form: rebuild it here. */
function asCard(m){const h=m.html||'';if(/^<div class="msgcard /.test(h))return h;const t=m.text||'',summary=(h.match(/<summary>([\s\S]*?)<\/summary>/)||[])[1]||'';const c=t.match(/^\[chat \w+ from session "([^"]+)", thread (\w+)\]\n\n([\s\S]*?)(\n\n(?:Reply with chat send|Answer with chat send|This task is now yours|This answers your earlier)[\s\S]*)?$/);if(c)return '<div class="msgcard mc-chat"><div class="mc-head"><b>'+esc(c[1])+'</b><small>thread '+esc(c[2])+'</small></div><div class="mc-body plain">'+esc(c[3])+'</div>'+(c[4]?'<div class="mc-extra">'+esc(c[4].trim())+'</div>':'')+'</div>';return hooks.run('quietCard',t,summary)||'<div class="msgcard"><div class="mc-head"><small>'+summary+'</small></div><div class="mc-body plain">'+esc(t)+'</div></div>'}
/* What the chat holds (core/chat-blocks.ts, embedded verbatim) and how each style shows it (core/chat-styles.ts). The last style is kept here too, so a page opens right before the Mac answers. */
${chatBlocksSource}
const STYLES=${JSON.stringify(STYLES)};let density='${FIRST_STYLE}';try{if(Object.hasOwn(STYLES,localStorage.phiDensity))density=localStorage.phiDensity}catch{}
/* One drawing per kind of block; the style's entry is the only thing that differs. 'line' and the failure are in features/steps. */
const runLooks={open:openRun};
const bubble=(m,what)=>'<div class="bubble'+(m.html?' rich':'')+'">'+(m.html||esc(m.text))+imagesHtml(m.images,what)+'</div>';
const noteRow=(m,cls,h)=>'<div class="'+cls+'" data-key="'+esc(m.id)+'">'+h+'</div>';
const blockLooks={
message:({message:m})=>'<div class="msg '+m.role+'" data-key="'+esc(m.id)+'">'+bubble(m,m.role+' image')+'</div>',
card:({message:m})=>m.block?noteRow(m,'tools note-row',block(m)):m.background?background(m.background,m.id):/^<div class="only-you">/.test(m.html)?noteRow(m,'note-row only-you-row',m.html):noteRow(m,'note-row',asCard(m)),
text:({message:m,cont,alone,live},style)=>'<div class="msg assistant'+(cont?' cont':'')+(alone&&style.working==='line'?' alone':'')+(live?'"><div class="bubble live-text'+(m.html?' rich':'')+'">'+(m.html||esc(m.text))+'</div>':'" data-key="'+esc(m.id)+'">'+bubble(m,'assistant image'))+'</div>',
run:(b,style)=>runLooks[style.run](b),
failure:(b,style)=>style.failure==='own'?failLine(b):'',
stopped:(b,style)=>style.failure==='own'?failLine(b,'step-stopped'):'',
question:b=>b.ask?askCard(b.ask):'<div class="tools steps-ask" data-key="'+esc(b.key)+'">'+tool(b.step,b.waits)+'</div>',
picture:b=>'<div class="tool-images">'+imagesHtml(b.step.images,'tool image')+'</div>',
wait:b=>b.writing?'':hooks.run('waitLine',current)||'',
pagecard:()=>hooks.run('card',current)||''};
/* mine: the open chat's own blocks, not another pane's. */function drawBlocks(blocks,mine){const style=STYLES[density];let h='';for(const b of blocks){if(b.kind==='run')hooks.run('run',b,!!mine);h+=blockLooks[b.kind](b,style)}return h}
/* Another pane: what was said and done, and whether it still works (o: busy, question). */function transcript(messages,o){return drawBlocks(chatBlocks({messages,...o}))}
/* One persistent row (like Pi's loader on the Mac): created once, never rebuilt; only its text and hidden flag change. */
/* Turn end while following keeps the Thinking slot's height, blank (the Mac's working row goes blank too): hiding it shrank the chat and slid every row down 53-68px (remote-soak). It collapses only when the reader is not at the bottom, or in another session/after reload. */function paintThinking(t,none){const el=$('thinking');if(!el)return;/* The style says it elsewhere. */if(none){el.hidden=true;el.style.visibility='';return}const tt=el.querySelector('.tl-t'),sid=current?.id||'',keep=!t&&follow&&!el.hidden&&el.dataset.sid===sid;if(t&&tt.textContent!==t)tt.textContent=t;el.dataset.sid=sid;el.style.visibility=keep?'hidden':'';if(el.hidden!==!(t||keep))el.hidden=!(t||keep)}
/* The one Thinking line, mirroring the Mac: Pi's Working loader runs from agent_start to agent_end (busy, streaming included)
   and a wait swaps its text in place; idle, the status row shows the wait or nothing. A question has its own card. */
/* The Thinking row is the screen model's working part (core/screen-state.ts workingPart, one wording with the Mac's Working row and every session list), drawn as given. */function thinkingLine(c){const w=Array.isArray(c?.screen)?c.screen.find(r=>r.kind==='working')?.working:undefined;return c&&!c.question&&w?w.text:''}
// Follow the bottom while Pi writes, until the reader scrolls up. Only the reader's own scrolling
// stops following; content changes never do. The ↓ button (or scrolling back down) resumes it.
let follow=true,touching=false,userScrollUntil=0;
function atBottom(){const c=$("chat");return c.scrollHeight-c.scrollTop-c.clientHeight<4}
function nearBottom(){return follow}
/* Lines of text are not whole pixels high (22.4 px) and a scroll place is, so at each new line all that stands above the end would hop by up to
   a pixel, the running steps line with its mark too. What is missing to a whole pixel goes above the first message: then the end is a whole pixel and rows stay. */
function toBottom(){const c=$("chat"),m=$("messages"),had=parseFloat(m.style.paddingTop)||0;let h=-had;for(const e of c.children)h+=e.getBoundingClientRect().height;const add=c.scrollHeight>c.clientHeight?Math.ceil(h)-h:0;if(Math.abs(add-had)>.001)m.style.paddingTop=add?add+'px':'';c.scrollTop=c.scrollHeight}
/* ↓ sits just above the composer (live strip included), never over its buttons. */function placeToBottom(){const b=$("toBottom"),f=$("form");if(b.hidden||!f)return;b.style.bottom=Math.max(12,innerHeight-f.getBoundingClientRect().top+10)+'px'}
let followOff="";function setFollow(on){if(follow&&!on)followOff=Math.round(performance.now()/1000)+":"+(new Error().stack||"").split("\n").slice(2,3).join("").replace(/.*\//,"").slice(0,40)+":t"+(touching?1:0)+":"+$("chat").clientHeight;follow=on;$("toBottom").hidden=on;if(!on){const th=$('thinking');if(th&&th.style.visibility==='hidden'){th.hidden=true;th.style.visibility=''}}placeToBottom()}addEventListener('resize',placeToBottom);if(window.ResizeObserver)new ResizeObserver(placeToBottom).observe($("form"));
/* Diagnostics the page sends with its build check (relay /version query, read with wrangler tail): layout facts only, no text. */
/* Sent only when something looks wrong (follow lost while typing) or when turned on (localStorage.phiDiag="1"). */window.phiDiagNow=()=>{let on=false;try{on=localStorage.phiDiag==="1"}catch{}return on||(!follow&&document.activeElement===$("input"))?window.phiDiag():""};window.phiDiag=()=>{const c=$("chat"),f=$("form"),vv=window.visualViewport,m=$("messages").lastElementChild,R=x=>Math.round(x);const fr=f.getBoundingClientRect(),mr=m?m.getBoundingClientRect():null;return ['ih'+R(innerHeight),'vv'+(vv?R(vv.height)+'@'+R(vv.offsetTop):'-'),'ch'+R(c.clientHeight),'gap'+R(c.scrollHeight-c.scrollTop-c.clientHeight),'f'+(follow?1:0),'tb'+($("toBottom").hidden?0:1),'ft'+R(fr.top),'mb'+(mr?R(mr.bottom):'-'),'in'+R($("input").offsetHeight),'kb'+(document.body.classList.contains('keyboard')?1:0),'ko'+getComputedStyle(document.documentElement).getPropertyValue('--keyboard-offset').trim(),'fo'+(document.activeElement===$("input")?1:0),'t'+(touching?1:0),'u'+R(Math.max(0,userScrollUntil-Date.now())),'off'+followOff,'now'+R(performance.now()/1000),'tr'+(window.phiTraceLog||[]).slice(-8).join(','),/iPad|Macintosh.*Mobile|Safari/.test(navigator.userAgent)&&!/Chrome/.test(navigator.userAgent)?'webkit':'other'].join(' ')};
/* Trace hook (brook 11-27, spec/PhoneSync.tla): each step the model names (Nudge, Respond, Timeout, Wake, Reconnect, Watchdog, ScrollUp,
   ToBottom) is one line here (last 50), and phiDiag reports the last 8 as "tr…". spec/README.md "Trace" lists them. */
function phiTrace(name){const l=window.phiTraceLog||(window.phiTraceLog=[]);l.push(name+'@'+Math.round(performance.now()/100)/10);if(l.length>50)l.splice(0,l.length-50)}window.phiTraceLog=window.phiTraceLog||[];
let layoutUntil=0;function userScrolling(){touching=true;userScrollUntil=Date.now()+1200;layoutUntil=0}
/* The rows in view and where they stand. The first one still there afterwards holds the place: the top one can join its neighbour or leave. */
function anchor(c=$("chat"),m=$("messages")){const r=c.getBoundingClientRect(),rows=[];for(const el of m.children){const b=el.getBoundingClientRect();if(b.top>=r.bottom)break;if(b.bottom>r.top+1&&el.dataset.key&&el.dataset.key!=='older')rows.push({key:el.dataset.key,offset:b.top-r.top})}return rows.length?rows:null}
function restore(rows,c=$("chat"),m=$("messages")){if(!rows)return false;const at=new Map([...m.children].map(e=>[e.dataset.key,e])),a=rows.find(x=>at.has(x.key));if(!a)return false;c.scrollTop+=at.get(a.key).getBoundingClientRect().top-c.getBoundingClientRect().top-a.offset;return true}
function askCtx(c){return c?'<div class="ask-ctx">'+esc(String(c).replace(/\*\*|__|\x60/g,'')).replace(/^\s*[-*]\s+/gm,'• ')+'</div>':''}
/* Several questions = one card: one question at a time, ‹ › to move, answers kept in mqState (survive re-renders), one Submit. */
`;
