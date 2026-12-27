// Earlier messages (brook 12-28, "Show N earlier": "remove this, no need"). They come by themselves, some turns at a time, while he is still
// three screens below the first one held, as in Roam's list, back to the session's start: the hub holds the newest 200, the ones before come from the session's own Pi; opening a chat asks for none, unless what it opens with cannot be scrolled.
export default String.raw`let olderRead=null,olderBad='',olderOff=false,olderResets=0,olderStir=0,olderFinger=false,olderAway=false;
/* The first message of a session, once he has been there. */
const olderStart=new Map(),olderHeld=s=>(s.older||0)>(s.first||0);
const hasOlder=s=>!!s&&(olderHeld(s)||!!(s.cut||s.first||s.older<0)&&!!s.messages[0]&&olderStart.get(s.id)!==s.messages[0].id);
/* At the top: nothing, unless a load failed or no Pi runs that has the rest. A session says whether its Pi answers (asks), so the line is there from the first frame and never pushes the chat down later. */
const olderAlone=s=>!olderHeld(s)&&!s.asks;
const olderLine=html=>'<div class="older-row" data-key="older">'+html+'</div>';
const olderRow=()=>!hasOlder(current)||olderBad!==current.id&&!olderAlone(current)?'':olderLine(olderAway||olderAlone(current)?'Older messages show once this session runs again.':'Earlier messages did not load.<button type="button" class="older">Try again</button>');
/* A read that starts over (the hub restarted) while he reads further up starts at the first message he holds, not at the last turns. */
const olderFrom=s=>s&&s===current&&!follow&&s.messages[0]?.id?'&from='+encodeURIComponent(s.messages[0].id):'';
/* What came from the Pi stays in front of an answer that starts over: the hub does not have it. */
const olderKeep=(have,s)=>{const at=have&&olderFrom(have)&&s.messages[0]?have.messages.findIndex(m=>m.id===s.messages[0].id):-1;return at>0?{...s,messages:[...have.messages.slice(0,at),...s.messages],older:s.older-at}:s};
/* Pi's window slides and the phone keeps what left it. At the end nobody reads those: a chat left open for days stays small. */
const olderTrim=s=>{const cut=s.messages.length-200;return cut<200?s:{...s,messages:s.messages.slice(cut),older:s.older+cut}};
function olderCheck(){const c=$('chat'),h=c.clientHeight,room=c.scrollHeight-h;if(!h||olderRead||olderOff||newChat||!hasOlder(current)||olderAlone(current)||olderBad===current.id)return;if(room<=4||room-c.scrollTop>4&&c.scrollTop<3*h)olderLoad()}
/* A place set while the chat glides (a page key, the ↓ button) ends the glide, and Safari drops one set under a moving finger or its momentum: rows go in once the chat rests. A finger that never reported its end counts for 3 s. */
const olderRest=()=>new Promise(ok=>{const look=()=>Date.now()-olderStir>(olderFinger?3000:140)?ok():setTimeout(look,40);look()});
/* now: he asked for them (Try again), so they do not wait for the chat to rest. */
function olderLoad(now){if(olderRead)return;const s=current,id=s?.id;if(!hasOlder(s))return;const resets=olderResets;
olderRead=(async()=>{try{const r=await api(sessionPath('read',id)+'?before='+s.older+'&after='+s.cursor+(olderHeld(s)?'':'&ahead='+encodeURIComponent(s.messages[0].id)));if(!now)await olderRest();if(current?.id!==id||resets!==olderResets)return;if(r.reset||r.gone){await sync(id,true);return}if(r.away){olderBad=id;olderAway=true;renderChat(follow&&atBottom());return}
const next=olderState(current,r);if(r.more===false&&next.messages[0])olderStart.set(id,next.messages[0].id);if(next.older===current.older&&hasOlder(next))throw Error('no earlier messages in the answer');current=next;renderChat(follow&&atBottom())}catch(e){console.warn(e);if(current?.id===id){olderBad=id;olderAway=false;renderChat(follow&&atBottom())}}})();
void olderRead.then(()=>{olderRead=null;olderCheck()})}
{const c=$('chat'),finger=e=>{olderFinger=e.touches.length>0;olderStir=Date.now()};for(const k of ['touchstart','touchmove','touchend','touchcancel'])c.addEventListener(k,finger,{passive:true});
c.addEventListener('scroll',()=>{if(Date.now()-olderStir<1000)olderStir=Date.now();olderCheck()},{passive:true});
$('messages').addEventListener('click',e=>{if(!e.target.closest('.older'))return;olderBad='';olderLoad(true);renderChat(false)})}
`;
