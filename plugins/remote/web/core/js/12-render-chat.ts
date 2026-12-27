// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`/* A row as it was drawn: the Copy button added to it later (addCopy) is not a change. */
const drawnAs=n=>{if(!n.querySelector?.('.copy-btn'))return n.outerHTML??n.textContent;const c=n.cloneNode(true);for(const b of c.querySelectorAll('.copy-btn'))b.remove();return c.outerHTML};
/* These nodes, taking from old each one that is unchanged: by its key (data-key, a step's data-tool), else in order. A changed run of steps keeps its box and its unchanged steps. */
const keyOf=n=>n.nodeType===1&&(n.dataset.key||n.dataset.tool)||'',shell=n=>n.cloneNode(false).outerHTML;
const parseRows=html=>{const t=document.createElement('div');t.innerHTML=html;return [...t.childNodes]};
function matchRows(old,next){const byKey=new Map(old.filter(keyOf).map(o=>[keyOf(o),o])),loose=old.filter(o=>!keyOf(o)),used=new Set();
  return next.map(n=>{const key=keyOf(n),o=key?byKey.get(key):loose[0];if(!o||used.has(o)||o.nodeType!==n.nodeType)return n;const same=drawnAs(o)===drawnAs(n);if(!same&&!(key&&n.classList.contains('tools')&&shell(o)===shell(n)))return n;used.add(o);if(!key)loose.shift();if(!same)morph(o,n.innerHTML);return o})}
/* Exactly these nodes, in this order. What goes is removed first, so a node that stays is never moved: a move drops its selection and its own scroll. */
function placeRows(el,nodes){const keep=new Set(nodes);for(const n of [...el.childNodes])if(!keep.has(n))n.remove();let at=el.firstChild;for(const n of nodes)if(n===at)at=at.nextSibling;else el.insertBefore(n,at)}
function morph(el,html){placeRows(el,matchRows([...el.childNodes],parseRows(html)))}
/* The transcript, drawn in parts (a message and the steps after it), each kept with the html it came from. An update compares those
   strings and parses only the parts that changed: a long chat costs an update no more than a short one (12-26: before, every
   update parsed the whole chat, compared it with the page and laid out each row that has a Copy button again). */
let chatParts=[],chatEnd=[];
function drawChat(html,end){const el=$('messages'),had=new Map(),left=[],fresh=[];
  for(const p of chatParts)if(p.nodes[0]?.parentNode===el){const l=had.get(p.html);if(l)l.push(p);else had.set(p.html,[p])}
  const next=(html?html.split(/(?=<div class="msg [^"]*" data-key=")/):[]).map(h=>had.get(h)?.shift()||{html:h,nodes:null});
  for(const l of had.values())for(const p of l)left.push(...p.nodes);
  const changed=next.filter(p=>!p.nodes);for(const p of changed)p.nodes=parseRows(p.html);
  const rows=matchRows(left,changed.flatMap(p=>p.nodes));for(const p of changed)p.nodes=rows.splice(0,p.nodes.length);
  /* The reply being written keeps its bubble: only its new blocks change. */const live=current?.streaming&&chatEnd.find(n=>n.parentNode===el&&n.querySelector?.('.live-text')),t=live&&end.includes('live-text')?live.querySelector('.live-text'):null;
  const tail=matchRows(chatEnd.filter(n=>n.parentNode===el&&!(t&&n===live)),parseRows(end));if(t){const k=tail.findIndex(n=>n.querySelector?.('.live-text')),n=tail[k];live.className=n.className;patchLive(t,current.streamingHtml||esc(current.streaming));t.className=n.querySelector('.live-text').className;tail[k]=live}
  const nodes=[...next.flatMap(p=>p.nodes),...tail];for(const n of nodes)if(n.parentNode!==el&&n.nodeType===1)fresh.push(n);if(t)fresh.push(live);
  placeRows(el,nodes);chatParts=next;chatEnd=tail;addCopy(fresh)}
/* Drafts to the phone clipboard (brook 11-05): a Copy button on each code/quote block in a message, and one top-bar button that pulls the Mac clipboard. */
const copyBlocks='.bubble pre:not(.diagram pre), .bubble blockquote, .msgcard pre';
function addCopy(rows){for(const r of rows)for(const b of r.querySelectorAll(copyBlocks)){if(b.querySelector(':scope>.copy-btn'))continue;const x=document.createElement('button');x.type='button';x.className='copy-btn';x.textContent='Copy';b.append(x)}}
function copyText(text,btn){const ok=()=>{if(btn){btn.textContent='Copied';setTimeout(()=>{btn.textContent=btn.id?'':'Copy'},1500)}else clipSay('Copied')};return navigator.clipboard.writeText(text).then(ok,()=>clipSay('Copy failed'))}
function clipSay(t){composerStatus(t);setTimeout(()=>composerStatus(''),1500)}
document.addEventListener('click',e=>{const b=e.target.closest?.('.copy-btn');if(!b)return;e.preventDefault();e.stopPropagation();const box=b.parentElement,c=box.cloneNode(true);c.querySelector('.copy-btn')?.remove();copyText((box.tagName==='PRE'?c.textContent:c.innerText).replace(/\n$/,'').trim(),b)},true);
/* The Mac clipboard: ⌘⇧V by default (features/settings/js/20b-shortcuts.ts; the top-bar button is gone, brook 11-17). */function clipPull(){
/* Safari needs the write inside the tap: hand it a promise of the text. */
const p=pageApi('getClipboard').then(r=>String(r.text||''));if(window.ClipboardItem&&navigator.clipboard.write){navigator.clipboard.write([new ClipboardItem({'text/plain':p.then(t=>new Blob([t],{type:'text/plain'}))})]).then(()=>clipSay('Copied the Mac clipboard'),()=>p.then(t=>copyText(t)))}else p.then(t=>copyText(t)).catch(()=>clipSay('Could not read the Mac clipboard'))}
function renderChat(stick=true){hooks.run('beforeRender');const keep=stick?null:anchor();const jobs=new Set([...document.querySelectorAll('details.background[open]')].map(el=>el.dataset.background));if(newChat){paintThinking('');$('steers').innerHTML='';$("title").textContent="New chat";$("messages").innerHTML=newChat.sent?'<div class="msg user"><div class="bubble">'+esc(newChat.sent)+'</div></div>'+waitDoodle(true):waitDoodle(false,'New chat');paintNewChat();updateSend();return}if(!current){paintThinking('');$('steers').innerHTML='';$("title").textContent="phi";$("messages").innerHTML='<div class="empty">Run <b>/rc</b> in a Pi session</div>';$("send").disabled=true;return}
$("title").textContent=sessions.find(x=>x.id===current.id)?.line||current.name;renderPiFooter();updateSend();renderModel();
const alt=hooks.run('chatView',current);
if(alt)stick=false;const blocks=alt?[]:chatBlocks(current,thinkingLine(current)),/* What is going on now comes after his unsent words. */now=b=>b.live||b.ask||b.kind==='wait'||b.kind==='pagecard',html=alt?'':(current.older?'<div class="older-row" data-key="older"><button type="button" class="older" id="loadOlder">Show '+current.older+' earlier</button></div>':'')+drawBlocks(blocks.filter(b=>!now(b)),true),end=alt?alt.html:promptRows(current,false)+/* One slot, always last (brook 11-02): a message just sent sits above the Thinking/wait line, so nothing swaps places when Pi picks it up. */drawBlocks(blocks.filter(now),true);
const askOpen=document.querySelector('.ask-write:not([hidden])'),askTa=askOpen?.querySelector('textarea'),askKeep=askOpen&&{id:askOpen.closest('.ask')?.dataset.ask||'job:'+askOpen.closest('.ask')?.dataset.job,value:askTa.value,focus:document.activeElement===askTa,a:askTa.selectionStart,b:askTa.selectionEnd,sent:askTa.disabled};drawChat(html,html||end?end:waitDoodle(!liveOk,'Empty chat'));paintThinking(blocks.find(b=>b.kind==='wait')?.text||'');/* Order is Pi's Mac dock (chat-viewport.js): chat, queued Steering rows, the Working line, widgets (status, todo), input. */morph($('steers'),!alt?promptRows(current,true):'');if(askKeep){const box=[...document.querySelectorAll('.ask')].find(el=>(el.dataset.ask||'job:'+el.dataset.job)===askKeep.id),f=box?.querySelector('.ask-write');if(f){const t=f.querySelector('textarea');box.querySelector('[data-ask-other]')?.classList.add('picked');f.hidden=false;t.value=askKeep.value;if(askKeep.sent)for(const b of box.querySelectorAll('button,textarea'))b.disabled=true;if(askKeep.focus){t.focus({preventScroll:true});try{t.setSelectionRange(askKeep.a,askKeep.b)}catch{}}}}for(const c of document.querySelectorAll('.ask-many'))mqPaint(c);loadImages();for(const el of document.querySelectorAll('details.background'))if(jobs.has(el.dataset.background))el.open=true;updateSend();saveCache();if(alt?.top){setFollow(false);$("chat").scrollTop=0}else if(stick){setFollow(true);toBottom()}else restore(keep);showSomething()}
/* Never leave the page blank: if the list changed under the reader (a send, the window sliding, iOS momentum) and no message is in view, jump to the newest. */
/* Whatever resizes the chat (keyboard, attachments, helper rows, rotation), it must never end up showing nothing. */
if(window.ResizeObserver)new ResizeObserver(()=>{if(!$('chat').hidden)showSomething()}).observe($('chat'));
function showSomething(){const c=$("chat"),m=$("messages");if(!m.children.length)return;const r=c.getBoundingClientRect();if([...m.children].some(e=>{const b=e.getBoundingClientRect();return b.height&&b.bottom>r.top&&b.top<r.bottom}))return;setFollow(true);toBottom()}
`;
