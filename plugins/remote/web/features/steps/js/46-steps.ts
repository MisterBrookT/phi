// Today's page, Pi's steps (its tool calls). The setting "Density" (brook 12-27: "a config that make it look like pi roam ... only show
// the output, instead of stdout everything") alone decides what every pane draws: precise = the steps between two texts are one line
// (Roam's Standard); verbose, the default = every step in place with its output.
// The value is the Mac's (config/settings.json density, hub/settings-routes.ts): the event 'density' brings it to every page.
// A click on a line opens that run in the inspector's Steps tab. Always in the chat: a question, a tool's pictures, and one red
// line for a run with a failure (a stopped step too) that the same call did not repair later in the turn.
//
// Precise, a run's words (its tools in the order they were first called) and the steps view follow Pi's Roam
// (apps/roam/plugins/transcript: rows.ts, cards.ts, rows/activity-row.tsx, steps-view.tsx), ported from React:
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
/* No guess from the text that it was only stopped: a red "npm test" prints "cancelled 0". */const stepBad=t=>t.output!=null&&!!t.isError;
const stepLabel=t=>String(t.skill?t.skill.name:t.label||'');
const stepWhat=t=>!t.skill&&['read','edit','write'].includes(t.name)?stepLabel(t).replace(/^.*\/(?=.)/,''):stepLabel(t);
const stepName=t=>t.skill?'Skill':['grep','find'].includes(t.name)?'Search':t.name.charAt(0).toUpperCase()+t.name.slice(1).replace(/_/g,' ');
const STEP_WORDS={read:['Reading','Read'],edit:['Editing','Edited'],write:['Writing','Wrote'],bash:['Running','Ran'],grep:['Searching','Searched'],find:['Searching','Searched']};
const stepNow=t=>(((t.skill?0:STEP_WORDS[t.name]?.[t.output==null?0:1])||stepName(t))+' '+stepWhat(t)).trim();
const stepEl=t0=>'<span class="tool-el" data-t0="'+t0+'">'+toolDur(Math.max(0,Date.now()-t0)).replace(/\.\ds$/,'s')+'</span>';
const stepTime=t=>t.output==null?(t.startedAt?stepEl(t.startedAt):''):t.ms!=null?toolDur(t.ms):'';
/* A run's summary: each kind of tool in the order it was first called. */
const stepKind=t=>t.skill?'skill':t.name==='write'?'edit':t.name==='find'?'grep':t.name;
const STEP_SUMS={bash:n=>'ran '+n+' command'+(n===1?'':'s'),edit:n=>'made '+n+' edit'+(n===1?'':'s'),read:(n,ts)=>{const f=new Set(ts.map(stepLabel)).size;return'read '+f+' file'+(f===1?'':'s')},
  grep:n=>'searched'+(n===1?'':' '+n+' times'),skill:n=>'loaded '+n+' skill'+(n===1?'':'s'),web_search:n=>'searched the web'+(n===1?'':' '+n+' times'),fetch_content:n=>'opened '+n+' page'+(n===1?'':'s')};
function stepsWords(ts){const by=new Map();for(const t of ts){const k=stepKind(t);if(by.has(k))by.get(k).push(t);else by.set(k,[t])}
  const s=[...by].map(([k,l])=>STEP_SUMS[k]?.(l.length,l)??'used '+k+(l.length===1?'':' '+l.length+' times')).join(', ');return s.charAt(0).toUpperCase()+s.slice(1)}
/* From its first answer to what came after it: the next text, else its last call's end. Without the times, the calls' own. */
function stepsTook(ts,messages,from,to){const t0=messages[from].timestamp,next=messages[to],end=messages[to-1];if(!(t0>0))return ts.reduce((a,t)=>a+(t.ms||0),0);
  return Math.max(0,(next?.role==='assistant'&&next.timestamp?next.timestamp:end.timestamp+Math.max(0,...(end.tools||[]).map(t=>t.ms||0)))-t0)}
/* Failures nothing repaired: the same call did not work later in the same turn. A label is cut at 120 characters (core/tool-summary.ts),
   so past that Pi's whole call line decides. One pass per drawing, and only for a chat that has a failure. */
let stepsOkOf=null,stepsOk=null;
const stepKey=t=>t.label?t.name+'\n'+(t.label.length<120?t.label:t.call):'';
function stepsOpenFails(ts,messages){const bad=ts.filter(stepBad);if(!bad.length)return bad;
  if(stepsOkOf!==messages){stepsOkOf=messages;stepsOk={at:new Map(),ok:new Map()};let turn=0,n=0;for(const m of messages){if(m.role==='user')turn++;for(const t of m.tools||[]){n++;const k=turn+stepKey(t);if(stepBad(t))stepsOk.at.set(t.id,[n,k]);else if(t.output!=null&&t.label)stepsOk.ok.set(k,n)}}}
  return bad.filter(t=>{const [n,k]=stepsOk.at.get(t.id);return !(stepsOk.ok.get(k)>n)})}
hooks.on('steps',(all,messages,from,to,last)=>{const mine=!!current&&messages===current.messages,ts=all.filter(t=>t.name!=='question'),id=ts[0]?.id;
  if(ts.length)(mine?stepsRuns:stepsElse).set(id,ts);if(density==='verbose')return;
  const ask=all.filter(t=>t.name==='question');let h='';
  if(ts.length){/* The run Pi works on now says its newest step; the text being written ends it. */
    const run=ts.findLast(t=>t.output==null),going=!!run||mine&&last&&current.busy&&!current.question&&!current.streaming,open=going?[]:stepsOpenFails(ts,messages),/* The red line below says the others. */fixed=ts.filter(stepBad).length-open.length,t0=messages[from].timestamp||run?.startedAt,ms=going?0:stepsTook(ts,messages,from,to);
    h='<button type="button" class="step-run'+(going?' live':'')+'" data-key="r'+esc(id)+'" data-step-run="'+esc(id)+'" aria-pressed="'+(id===stepsLit)+'">'+(going?'<i class="spin" aria-hidden="true">'+SPIN[spinK]+'</i>':'')+'<span>'+esc(going?stepNow(run||ts.at(-1)):stepsWords(ts))+'</span>'
      +'<small>'+(going?t0?stepEl(t0):'':(fixed?'<span class="failed">'+fixed+' failed</span>':'')+(ms?'<span>'+toolDur(ms)+'</span>':''))+'</small>'+lucideSvg('chevron-right',14,'step-go')+'</button>';
    const f=open.at(-1);if(f)h+='<button type="button" class="step-run step-bad" data-key="f'+esc(id)+'" data-step-run="'+esc(id)+'" data-step-open="'+esc(f.id)+'"><span>'+esc(((f.name==='bash'?'':stepName(f)+' ')+stepWhat(f)).trim()||stepName(f))+'</span><small>failed'+(open.length>1?', and '+(open.length-1)+' more':'')+'</small></button>'}
  return h+(ask.length?'<div class="tools" data-key="k'+esc(ask[0].id)+'">'+ask.map(tool).join('')+'</div>':'')
    +all.filter(t=>t.images?.length).map(t=>'<div class="tool-images">'+imagesHtml(t.images,'tool image')+'</div>').join('')});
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
function stepRow(t){const bad=stepBad(t),open=stepsOpen.has(t.id),full=stepsFull.get(t.id)||t,out=t.output==null?t.live:full.output||t.preview;
  return'<div class="step'+(bad?' bad':t.output==null?' live':'')+'" data-key="'+esc(t.id)+'"><button type="button" data-step="'+esc(t.id)+'" aria-expanded="'+open+'" title="'+esc(stepLabel(t))+'"><b>'+esc(stepName(t))+'</b><span>'+esc(stepWhat(t))+'</span><small>'+(bad?'<span>failed</span>':'')+stepTime(t)+'</small></button>'
    +(open?stepInput(t.name,full.input)+'<pre class="step-out">'+esc(out||(t.output==null?'No output yet':'No output'))+'</pre>':'')+'</div>'}
const stepsShown=()=>stepsRuns.has(stepsPick)||stepsElse.has(stepsPick)?stepsPick:[...stepsRuns.keys()].at(-1)||'';
const stepsRun=()=>{const id=stepsShown();return stepsRuns.get(id)||stepsElse.get(id)||[]};
function stepsPaint(){const sid=current?.id===active?active:'';if(sid!==stepsSid){stepsSid=sid;stepsPick='';stepsElse=new Map();stepsOpen.clear();stepsFull.clear();stepsAsked.clear()}
  const ts=stepsRun(),box=$('inspSteps'),tab=inspTabOf('steps');box.hidden=stepsBox.hidden=!ts.length;
  const seen=!!tab&&!insp.hidden&&!box.classList.contains('insp-off');stepsLit=seen?stepsShown():'';
  for(const b of document.querySelectorAll('.step-run[aria-pressed]')){const v=String(b.dataset.stepRun===stepsLit);if(b.getAttribute('aria-pressed')!==v)b.setAttribute('aria-pressed',v)}
  if(!seen)return;/* A tab of its own already says Steps. */box.querySelector('h2').hidden=inspKeys(inspCfgTab(tab)).length===1;
  const end=insp.scrollHeight-insp.scrollTop-insp.clientHeight<4,live=ts.some(t=>t.output==null),had=new Set(stepsBox.querySelectorAll('.step-out'));
  morph(stepsBox,ts.map(stepRow).join(''));for(const p of stepsBox.querySelectorAll('.step.bad .step-out,.step.live .step-out'))if(!had.has(p))p.scrollTop=p.scrollHeight;
  if(end&&live)insp.scrollTop=insp.scrollHeight;for(const t of ts)if(t.cut&&t.output!=null&&stepsOpen.has(t.id)&&!stepsAsked.has(t.id))void stepLoad(t)}
/* The chat is drawn between this and the microtask, and fills stepsRuns. */
hooks.on('beforeRender',()=>{stepsRuns=new Map();queueMicrotask(stepsPaint)});
/* A switch to a session with no copy here draws nothing until it answers: the last one's steps go at once. */
hooks.on('list',()=>{if(stepsSid&&stepsSid!==active){stepsRuns=new Map();stepsPaint()}});
wsWatch(stepsPaint);
async function stepLoad(t){stepsAsked.add(t.id);const sid=current?.id;try{const f=await api(sessionPath('read',sid)+'?tool='+encodeURIComponent(t.id));if(current?.id!==sid)return;stepsFull.set(t.id,{input:f.input,output:f.output});stepsPaint()}catch(err){composerStatus(err.message||'Could not load this step')}}
/* After the page's own click handlers: a click in the other half of a split moves the live chat there first. */
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-step-run]');if(!b)return;const id=b.dataset.stepRun,one=b.dataset.stepOpen;stepsPick=id===[...stepsRuns.keys()].at(-1)?'':id;if(one)stepsOpen.add(one);void stepsGo(one)});
/* The tab is added when there is none; when that fails, inspAddTab says why. */
async function stepsGo(one){await inspAddTab('steps');if(!inspOwn('steps'))return;
  stepsPaint();const row=one&&stepsBox.querySelector('[data-step="'+CSS.escape(one)+'"]');if(row)row.scrollIntoView({block:'nearest'});else/* A live run opens at its newest step and follows from there. */insp.scrollTop=stepsRun().some(t=>t.output==null)?insp.scrollHeight:0}
stepsBox.addEventListener('click',e=>{const b=e.target.closest('[data-step]');if(!b)return;const id=b.dataset.step,on=!stepsOpen.has(id);
  if(on&&!stepsFull.has(id))stepsAsked.delete(id);stepsOpen[on?'add':'delete'](id);stepsPaint();stepsBox.querySelector('[data-step="'+CSS.escape(id)+'"]')?.focus({preventScroll:true})});
/* The setting. The last value is kept here too, so a page opens right before the Mac answers. */
const DENSITIES=[['precise','Precise'],['verbose','Verbose']];let density='verbose',densityWait=0;try{if(localStorage.phiDensity==='precise')density='precise'}catch{}
function densityShow(){clearTimeout(densityWait);document.body.classList.remove('density-wait')}
/* A Mac that does not know the setting sends its list without it; one that is away sends nothing. */hooks.on('offline',densityShow);
function applyDensity(v){if(!DENSITIES.some(x=>x[0]===v))return;try{localStorage.phiDensity=v}catch{}if(v===density)return;const c=$('chat'),stick=nearBottom(),top=c.getBoundingClientRect().top;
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
