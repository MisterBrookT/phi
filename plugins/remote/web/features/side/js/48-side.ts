// /side <question> or /btw <question> (brook 2026-12-29: "see orca's /side, i want that"): a new session that knows this chat,
// beside it. The page picks its id and shows it at once, with this chat's messages and the question; the session's own Pi writes
// and starts it (remote/session/side.ts). On a wide page it takes the other half of the split; on a phone a row leads back.
// The main chat gets nothing: the command is not a message. When the start fails, the text is back in the main chat's box.
import { sideTitle } from "../../../../../core/side-chat.ts";
export default String.raw`${String(sideTitle)}
/* The side chats opened on this device: [{id, parent, up}]; up = its session has been in the list. */
let sides=ncStored('phiSides',[]);const sidesKeep=()=>ncKeep('phiSides',sides=sides.slice(-40));
const sideOf=id=>sides.find(s=>s.id===id),sideWaits=new Map();
function sideRefusal(text,question){const row=sessions.find(s=>s.id===current?.id);
  if(newChat)return 'This chat is still empty, so there is nothing to ask beside it. Ask here.';
  if(!current)return 'Select a session first.';
  if(current.starting)return 'This side chat is still starting. Try again in a moment.';
  if(!liveOk||!row||row.stale)return "This chat's Pi is not connected, so a side chat cannot start. Try again when it is back.";
  if(!current.messages?.length)return 'This chat is still empty, so there is nothing to ask beside it. Ask here.';
  if(selectedImages.length)return 'A side question is text only. Remove the picture, or add it in the side chat.';
  if(!(current.commands||[]).some(c=>c.name===/^\/(\w+)/.exec(text)[1]))return "This chat's Pi does not know /side yet. Reload it, then try again.";
  return question.length>9900?'The question is too long for /side (10,000 characters at most).':''}
/* What the side chat will hold, as far as this page knows it: no answer that is still being written, no open step. */
function sideDraft(main,id,question){const messages=main.messages.slice();const end=messages.at(-1);if(main.busy&&end?.role==='assistant'&&(!end.tools?.length||end.tools.some(t=>t.output==null)))messages.pop();
  const s={id,name:sideTitle(question),named:true,parent:main.id,starting:true,busy:false,cursor:0,older:main.older||0,first:main.first,messages,delivered:{}};
  for(const k of ['cwd','model','selectedModel','models','scopedModels','modelLabel','thinking','thinkingLevels','commands','context'])s[k]=main[k];return s}
/* It goes into the pane beside the main chat; what was typed in the chat shown there stays that chat's draft. */
function sideShow(main,id){if(!wsSplitOk())return void open(id);
  const sp=wsState.split;if(!sp){wsState.split={a:main,b:id,focus:'a'};delete wsPaneDraft.b;delete wsPaneBottom.b;wsFocusPane('b');return}
  const o=sp.focus==='a'?'b':'a',was=sp[o],typed=wsPaneDraft[o];if(typed){const d=drafts();if(d[was]?.t!==typed){d[was]={t:typed,at:Date.now()};ncKeep('phiDrafts',d)}if(was===main)$('input').value=typed}
  sp[o]=id;delete wsPaneDraft[o];delete wsPaneBottom[o];wsFocusPane(o)}
/* Leave the side chat, when it is shown: the main chat has the page again, at full width. */
function sideLeave(s){const sp=wsState.split;if(sp&&[sp.a,sp.b].includes(s.id)){const p=sp.a===s.id?'a':'b',other=sp[p==='a'?'b':'a'];sp.focus=p;wsClosePane();if(other!==active)void open(other);return}
  if(active===s.id&&!newChat)void open(s.parent)}
async function sideStart(text){const question=text.replace(/^\/\w+\s*/,'').trim(),why=sideRefusal(text,question);if(why){composerStatus(why);return}
  const main=current,id=newId(),w={id,question,parent:main.id};composerStatus('');$('mentionList').hidden=true;
  $('input').value='';$('input').style.height='auto';dropDraft(main.id);updateSend();lastSent={sid:id,text,at:Date.now()};
  seenSessions.set(id,sideDraft(main,id,question));sides.push({id,parent:main.id});sidesKeep();sideWaits.set(id,w);
  if(question)pendingPrompts.push(w.row={id:++promptSequence,cid:id,session:id,text:question,image:false,known:new Set(),failed:false,steer:false});
  w.timer=setTimeout(()=>sideFailed(w,'no answer from its Pi in 30 seconds'),window.__phiStartMs||30000);
  sideShow(main.id,id);if(!question||wsState.split)$('input').focus({preventScroll:true});
  try{await sessionApi('command',[main.id],'',{body:JSON.stringify({text:'/side '+id+(question?' '+question:'')})})}catch(err){sideFailed(w,String(err?.message||'the Mac did not answer'))}}
function sideFailed(w,why){if(!sideWaits.delete(w.id))return;clearTimeout(w.timer);
  /* The question and whatever was written after it go back to the main chat. */
  const shown=active===w.id&&!newChat,more=[...outboxRead().filter(x=>x.sid===w.id).map(x=>x.text),shown?$('input').value:drafts()[w.id]?.t||''].filter(t=>t.trim());
  outboxWrite(outboxRead().filter(x=>x.sid!==w.id));pendingPrompts=pendingPrompts.filter(p=>p.session!==w.id);
  sideLeave(w);sides=sides.filter(s=>s.id!==w.id);sidesKeep();dropDraft(w.id);seenSessions.delete(w.id);
  const back=['/side'+(w.question?' '+w.question:''),...more].join('\n\n'),here=active===w.parent&&!newChat,d=drafts(),was=(here?$('input').value:d[w.parent]?.t||'').trim();
  d[w.parent]={...d[w.parent],t:back+(was?'\n\n'+was:''),s:undefined,e:undefined,at:Date.now()};ncKeep('phiDrafts',d);lastSent=null;if(here)restoreDraft(w.parent);
  composerStatus('The side chat did not start ('+why+'). Your text is back in the main chat.')}
function sideList(){for(const s of [...sides]){const up=sessions.some(x=>x.id===s.id),w=sideWaits.get(s.id);
  if(up&&w){sideWaits.delete(s.id);clearTimeout(w.timer);if(w.row)w.row.sentAt=Date.now();if(active===s.id)void sync(s.id,true);void flushOutbox()}
  if(up&&!s.up){s.up=true;sidesKeep()}
  /* Its Pi was closed: the main chat has the page again. */
  if(!up&&s.up&&liveOk&&sessions.some(x=>x.id===s.parent)){sides=sides.filter(x=>x!==s);sidesKeep();sideLeave(s)}}sideBackPaint()}
const sideBack=document.createElement('button');sideBack.type='button';sideBack.className='side-back';sideBack.id='sideBack';sideBack.hidden=true;$('card').prepend(sideBack);
function sideBackPaint(){const s=!newChat&&!wsState.split&&sideOf(active),main=s&&sessions.find(x=>x.id===s.parent);sideBack.hidden=!main;if(main)sideBack.innerHTML='<span aria-hidden="true">‹</span><span>Main chat</span><b>'+esc(main.name)+'</b>'}
sideBack.onclick=()=>{const s=sideOf(active);if(s)void open(s.parent)};
hooks.on('list',()=>queueMicrotask(sideList));hooks.on('newChat',sideBackPaint);wsWatch(sideBackPaint);
/* The main chat goes on beside it: the pane that is not live reads again when its session has something new. */
let sideHeard={id:'',cursor:0};async function sidePane(d){const sp=wsState.split,id=sp&&sp[sp.focus==='a'?'b':'a'];if(d.id!==id||id===active)return;sideHeard=d;
  for(;;){await sync(id);const has=seenSessions.get(id)?.cursor||0;wsOtherAsked.delete(id);renderSplit();if(sideHeard.id!==id||id===active||has>=sideHeard.cursor)return;await new Promise(r=>setTimeout(r,500))}}
hooks.on('stream',ev=>ev.addEventListener('cursor',e=>void sidePane(JSON.parse(e.data))));
/* Before the form's own submit: the command never goes to the main chat, also not with a picture. */
$('form').addEventListener('submit',e=>{const text=$('input').value.trim();if(!/^\/(side|btw)(\s|$)/.test(text))return;e.preventDefault();e.stopImmediatePropagation();void sideStart(text)},true);
`;
