// Terminal page script: the saved layout (hub kv "term-ui" via /api/term/ui), a context menu, drag to reorder, edge resize.
export default String.raw`
const ui={group:'none',sort:'created',order:null,names:{},collapsed:{},widths:{side:187,details:188},views:null,seen:{}};
async function loadUi(){try{Object.assign(ui,await api('/api/term/ui'))}catch{}ui.names||={};ui.collapsed||={};ui.seen||={};ui.widths||={side:187,details:188};return ui}
function saveUi(keys){return api('/api/term/ui',{method:'POST',body:Object.fromEntries(keys.map(k=>[k,ui[k]]))}).catch(()=>{})}
function menu(x,y,items){
  document.querySelector('.menu')?.remove();const m=document.createElement('div');m.className='menu';m.setAttribute('role','menu');
  for(const it of items){if(it==='-'){m.append(document.createElement('hr'));continue}
    if(it.label&&!it.run){const h=document.createElement('div');h.className='menu-h';h.textContent=it.label;m.append(h);continue}
    const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.textContent=(it.on?'✓ ':'')+it.text;b.dataset.item=it.text;b.onclick=()=>{m.remove();it.run()};m.append(b)}
  document.body.append(m);const r=m.getBoundingClientRect();
  m.style.left=Math.max(4,Math.min(x,innerWidth-r.width-4))+'px';m.style.top=Math.max(4,Math.min(y,innerHeight-r.height-4))+'px';
  setTimeout(()=>addEventListener('pointerdown',e=>{if(!m.contains(e.target))m.remove()},{once:true}));return m}
/* HTML5 drag between children of container matching sel; a line shows where it lands; onDrop(fromKey, beforeKey|null). */
function draggable(container,sel,onDrop){let from=null;
  container.addEventListener('dragstart',e=>{const el=e.target.closest(sel);if(!el)return;from=el.dataset.key;el.classList.add('ghost');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',from)});
  container.addEventListener('dragend',()=>{container.querySelectorAll('.ghost,.drop-before,.drop-after').forEach(x=>x.classList.remove('ghost','drop-before','drop-after'));from=null});
  const where=e=>{const el=e.target.closest(sel);if(!el)return null;const r=el.getBoundingClientRect(),vert=container.dataset.axis!=='x';return{el,after:vert?e.clientY>r.top+r.height/2:e.clientX>r.left+r.width/2}};
  container.addEventListener('dragover',e=>{if(!from)return;e.preventDefault();container.querySelectorAll('.drop-before,.drop-after').forEach(x=>x.classList.remove('drop-before','drop-after'));const w=where(e);if(w)w.el.classList.add(w.after?'drop-after':'drop-before')});
  container.addEventListener('drop',e=>{e.preventDefault();const w=where(e);if(!from||!w||w.el.dataset.key===from)return;const items=[...container.querySelectorAll(sel)],i=items.indexOf(w.el);
    const before=w.after?items[i+1]?.dataset.key??null:w.el.dataset.key;onDrop(from,before===from?items[i+2]?.dataset.key??null:before)})}
/* Drag handle to resize; side 'left' grows to the right, 'right' to the left. */
function resizer(handle,side,get,set,done){handle.addEventListener('pointerdown',e=>{e.preventDefault();handle.setPointerCapture(e.pointerId);const x0=e.clientX,w0=get();
  const move=ev=>set(Math.max(120,Math.min(480,w0+(side==='left'?1:-1)*(ev.clientX-x0))));
  const up=()=>{handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',up);done()};handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',up)})}
`;
