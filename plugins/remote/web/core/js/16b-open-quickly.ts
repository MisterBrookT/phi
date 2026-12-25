// Open Quickly scopes on both pages (brook 12-18, Otty's Open Quickly; 12-19 v2 audit: one copy for both pages). The scopes,
// their data (hub/open-quickly.ts, GET /api/past, POST /api/resume) and ranking live here; each page only draws the list:
// today's page in its switcher (features/switcher), the new page in the palette (term/script/08-keys.ts).
// API: oqScopes() -> [[id, label, placeholder]], without Text when the Mac has no conversation index; oqReset(changed) at each
// open asks for that index and calls changed() when the list of scopes is another one; oqQuery(scope, q, ctx, again) -> {items, note} where an
// item is {id, icon, title, sub, run} and again() is called when data that was loading arrives. ctx: {files (the URL that
// lists the folder's files, or '' when there is none), live ([{id, name, cwd, open()}]), openFile(path, kind)}.
// Uses document.* and api() only, like core/js/16-palette.ts.
export default String.raw`const OQ_SCOPES=[['files','Files','Search files in this folder…'],['folders','Folders','Search folders…'],['conversations','Conversations','Search conversations…'],['text','Text','Search conversation text…']];
function fuzzy(q,text){q=q.toLowerCase();text=text.toLowerCase();if(!q)return 1;const at=text.indexOf(q);if(at>=0)return 1000-at-(text.length/100);let i=0,score=0,run=0;for(const c of text){if(c===q[i]){i++;run++;score+=run}else run=0;if(i===q.length)return score}return 0}
const oqShort=p=>String(p||'').replace(/^\/Users\/[^/]+(?=\/|$)/,'~');
const oqBase=p=>String(p||'').split('/').pop()||p,oqDir=p=>p.includes('/')?p.slice(0,p.lastIndexOf('/')):'';
const oqRank=(list,score)=>list.map((x,i)=>({x,s:score(x),i})).filter(r=>r.s>0).sort((a,b)=>b.s-a.s||a.i-b.i).map(r=>r.x);
let oqData={},oqTextTimer=0,oqTextSeq=0,oqTextHits=null;
let oqTextGone=false;
const oqScopes=()=>OQ_SCOPES.filter(x=>x[0]!=='text'||!oqTextGone);
function oqReset(changed){oqData={};oqTextHits=null;clearTimeout(oqTextTimer);
  const text=gone=>{if(gone!==oqTextGone){oqTextGone=gone;changed?.()}};
  pageApi('postOpenText',[],'',{body:'{"q":""}'}).then(()=>text(false),err=>{if(err?.status===404)text(true)})}
function oqLoad(key,get,again){if(oqData[key]===undefined){oqData[key]=null;get().then(v=>{oqData[key]=v},err=>{oqData[key]={error:err.message||'Could not load'}}).finally(()=>again?.())}return oqData[key]}
/* A saved session resumes in its own folder; the page's session list shows it once it starts. */
function oqResume(file){return pageApi('postResume',[],'',{body:JSON.stringify({path:file})})}
function oqQuery(scope,q,ctx,again){
  if(scope==='files'||scope==='folders'){if(!ctx.files)return{items:[],note:ctx.noFolder||'Open a session first'};
    const t=oqLoad('tree:'+ctx.files,()=>api(ctx.files),again);if(!t||t.error)return{items:[],note:t?.error||'Loading…'};
    const dir=scope==='folders',list=t.entries.filter(e=>e.dir===dir),hits=q?oqRank(list,e=>Math.max(fuzzy(q,e.name)*2,fuzzy(q,e.rel))):list;
    return{items:hits.slice(0,50).map(e=>({id:scope+':'+e.path,icon:dir?'folder':'file',title:e.name,sub:oqDir(e.rel)||oqShort(t.root),run:()=>ctx.openFile(e.path,e.kind)})),note:dir?'No folder matches':'No file matches'}}
  if(scope==='conversations'){const past=oqLoad('past',()=>pageApi('getPast'),again);
    const live=ctx.live.map(s=>({id:'live:'+s.id,icon:'app-window',title:s.name,sub:oqShort(s.cwd),words:[s.name,oqBase(s.cwd)],run:s.open}));
    const saved=(Array.isArray(past)?past:[]).map(p=>({id:'past:'+p.path,icon:'history',title:p.name||p.firstMessage||p.id,sub:oqShort(p.cwd),words:[p.name||'',p.firstMessage||'',oqBase(p.cwd)],run:()=>ctx.resume(p.path)}));
    const all=[...live,...saved];
    return{items:(q?oqRank(all,x=>Math.max(fuzzy(q,x.words[0])*2,...x.words.slice(1).map(w=>fuzzy(q,w)))):all).slice(0,50),note:past===null?'Loading…':past?.error||'No conversation matches'}}
  /* Text: what was said, from history.db (POST so the words stay out of the access log), 200 ms after the last key. */
  clearTimeout(oqTextTimer);if([...q].length<3)return{items:[],note:'Type 3 or more letters to search what was said'};
  if(oqTextHits?.q===q)return oqTextHits.r;
  const seq=++oqTextSeq;oqTextTimer=setTimeout(()=>{pageApi('postOpenText',[],'',{body:JSON.stringify({q})}).then(r=>{if(seq!==oqTextSeq)return;
      oqTextHits={q,r:{items:r.hits.map(h=>{const live=ctx.live.find(s=>s.id===h.session);return{id:'text:'+h.file,icon:'search',title:live?.name||h.name||'Untitled',sub:h.snippet,run:live?live.open:()=>ctx.resume(h.file)}}),note:'No conversation mentions “'+q+'”'}};again?.()},
    err=>{if(seq!==oqTextSeq)return;oqTextHits={q,r:{items:[],note:err.message||'Search failed'}};again?.()})},200);
  return{items:[],note:'Searching conversations for “'+q+'”…'}}
`;
