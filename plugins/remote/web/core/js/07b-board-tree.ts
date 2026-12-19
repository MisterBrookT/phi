// brook 12-13 (phi-personal docs/agents.md step 6): the inspector's Board tab, the same on both pages: the selected
// session's group as a tree (the meta session at the top, its sessions under it, each session's runs and their running
// subagents under the session), with roles, run states, and what waits on brook first. No todos (brook 12-14: the todo
// bar and the inspector's Todo section show them). No session selected (a plain
// terminal tab) = every group. Data: the board (GET /api/groups, event 'groups', plugins/remote/hub/groups.ts).
// brook 12-19 (hub-stability): a stale session (its Pi alive but quiet) keeps its place and children, drawn dim.
// boardTree is pure (tests/remote/web/core/js/07b-board-tree.test.mjs); boardTreeHtml draws it with the page's esc.
export default String.raw`
function boardTree(board,id){if(!board)return{roots:[],needs:[]};const ss=board.sessions||[],by=new Map(ss.map(s=>[s.id,s])),runs=board.runs||[];
  const top=sid=>{let s=by.get(sid);for(let n=0;s?.parent&&by.has(s.parent)&&n<20;n++)s=by.get(s.parent);return s};
  const node=(s,seen)=>{seen.add(s.id);const mine=runs.filter(r=>r.session===s.id);
    return{kind:'session',id:s.id,name:s.name,role:s.role&&s.role!=='pi'?s.role:'',busy:!!s.busy,asks:s.asks||'',stale:!!s.stale,
      runs:mine.map(r=>({kind:'run',id:r.id,label:r.label,status:r.status,goal:r.goal,asks:!!r.asks,agents:r.agents.map(a=>by.get(a)).filter(a=>a&&!seen.has(a.id)&&(seen.add(a.id),true)).map(a=>({kind:'session',id:a.id,name:a.name,role:a.role||'',busy:!!a.busy,asks:a.asks||'',runs:[],kids:[]}))})),
      kids:ss.filter(k=>k.parent===s.id&&!seen.has(k.id)&&!(k.kind==='subagent'&&mine.some(r=>r.agents.includes(k.id)))).map(k=>node(k,seen))}};
  const seen=new Set(),heads=id&&by.has(id)?[top(id)]:ss.filter(s=>!s.parent||!by.has(s.parent)).filter(s=>(board.groups||[]).some(g=>g.id===s.id));
  const roots=heads.map(h=>node(h,seen)),inTree=new Set([...seen]);
  return{roots,needs:(board.needs||[]).filter(n=>!id||inTree.has(n.session)||runs.some(r=>r.id===n.run&&inTree.has(r.session)))}}
function boardTreeHtml(t){
  const sess=(n,depth)=>'<div class="bt-row bt-session'+(n.busy?' busy':'')+(n.stale?' stale':'')+'" style="--depth:'+depth+(n.stale?';opacity:.5':'')+'" data-session="'+esc(n.id)+'"><b>'+esc(n.name)+'</b>'+(n.role?'<span class="bt-role">'+esc(n.role)+'</span>':'')+(n.asks?'<span class="bt-asks">needs you</span>':n.busy?'<span class="bt-busy">working</span>':'')+'</div>'
    +n.runs.map(r=>'<div class="bt-row bt-run'+(r.status==='running'?'':' done')+'" style="--depth:'+(depth+1)+'" data-run="'+esc(r.id)+'" title="'+esc(r.goal||'')+'"><span>'+esc(r.label)+'</span>'+(r.asks?'<span class="bt-asks">asks</span>':'')+'</div>'+r.agents.map(a=>sess(a,depth+2)).join('')).join('')
    +n.kids.map(k=>sess(k,depth+1)).join('');
  return(t.needs.length?'<div class="bt-needs"><h4>Needs you</h4>'+t.needs.map(n=>'<div class="bt-row bt-need"'+(n.session?' data-session="'+esc(n.session)+'"':'')+'>'+esc(n.text)+'</div>').join('')+'</div>':'')
    +(t.roots.length?t.roots.map(r=>sess(r,0)).join(''):'<div class="bt-empty">No groups yet. Drag a session onto another in the sidebar, or start one from a meta session.</div>')}
`;
