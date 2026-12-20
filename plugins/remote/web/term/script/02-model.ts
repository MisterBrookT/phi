// Terminal page script: the sidebar data (no DOM) and the icon set.
// Rows: page tabs and pi sessions running outside the page (Otty, tmux), from the hub; order, titles, groups, worker nesting.
export default String.raw`
/* Title like Otty's: a fixed name wins; a prefix sits in front of the automatic title (pi session name, else the program's
   OSC title, else, for an unnamed pi session outside the page, its folder (Otty: title, else folder), else the program, else the folder). */
const cleanOsc=s=>s?s.replace(/^π\s*-\s*/,'').split(' - ')[0].trim():'';
function tabTitle(t,ui){const n=ui.names?.[t.id];if(n?.mode==='name'&&n.text)return n.text;
  const auto=(t.session&&sideName(t.session.id,t.session.name,!!t.session.name&&t.session.named!==false))||(t.program&&cleanOsc(t.osc))||(t.outside&&t.folder)||t.program||t.folder||(t.outside?'pi '+String(t.id).slice(0,8):'tab '+t.id);
  return n?.mode==='prefix'&&n.text?n.text+': '+auto:auto}
function tabOrder(list,ui){list=[...list];
  if(ui.sort==='manual'&&ui.order){const at=new Map(ui.order.map((id,i)=>[id,i]));return list.sort((a,b)=>(at.get(a.id)??1e9)-(at.get(b.id)??1e9)||a.created-b.created)}
  if(ui.sort==='updated')return list.sort((a,b)=>b.updated-a.updated);
  return list.sort((a,b)=>a.created-b.created)}
function dateLabel(ms,now=Date.now()){const day=x=>new Date(x).setHours(0,0,0,0),d=(day(now)-day(ms))/864e5;return d===0?'Today':d===1?'Yesterday':new Date(ms).toLocaleDateString(undefined,{month:'short',day:'numeric'})}
/* By project: the git root's folder, the home folder as "~", the first letter up like Otty's headers (Brook, Phi, Hub). */
const projectOf=t=>{const p=t.root||t.cwd||'';if(!p||p===(typeof home==='string'&&home))return '~';const n=p.split('/').pop()||'~';return n[0].toUpperCase()+n.slice(1)};
const groupOf=(t,ui)=>ui.group==='project'?projectOf(t):ui.group==='date'?dateLabel(t.created):null;
const repoGroup=t=>t.session?.repo||projectOf(t), areaGroup=t=>t.session?.area||'Other';
/* brook 12-11: a session started by another session sits under it (a meta session shows its workers), collapsible.
   brook 12-13: the rows come from the shared sidebar model (core/js/07-side-model.ts); this is phi's own config, today's look:
   By Project / By Date headers (the group menu), workers nested, the kind icon, the name, a spinner. A plugin's config
   (sideConfigAdd) replaces it when picked in the group menu, or when it is marked default and nothing is picked. */
const SIDE_PHI={id:'phi',label:'Phi',levels:[{key:t=>t.session?.role==='meta'?'Desk':areaGroup(t)},{key:t=>repoGroup(t),header:(key)=>key}],nest:(t,x)=>!!x.info(t)?.parent,parts:['icon','name','busy']};
let sideUi={};
const sideConfig=ui=>sidePick('v2',ui.side)||SIDE_PHI;
function sideRows(items,ui){sideUi=ui;return sideModel(tabOrder(items,ui),sideConfig(ui),{collapsed:ui.collapsed,board:sideBoard})}
/* Icons are Lucide (core/js/01b-lucide.ts, lucideSvg), as in Otty. A row shows an icon only when it says something: a web or file tab
   its kind; a terminal or pi session row is its plain name (brook 12-13: "no meaningless icons in the sidebar"). */
const svg=(name,size=16)=>lucideSvg(name,size);
const KIND_ICONS={web:'globe',file:'file'};
`;
