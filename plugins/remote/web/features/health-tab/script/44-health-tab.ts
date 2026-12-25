// The Health tab kind (brook 12-19): the + menu's Health opens one tab with the /health views (hub/health.ts). It draws the
// same sections as the terminal. Offered only when a package has the health command.
export default String.raw`
function hlTable(t){return '<div class="hl-scroll"><table><tr>'+t.head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr>'+t.rows.map((r,i)=>'<tr>'+r.map((c,j)=>'<td>'+(j===0&&t.link?.[i]?'<a data-v="'+esc(t.link[i])+'">'+esc(c)+'</a>':esc(c))+'</td>').join('')+'</tr>').join('')+'</table></div>'}
function hlNav(view){return '<div class="hl-nav">'+[['','Summary'],['dev','Dev'],['agents','Agents'],['mac','Mac']].map(([v,l])=>'<button type="button" data-v="'+v+'" aria-pressed="'+(view===v)+'">'+l+'</button>').join('')+'<button type="button" data-v="'+esc(view)+'" title="Refresh" aria-label="Refresh">↻</button></div>'}
function hlHtml(d){return hlNav(d.view)
  +d.sections.map(s=>'<h3'+(s.red?' class="red"':'')+'>'+esc(s.title)+'</h3>'+(s.lines?'<pre>'+esc(s.lines.join('\n'))+'</pre>':'')+(s.table?hlTable(s.table):'')).join('')}
/* A slow view answers {pending: run}; the run is asked for until it is done. */
async function hlRead(v){let r=await (v?pageApi('getHealthView',[v]):pageApi('getHealth'));for(let n=0;r?.pending&&n<20;n++)r=await pageApi('getHealthRun',[r.pending]);if(r?.pending)throw Error('it took too long; try again');return r}
/* Only the newest choice is drawn: a slow view answered late never replaces it. A view may take a minute or fail, so it says it is
   loading, and the buttons to the other views stay. */
async function hlShow(box,v){const ask=box.hlAsk=(box.hlAsk||0)+1;box.setAttribute('aria-busy','true');const say=(text,more='')=>{if(box.hlAsk!==ask)return;box.innerHTML=hlNav(v)+'<pre></pre>'+more;box.querySelector('pre').textContent=text},wait=setTimeout(say,box.firstChild?400:0,'Loading…');
  try{const d=await hlRead(v);if(box.hlAsk===ask)box.innerHTML=hlHtml(d)}
  catch(e){say('Health did not load: '+(e?.message||e),'<p class="hl-again"><button type="button" data-v="'+esc(v)+'">Try again</button></p>')}
  finally{clearTimeout(wait);if(box.hlAsk===ask)box.removeAttribute('aria-busy')}}
const hlKind={id:'health',label:'Health',plus:'',list:async()=>(ui.health?[ui.health]:[]),
  async open(){if(!ui.health){ui.health={id:'health',created:Date.now()};await saveUi(['health'])}return ui.health},
  rows:()=>ui.health?[{id:'health',kind:'health',created:ui.health.created||0,updated:ui.health.created||0,program:'health',folder:'Health',running:false,doneAt:0,session:{id:'health',name:'Health'}}]:[],
  async mount(info,el){const box=document.createElement('div');box.className='hl';box.onclick=e=>{const x=e.target.closest('[data-v]');if(x)void hlShow(box,x.dataset.v)};el.append(box);void hlShow(box,'');
    return{id:info.id,focus:()=>{},resize:()=>{},dispose:()=>box.remove(),close:()=>{delete ui.health;void saveUi(['health'])}}}};
/* A package that still brings its own Health tab keeps it (pi-x, until its web/ is deleted). */
if(!tabKinds.has('health')){tabKind(hlKind);
void (async()=>{for(let n=0;n<5;n++)try{hlKind.plus=(await pageApi('getHealthTab')).available?'Health':'';return}catch{await new Promise(r=>setTimeout(r,3000))}})();}
`;
