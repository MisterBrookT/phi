// Today's page, Pi's steps (its tool calls). The setting "Density" (brook 12-27: "a config that make it look like pi roam ... only show
// the output, instead of stdout everything") picks the style of every pane (core/chat-styles.ts): the steps between two texts as one
// line (Roam's Standard), drawn here, or every step in place with its output.
// The value is the Mac's (config/settings.json density, hub/settings-routes.ts): the event 'density' brings it to every page.
// A click on a line opens that run in the inspector's Steps tab. What a run holds and which
// failures nothing repaired: core/chat-blocks.ts.
//
// The line, a run's words (its tools in the order they were first called) and the steps view follow Pi's Roam
// (apps/roam/plugins/transcript: rows.ts, cards.ts, messages.ts, rows/activity-row.tsx, steps-view.tsx), ported from React:
// MIT License. Copyright (c) 2026 Earendil Inc. Permission is hereby granted, free of charge, to any person obtaining a copy of this
// software and associated documentation files (the "Software"), to deal in the Software without restriction, including without
// limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this
// permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT
// WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
// PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
// WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
// DEALINGS IN THE SOFTWARE.
export default String.raw`
const stepsBox=document.createElement('div');stepsBox.className='steps';inspSection('steps','Steps','inspSteps',stepsBox);
/* The runs of the open chat as last drawn, in order: id (its first step's) -> its steps; stepsElse: those of the other panes.
   stepsPick is the run brook clicked; '' follows the newest. */
let stepsRuns=new Map(),stepsElse=new Map(),stepsPick='',stepsSid='',stepsLit='';
const stepsOpen=new Set(),stepsFull=new Map(),stepsAsked=new Set();
/* No guess from the text that it was only stopped: a red "npm test" prints "cancelled 0". */const stepBad=t=>!!t.isError&&!t.stopped;
/* Why it did not work: brook stopped it, its result never came (Roam's word), or it failed. */const stepEnd=t=>t.stopped?'Stopped':t.output==null?'interrupted':'failed';
const stepLabel=t=>String(t.skill?t.skill.name:t.label||'');
const isThought=t=>t.thought!==undefined;
const stepWhat=t=>isThought(t)?'':!t.skill&&['read','edit','write'].includes(t.name)?stepLabel(t).replace(/^.*\/(?=.)/,''):stepLabel(t);
const stepName=t=>isThought(t)?'Thought':t.job?'Job '+t.job.id:t.skill?'Skill':['grep','find'].includes(t.name)?'Search':t.name.charAt(0).toUpperCase()+t.name.slice(1).replace(/_/g,' ');
const STEP_WORDS={read:['Reading','Read'],edit:['Editing','Edited'],write:['Writing','Wrote'],bash:['Running','Ran'],grep:['Searching','Searched'],find:['Searching','Searched']};
const stepVerb=(t,going)=>{const now=going&&t.output==null;return isThought(t)?now?'Thinking…':'Thought':t.job?stepName(t)+' '+(t.isError?'ended':t.job.state):(t.skill?0:STEP_WORDS[t.name]?.[now?0:1])||stepName(t)};
/* A step in words, as html: what it does, then to what. */const stepNow=(t,going)=>{const w=stepWhat(t);return'<b>'+esc(stepVerb(t,going))+'</b>'+(w?' <span class="step-of'+(t.name==='bash'||t.job?' cmd':'')+'">'+esc(w)+'</span>':'')};
/* A line counts whole seconds (Roam). */const lineDur=ms=>toolDur(Math.floor(ms/1000)*1000).replace(/\.0s$/,'s');
const stepEl=t0=>'<span class="tool-el" data-t0="'+t0+'">'+toolDur(Math.max(0,Date.now()-t0)).replace(/\.\ds$/,'s')+'</span>';
const stepTime=t=>isThought(t)?t.ms>=1000?lineDur(t.ms):'':t.output==null?(t.startedAt?stepEl(t.startedAt):''):t.ms!=null?toolDur(t.ms):'';
/* A run's summary: each kind of tool in the order it was first called. */
const stepKind=t=>t.job?'jobs':t.skill?'skill':t.name==='write'?'edit':t.name==='find'?'grep':t.name;
const STEP_SUMS={jobs:n=>n+' job'+(n===1?'':'s')+' ended',bash:n=>'ran '+n+' command'+(n===1?'':'s'),edit:n=>'made '+n+' edit'+(n===1?'':'s'),read:(n,ts)=>{const f=new Set(ts.map(stepLabel)).size;return'read '+f+' file'+(f===1?'':'s')},
  grep:n=>'searched'+(n===1?'':' '+n+' times'),skill:n=>'loaded '+n+' skill'+(n===1?'':'s'),web_search:n=>'searched the web'+(n===1?'':' '+n+' times'),fetch_content:n=>'opened '+n+' page'+(n===1?'':'s')};
function stepsWords(all){const ts=all.filter(t=>!isThought(t)&&t.name!=='note'),by=new Map();/* Named only when it is all the run did: nearly every model thinks before it acts. */if(!ts.length)return all.some(t=>t.name==='note')?'Note':'Thought';for(const t of ts){const k=stepKind(t);if(by.has(k))by.get(k).push(t);else by.set(k,[t])}
  const s=[...by].map(([k,l])=>STEP_SUMS[k]?.(l.length,l)??'used '+k+(l.length===1?'':' '+l.length+' times')).join(', ');return s.charAt(0).toUpperCase()+s.slice(1)}
hooks.on('run',(b,mine)=>{if(b.steps.length)(mine?stepsRuns:stepsElse).set(b.key,b)});
/* The line of a run: one element from its turn's start to its summary, always of one height. It says the step it is at or what Pi waits
   for, then sums the run up. The red line below says the failures nothing repaired. */
const stepsLine=(key,o)=>'<button type="button" class="step-run'+(o.going?' live':'')+(o.gone?' gone':'')+'" data-key="'+esc(key)+'"'+(o.steps?' data-step-run="'+esc(key)+'" aria-pressed="'+(key===stepsLit)+'"':' disabled')+'>'+(o.going?'<i class="step-mark" aria-hidden="true"></i>':'')+'<span>'+o.words+'</span>'+(o.more||'')+'<small>'+(o.end||'')+'</small>'+(o.steps?lucideSvg('chevron-right',14,'step-go'):'')+'</button>';
runLooks.line=b=>stepsLine(b.key,{going:b.going,steps:b.steps.length,words:!b.going?esc(stepsWords(b.steps)):b.cause?esc(b.cause.text):b.now?stepNow(b.now,true):'Working…',
  more:(b.repaired?'<em class="failed">'+b.repaired+' failed</em>':'')+(b.jobsFailed?'<em class="failed job-failed">'+b.jobsFailed+(b.repaired?' job'+(b.jobsFailed===1?'':'s'):'')+' failed</em>':''),end:b.going?b.since?stepEl(b.since):'':b.ms>=1000?lineDur(b.ms):''});
function failLine(b,cls='step-bad'){const t=b.step;return'<button type="button" class="step-run '+cls+'" data-key="'+esc(b.key)+'" data-step-run="'+esc(b.run)+'" data-step-open="'+esc(t.id)+'"><span>'+esc(((t.name==='bash'?'':stepName(t)+' ')+stepWhat(t)).trim()||stepName(t))+'</span><em>'+stepEnd(t)+(b.more?', and '+b.more+' more':'')+'</em></button>'}
/* A line that goes without a step (a stop, a wait that ended) leaves its room until something comes or the reader scrolls away, so nothing slides. */
let stepsSlot='';
function lineRoom(blocks){const b=blocks.findLast(b=>b.kind==='run');if(b?.going&&!b.steps.length){stepsSlot=b.key;return''}
  if(stepsSlot&&stepsSlot==='r'+(current.messages.at(-1)?.id||current.id)&&!current.streaming&&!current.question&&nearBottom())return stepsLine(stepsSlot,{gone:true,words:''});stepsSlot='';return''}
/* The Steps tab: every step closed (name, what, time); a click opens its input and output. */
/* A call's input as a person reads it; JSON for a tool without a known shape, or one that cannot be read. Pi's text is cut at 2000
   characters (remote-state.ts): then the open strings and brackets are closed again, and the last value ends in "…". */
function stepArgs(s){try{return JSON.parse(s)}catch{}let q=false,o=[];s=s.replace(/(\\(u[0-9a-f]{0,3})?)?\n… truncated$/i,'…');for(let i=0;i<s.length;i++){const c=s[i];if(q){if(c==='\\')i++;else if(c==='"')q=false}else if(c==='"')q=true;else if(c==='{'||c==='[')o.push(c==='{'?'}':']');else if(c==='}'||c===']')o.pop()}
  try{return JSON.parse((q?s+'"':s.replace(/,?\s*…$/,''))+o.reverse().join(''))}catch{return null}}
function stepInput(name,s){if(!s)return'';const a=stepArgs(s),pre=h=>'<pre>'+h+'</pre>',str=v=>typeof v==='string'&&v,lines=(v,sign,tag)=>str(v)?'<'+tag+'>'+esc(v.split('\n').map(l=>sign+l).join('\n'))+'</'+tag+'>':'',at=a&&(str(a.path)||str(a.file_path));
  if(name==='bash'&&a&&str(a.command))return pre(esc(a.command));
  if(at&&name==='read')return pre(esc(at+(a.offset||a.limit?'  lines '+(a.offset||1)+(a.limit?'-'+((a.offset||1)+a.limit-1):' on'):'')));
  if(at&&name==='write'&&str(a.content))return pre(esc(at)+'\n'+lines(a.content,'+ ','ins'));
  if(at&&name==='edit'){const es=(Array.isArray(a.edits)?a.edits:[a]).map(e=>[lines(e?.oldText,'- ','del'),lines(e?.newText,'+ ','ins')].filter(Boolean).join('\n')).filter(Boolean);if(es.length)return pre(esc(at)+'\n'+es.join('\n\n'))}
  if((name==='grep'||name==='find')&&a&&str(a.pattern))return pre(esc([a.pattern,at,str(a.glob)].filter(Boolean).join('\n')));
  return pre(esc(s))}
const STEP_ICONS={'job end':'terminal',note:'info',bash:'terminal',grep:'search',find:'search',web_search:'globe',fetch_content:'globe',read:'file',edit:'pencil',write:'pencil'};
const stepIcon=t=>lucideSvg(isThought(t)?'sparkles':t.skill?'book-open':STEP_ICONS[t.name]||'wrench',16,'ic step-kind');
/* A text's first line in plain words: a thought is Markdown. */const firstLine=s=>(String(s||'').split('\n').find(l=>l.trim())||'').replace(/^\s*(#+|[-*]|>)\s+/,'').replace(/\*\*|\x60/g,'').trim();
/* One step: its icon, words and time; a thought's or a failure's first line below. Open: what went in and what came out. */
function stepRow(t,going){const thought=isThought(t),live=going&&t.output==null,cut=!thought&&!live&&t.output==null,bad=!t.stopped&&(stepBad(t)||cut),open=stepsOpen.has(t.id),full=stepsFull.get(t.id)||t,out=t.output==null?t.live:full.output||t.preview,more=open?'':thought?firstLine(t.thought):bad?firstLine(t.preview||t.output):'';
  return'<div class="step'+(bad?' bad':live?' live':'')+'" data-key="'+esc(t.id)+'"><button type="button" data-step="'+esc(t.id)+'" aria-expanded="'+open+'"'+(thought?'':' title="'+esc(stepLabel(t))+'"')+'>'+stepIcon(t)+'<span class="step-title">'+stepNow(t,going)+'</span><span class="step-end">'+(bad||t.stopped?'<span>'+stepEnd(t)+'</span>':'')+(cut?'':stepTime(t))+'</span>'+lucideSvg('chevron-down',14,'ic step-fold')+(more?'<span class="step-more">'+esc(more)+'</span>':'')+'</button>'
    +(!open?'':'<div class="step-body">'+(thought?'<p class="step-thought">'+thoughtHtml((full.output||t.full||t.thought||'')+(!full.output&&!t.full&&t.cut?'…':''))+'</p>':(full.input?'<h3>Input</h3>'+stepInput(t.name,full.input):'')+'<h3>'+(bad?'Error':'Output')+'</h3><pre class="step-out">'+esc(out||(live?'Running…':'No output.'))+'</pre>')+'</div>')+'</div>'}
const stepsShown=()=>stepsRuns.has(stepsPick)||stepsElse.has(stepsPick)?stepsPick:[...stepsRuns.keys()].at(-1)||'';
const stepsRun=()=>{const id=stepsShown();return stepsRuns.get(id)||stepsElse.get(id)||{steps:[]}};
function stepsPaint(){const sid=current?.id===active?active:'';if(sid!==stepsSid){stepsSid=sid;stepsPick='';stepsElse=new Map();stepsOpen.clear();stepsFull.clear();stepsAsked.clear()}
  const run=stepsRun(),ts=run.steps,box=$('inspSteps'),tab=inspTabOf('steps');box.hidden=stepsBox.hidden=!ts.length;
  const seen=!!tab&&!insp.hidden&&!box.classList.contains('insp-off');/* Only a click selects a line (brook 12-27); until then the tab shows the newest run. */stepsLit=seen&&stepsPick===stepsShown()?stepsPick:'';
  for(const b of document.querySelectorAll('.step-run[aria-pressed]')){const v=String(b.dataset.stepRun===stepsLit);if(b.getAttribute('aria-pressed')!==v)b.setAttribute('aria-pressed',v)}
  if(!seen)return;/* A tab of its own already says Steps. */box.querySelector('h2').hidden=inspKeys(inspCfgTab(tab)).length===1;
  const end=insp.scrollHeight-insp.scrollTop-insp.clientHeight<4,live=!!run.going,had=new Set(stepsBox.querySelectorAll('.step-out'));
  morph(stepsBox,ts.map(t=>stepRow(t,run.going)).join(''));for(const p of stepsBox.querySelectorAll('.step.bad .step-out,.step.live .step-out'))if(!had.has(p))p.scrollTop=p.scrollHeight;
  if(end&&live)insp.scrollTop=insp.scrollHeight;for(const t of ts)if(t.cut&&t.output!=null&&stepsOpen.has(t.id)&&!stepsAsked.has(t.id))void stepLoad(t)}
/* The chat is drawn between this and the microtask, and fills stepsRuns. */
hooks.on('beforeRender',()=>{stepsRuns=new Map();queueMicrotask(stepsPaint)});
/* A switch to a session with no copy here draws nothing until it answers: the last one's steps go at once. */
hooks.on('list',()=>{if(stepsSid&&stepsSid!==active){stepsRuns=new Map();stepsPaint()}});
wsWatch(stepsPaint);
async function stepLoad(t){stepsAsked.add(t.id);const sid=current?.id;try{const f=await api(sessionPath('read',sid)+'?tool='+encodeURIComponent(t.id));if(current?.id!==sid)return;stepsFull.set(t.id,{input:f.input,output:f.output});stepsPaint()}catch(err){composerStatus(err.message||'Could not load this step')}}
/* After the page's own click handlers: a click in the other half of a split moves the live chat there first. */
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-step-run]');if(!b)return;const id=b.dataset.stepRun,one=b.dataset.stepOpen;/* The selected line again: back to the newest run. */stepsPick=id===stepsLit&&!one?'':id;if(one)stepsOpen.add(one);void stepsGo(one)});
/* The tab is added when there is none; when that fails, inspAddTab says why. */
async function stepsGo(one){await inspAddTab('steps');if(!inspOwn('steps'))return;
  stepsPaint();const row=one&&stepsBox.querySelector('[data-step="'+CSS.escape(one)+'"]');if(row)row.scrollIntoView({block:'nearest'});else/* A live run opens at its newest step and follows from there. */insp.scrollTop=stepsRun().going?insp.scrollHeight:0}
/* An iPhone shows :active (the block while pressed) only where touches are listened to. */document.addEventListener('touchstart',()=>{},{passive:true});
stepsBox.addEventListener('click',e=>{const b=e.target.closest('[data-step]');if(!b)return;const id=b.dataset.step,on=!stepsOpen.has(id);
  if(on&&!stepsFull.has(id))stepsAsked.delete(id);stepsOpen[on?'add':'delete'](id);stepsPaint();stepsBox.querySelector('[data-step="'+CSS.escape(id)+'"]')?.focus({preventScroll:true})});
/* The setting. */
const DENSITIES=Object.entries(STYLES).map(([v,s])=>[v,s.label]);let densityWait=0;
function densityShow(){clearTimeout(densityWait);document.body.classList.remove('density-wait')}
/* A Mac that does not know the setting sends its list without it; one that is away sends nothing. */hooks.on('offline',densityShow);
function applyDensity(v){if(!Object.hasOwn(STYLES,v))return;try{localStorage.phiDensity=v}catch{}if(v===density)return;const c=$('chat'),stick=nearBottom(),top=c.getBoundingClientRect().top;
  /* The text being read stays where it is; the rows between the texts are what changes. */const at=stick?[]:[...$('messages').querySelectorAll(':scope>.msg[data-key]')].map(el=>[el.dataset.key,el.getBoundingClientRect()]).filter(x=>x[1].bottom>top+1).map(([k,r])=>[k,r.top]);
  density=v;for(const s of document.querySelectorAll('select[data-density]'))s.value=v;
  if(current)renderChat(stick);for(const [k,y] of at){const el=$('messages').querySelector(':scope>.msg[data-key="'+CSS.escape(k)+'"]');if(el){c.scrollTop+=el.getBoundingClientRect().top-y;break}}
  /* The other half of a split and a helper's tab draw again too. */stepsElse=new Map();wsOtherShown='';wsShown='';wsChanged()}
/* The event says what is saved. The answer is not used: it can come after another device's newer change. */
async function setDensity(v){const was=density;applyDensity(v);try{await pageApi('postDensity',[],'',{body:JSON.stringify({density:v})})}catch(err){if(density===v)applyDensity(was);composerStatus(err.message||'Could not save Density')}}
/* No value here yet: the chat is drawn but not seen until the Mac says it (it comes with the first events), so it never jumps. */
hooks.on('stream',ev=>{let known=true;try{known=!!localStorage.phiDensity}catch{}if(!known){document.body.classList.add('density-wait');clearTimeout(densityWait);densityWait=setTimeout(densityShow,1500)}
  ev.addEventListener('density',e=>{applyDensity(JSON.parse(e.data).density);densityShow()});ev.addEventListener('sessions',()=>setTimeout(densityShow,120),{once:true})});
paletteMore.push(()=>DENSITIES.map(([v,l])=>({id:'density-'+v,title:'Density: '+l+(v===density?' (now)':''),section:'View',handler:()=>void setDensity(v)})));
`;
