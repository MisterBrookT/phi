// New page: the file tab kind (brook 12-12, docs/page-plugins.md). A path clicked in a terminal, or a file row in the details
// panel's Files tab, opens a file tab. What it shows comes from the Mac's previews (plugins/remote/preview/kinds: doc, file,
// image, media, text, reader, web) through GET /api/preview, the same handlers a session's files use; pvView() draws their
// "full" answer, and the web kind uses it for its reader fallback. File tabs are saved with the layout (ui.files).
export default String.raw`
const pvGet=(q,extra='')=>api(pagePath('getPreview')+'?'+q+extra);
const pvB64=s=>{const b=atob(s),o=new Uint8Array(b.length);for(let i=0;i<b.length;i++)o[i]=b.charCodeAt(i);return o};
/* The whole file, in the Mac's 1 MB pieces. */
async function pvBlob(path,mime){const parts=[];for(let s=0,total=1;s<total;){const r=await pvGet('path='+encodeURIComponent(path)+'&what=bytes&start='+s);parts.push(pvB64(r.data));total=r.total;s=r.end;if(r.end<=r.start)break}return new Blob(parts,{type:mime||'application/octet-stream'})}
const pvEl=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
function pvOpenOut(url){const b=pvEl('button','open-out','Open in Safari');b.type='button';b.onclick=()=>window.open(url,'_blank','noopener');return b}
function pvCsv(text){const t=pvEl('table','pv-table');for(const line of text.split(/\r?\n/).filter(Boolean).slice(0,500)){const tr=t.insertRow();const cells=[];let c='',q=false;
  for(let i=0;i<line.length;i++){const ch=line[i];if(q){if(ch==='"'&&line[i+1]==='"'){c+='"';i++}else if(ch==='"')q=false;else c+=ch}else if(ch==='"')q=true;else if(ch===','){cells.push(c);c=''}else c+=ch}
  cells.push(c);for(const x of cells)tr.insertCell().textContent=x}return t}
/* PDF and slide pages, 3 at a time in page order. */
async function pvPages(box,q,n,label){const w=Math.max(400,Math.min(1600,Math.round((box.clientWidth||innerWidth)*Math.min(devicePixelRatio||1,2))));
  const figs=[...Array(n)].map(()=>box.appendChild(pvEl('figure','document-page')));let next=1;
  const lane=async()=>{while(next<=n){const p=next++;try{const r=await pvGet(q+'&what=full&page='+p+'&width='+w);const img=pvEl('img');img.alt=label+' '+p;img.src='data:'+(r.mime||'image/jpeg')+';base64,'+r.image;figs[p-1].replaceChildren(img)}catch(e){figs[p-1].textContent=label+' '+p+': '+(e.message||'not shown')}}};
  await Promise.all([lane(),lane(),lane()])}
/* Draw a preview (t = {path} or {url}) into box. */
async function pvView(box,t,name){
  const q=t.url?'url='+encodeURIComponent(t.url):'path='+encodeURIComponent(t.path),note=box.appendChild(pvEl('p','pv-note','Loading…'));
  try{const info=t.url?{kind:'link',name}:await pvGet(q+'&what=info');
    const full=await pvGet(q+'&what=full&width='+Math.max(320,Math.min(1600,Math.round(box.clientWidth||innerWidth))));note.remove();
    const v=full.view;
    if(v==='code'){const pre=pvEl('pre','pv-code');pre.append(pvEl('code',null,full.text));box.append(pre)}
    else if(v==='html'){const d=pvEl('div','pv-doc');d.innerHTML=full.html;box.append(d)}
    else if(v==='table')box.append(pvCsv(full.text));
    else if(v==='image'){const img=pvEl('img','pv-image');img.alt=info.name;img.src=URL.createObjectURL(await pvBlob(t.path,info.mime));box.append(img)}
    else if(v==='video'||v==='audio'){const m=pvEl(v,'pv-media');m.controls=true;m.setAttribute('playsinline','');m.src=URL.createObjectURL(await pvBlob(t.path,info.mime));box.append(m)}
    else if(v==='pages')await pvPages(box,q,full.pages,full.label||'Page');
    else if(v==='reader'){const a=pvEl('article','reader');a.append(pvEl('p','reader-site',full.site||''),pvEl('h1',null,full.title||name));if(full.byline)a.append(pvEl('p','reader-by',full.byline));
      const body=pvEl('div','reader-body');body.innerHTML=full.html;a.append(body);const foot=pvEl('footer','reader-foot');foot.append(pvOpenOut(full.url||t.url));a.append(foot);box.append(a)}
    else if(v==='frame'){const f=pvEl('iframe','pv-frame');f.src=full.url;f.title=name;box.append(f)}
    else if(v==='safari'||v==='blocked'){box.append(pvEl('p','pv-note','This page cannot show here: '+(full.reason||'the site does not allow it')+'.'),pvOpenOut(full.url||t.url))}
    else box.append(pvEl('p','pv-note',full.error||full.note||(v==='page'?'An HTML page: open it on the Mac.':'No preview for this file.')))}
  catch(e){note.textContent=e.message||'Could not open'}}
/* A path from a terminal or the Files tab: ~ is home; a path that is not a readable file opens nothing. */
async function openPath(p){p=String(p||'').replace(/[.,:;)]+$/,'');if(p.startsWith('~/')&&home)p=home+p.slice(1);if(!p.startsWith('/'))return false;
  try{const info=await pvGet('path='+encodeURIComponent(p)+'&what=info');await newTab({path:info.path||p,name:info.name},'file');return true}catch{composerStatus('Not a file here: '+p);return false}}
window.__openPath=openPath;
tabKind({id:'file',label:'File',list:async()=>(ui.files||[]),
  async open({path,name}){const had=(ui.files||[]).find(x=>x.path===path);if(had)return had;const f={id:'file-'+Date.now().toString(36),path,name:name||path.split('/').pop(),created:Date.now()};
    ui.files=[...(ui.files||[]),f];await saveUi(['files']);return f},
  rows:()=>(ui.files||[]).map(f=>({id:f.id,kind:'file',created:f.created||0,updated:f.created||0,program:'',folder:f.name,cwd:f.path,running:false,doneAt:0})),
  async mount(info,el){const box=pvEl('div','pv-box');box.tabIndex=-1;el.append(box);void pvView(box,{path:info.path},info.name);
    return{id:info.id,path:info.path,focus:()=>box.focus({preventScroll:true}),resize:()=>{},dispose:()=>{for(const m of box.querySelectorAll('img,video,audio'))if(m.src.startsWith('blob:'))URL.revokeObjectURL(m.src);box.remove()},
      close:()=>{ui.files=(ui.files||[]).filter(x=>x.id!==info.id);void saveUi(['files'])}}}});
/* Paths in a terminal: absolute or ~/, with an extension, not inside a URL. */
hooks.on('termLinkKinds',()=>[{re:/(?<![\w:\/.~-])(?:~\/|\/)[\w.@+-]+(?:\/[\w.@+-]+)*\.[A-Za-z0-9]{1,8}\b/,open:p=>void openPath(p)}]);
hooks.on('openPath',p=>{void openPath(p);return true});
`;
