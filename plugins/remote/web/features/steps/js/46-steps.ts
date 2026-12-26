// Today's page, Pi's steps (its tool calls) in the inspector (brook 12-26, Phi next: "one short line in the chat, a click opens the
// timeline"). On exactly when an inspector tab lists `steps` (Settings > Inspector); without it the chat draws every step, as before.
// Only the open session's own chat: a helper's tab and the other half of a split keep their steps inline.
// Always in the chat, in both settings: a question, a tool's pictures, and a failure that the same call did not repair later in that run.
export default String.raw`
const stepsBox=document.createElement('div');stepsBox.className='steps';inspSection('steps','Steps','inspSteps',stepsBox);
const stepsOn=()=>!!inspTabOf('steps');
/* The runs of the last chat drawn, in order: id -> its steps. stepsPick is the run brook clicked; '' follows the newest. */
let stepsRuns=new Map(),stepsPick='',stepsSid='';
const stepsOpen=new Map(),stepsFull=new Map();
const stepBad=t=>t.output!=null&&!!t.isError&&!/(aborted|cancelled|canceled)/i.test(t.output||t.preview||'');
const stepWhat=t=>String(t.skill?t.skill.name:t.label||'').split('\n')[0];
const stepName=t=>t.skill?'Skill':t.name.charAt(0).toUpperCase()+t.name.slice(1).replace(/_/g,' ');
function stepNow(t){const w={read:'Reading',edit:'Editing',write:'Writing',bash:'Running',grep:'Searching',find:'Searching'}[t.name];return((w||stepName(t))+' '+stepWhat(t)).trim()}
const stepTime=t=>t.output==null?(t.startedAt?'<span class="tool-el" data-t0="'+t.startedAt+'">'+toolDur(Math.max(0,Date.now()-t.startedAt)).replace(/\.\ds$/,'s')+'</span>':''):t.ms!=null?toolDur(t.ms):'';
function stepsLine(ts){const run=ts.findLast(t=>t.output==null);if(run)return[esc(stepNow(run)),stepTime(run)];
  const n=(k,one)=>{const c=ts.filter(k).length;return c?c+' '+one+(c===1?'':'s'):''},bad=ts.filter(stepBad).length,ms=ts.reduce((a,t)=>a+(t.ms||0),0);
  const parts=[n(t=>t.name==='edit'||t.name==='write','edit'),n(t=>t.name==='bash','command'),bad?bad+' failed':''].filter(Boolean);
  return['Ran '+ts.length+' step'+(ts.length===1?'':'s')+(parts.length?': '+parts.join(', '):''),ms?toolDur(ms):'']}
const stepsShown=()=>stepsRuns.has(stepsPick)?stepsPick:[...stepsRuns.keys()].at(-1)||'';
hooks.on('steps',(all,id,messages)=>{if(!stepsOn()||!current||messages!==current.messages)return;
  const ask=all.filter(t=>t.name==='question'),ts=all.filter(t=>t.name!=='question');if(ts.length)stepsRuns.set(id,ts);
  const stay=ts.filter((t,i)=>stepBad(t)&&!ts.slice(i+1).some(l=>l.name===t.name&&l.label===t.label&&l.output!=null&&!l.isError)),[line,time]=ts.length?stepsLine(ts):[];
  return(ts.length?'<button type="button" class="step-run" data-key="r'+esc(id)+'" data-step-run="'+esc(id)+'"><span>'+line+'</span><small>'+time+'</small></button>':'')
    +(stay.length||ask.length?'<div class="tools" data-key="g'+esc(id)+'">'+[...stay,...ask].map(tool).join('')+'</div>':'')
    +all.filter(t=>t.images?.length).map(t=>'<div class="tool-images">'+imagesHtml(t.images,'tool image')+'</div>').join('')});
function stepRow(t){const bad=stepBad(t),open=stepsOpen.get(t.id)??bad,full=stepsFull.get(t.id)||t,out=t.output==null?t.live:full.output||t.preview;
  return'<div class="step'+(bad?' bad':'')+'" data-key="'+esc(t.id)+'"><button type="button" data-step="'+esc(t.id)+'" aria-expanded="'+open+'"><b>'+esc(stepName(t))+'</b><span>'+esc(stepWhat(t))+'</span><small>'+stepTime(t)+'</small></button>'
    +(open?(stepsOpen.get(t.id)&&full.input?'<pre>'+esc(full.input)+'</pre>':'')+'<pre>'+esc(out||(t.output==null?'No output yet':'No output'))+'</pre>':'')+'</div>'}
function stepsPaint(){const on=stepsOn(),sid=current?.id||'';if(sid!==stepsSid){stepsSid=sid;stepsPick='';stepsOpen.clear();stepsFull.clear()}
  const id=on?stepsShown():'',ts=stepsRuns.get(id)||[],seen=document.body.classList.contains('insp-open')&&wsState.inspTab===inspTabOf('steps');
  $('inspSteps').hidden=!ts.length;for(const b of document.querySelectorAll('[data-step-run]'))b.setAttribute('aria-pressed',String(seen&&b.dataset.stepRun===id));
  if(!seen)return;const end=insp.scrollHeight-insp.scrollTop-insp.clientHeight<4,live=ts.some(t=>t.output==null);
  morph(stepsBox,ts.map(stepRow).join(''));if(end&&live)insp.scrollTop=insp.scrollHeight}
/* The chat is drawn between this and the microtask, and fills stepsRuns. */
hooks.on('beforeRender',()=>{stepsRuns=new Map();queueMicrotask(stepsPaint)});
let stepsHad=stepsOn();wsWatch(()=>{if(stepsHad!==stepsOn()){stepsHad=stepsOn();renderChat(false)}else stepsPaint()});
async function stepLoad(t){const sid=current?.id;try{const f=await api(sessionPath('read',sid)+'?tool='+encodeURIComponent(t.id));if(current?.id!==sid)return;stepsFull.set(t.id,{input:f.input,output:f.output});stepsPaint()}catch(err){composerStatus(err.message||'Could not load this step')}}
$('messages').addEventListener('click',e=>{const b=e.target.closest('[data-step-run]');if(!b)return;const id=b.dataset.stepRun;stepsPick=id===[...stepsRuns.keys()].at(-1)?'':id;insp.scrollTop=0;inspGo({type:'open',tab:inspTabOf('steps')})});
stepsBox.addEventListener('click',e=>{const b=e.target.closest('[data-step]');if(!b)return;const id=b.dataset.step,t=(stepsRuns.get(stepsShown())||[]).find(x=>x.id===id),on=b.getAttribute('aria-expanded')!=='true';if(!t)return;
  stepsOpen.set(id,on);stepsPaint();stepsBox.querySelector('[data-step="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});if(on&&t.cut&&t.output!=null&&!stepsFull.has(id))void stepLoad(t)});
`;
