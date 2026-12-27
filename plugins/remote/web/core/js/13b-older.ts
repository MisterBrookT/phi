// Earlier messages (brook 12-28, "Show N earlier": "remove this, no need"). They come by themselves, some turns at a time, while he is still
// three screens below the first one held, as in Roam's list; opening a chat asks for none, unless what it opens with cannot be scrolled.
export default String.raw`let olderRead=null,olderBad='',olderOff=false,olderResets=0,olderStir=0,olderFinger=false;
const hasOlder=s=>!!s&&(s.older||0)>(s.first||0);
/* At the top: nothing, unless a load failed or the session goes further back than Pi sends. */
const olderLine=html=>'<div class="older-row" data-key="older">'+html+'</div>';
const olderRow=()=>hasOlder(current)?(olderBad===current.id?olderLine('Earlier messages did not load.<button type="button" class="older">Try again</button>'):''):current.cut||current.first?olderLine('Older messages are not here.'):'';
/* A read that starts over (the hub restarted) while he reads further up starts at the first message he holds, not at the last turns. */
const olderFrom=s=>s&&s===current&&!follow&&s.messages[0]?.id?'&from='+encodeURIComponent(s.messages[0].id):'';
/* Pi's window slides and the phone keeps what left it. At the end nobody reads those: a chat left open for days stays small. */
const olderTrim=s=>{const cut=s.messages.length-200;return cut<200?s:{...s,messages:s.messages.slice(cut),older:s.older+cut}};
function olderCheck(){const c=$('chat'),h=c.clientHeight,room=c.scrollHeight-h;if(!h||olderRead||olderOff||newChat||!hasOlder(current)||olderBad===current.id)return;if(room<=4||room-c.scrollTop>4&&c.scrollTop<3*h)olderLoad()}
/* A place set while the chat glides (a page key, the ↓ button) ends the glide, and Safari drops one set under a moving finger or its momentum: rows go in once the chat rests. A finger that never reported its end counts for 3 s. */
const olderRest=()=>new Promise(ok=>{const look=()=>Date.now()-olderStir>(olderFinger?3000:140)?ok():setTimeout(look,40);look()});
/* now: he asked for them (Try again), so they do not wait for the chat to rest. */
function olderLoad(now){if(olderRead)return;const s=current,id=s?.id;if(!hasOlder(s))return;const resets=olderResets;
olderRead=(async()=>{try{const r=await api(sessionPath('read',id)+'?before='+s.older+'&after='+s.cursor);if(!now)await olderRest();if(current?.id!==id||resets!==olderResets)return;if(r.reset){await sync(id);return}
const next=olderState(current,r);if(next.older===current.older&&hasOlder(next))throw Error('no earlier messages in the answer');current=next;renderChat(follow&&atBottom())}catch(e){console.warn(e);if(current?.id===id){olderBad=id;renderChat(follow&&atBottom())}}})();
void olderRead.then(()=>{olderRead=null;olderCheck()})}
{const c=$('chat'),finger=e=>{olderFinger=e.touches.length>0;olderStir=Date.now()};for(const k of ['touchstart','touchmove','touchend','touchcancel'])c.addEventListener(k,finger,{passive:true});
c.addEventListener('scroll',()=>{if(Date.now()-olderStir<1000)olderStir=Date.now();olderCheck()},{passive:true});
$('messages').addEventListener('click',e=>{if(!e.target.closest('.older'))return;olderBad='';olderLoad(true);renderChat(false)})}
`;
