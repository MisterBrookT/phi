// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`const fileIcons={};
{const h=document.querySelector('#fileView header');if(h){const c=$('closeFile');c.textContent='Close';c.classList.add('file-action');c.classList.remove('icon');const ins=$('insertImage');ins.textContent='Photo';ins.classList.remove('icon-action')}}
const fmtSize=b=>b<1024?b+' B':b<1048576?Math.round(b/1024)+' KB':(b/1048576).toFixed(b<10485760?1:0)+' MB';
const documentStyle=document.createElement('style');documentStyle.textContent='.document-page{margin:0 0 20px}.document-page figcaption{color:var(--muted);font-size:var(--size);margin:8px 0}.document-page img{display:block;width:100%;height:auto;background:var(--palette-white);border:1px solid var(--line);border-radius:4px}.document-page button{padding:12px;border:1px solid var(--line);border-radius:10px}.document-page img,#messages img[data-open-path]:not(.md-pdf),#messages .image-card img{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}.document-page .page-hold{aspect-ratio:8.5/11;background:var(--line);border-radius:4px;opacity:.35}';document.head.append(documentStyle);
const fileApi=(what,path,extra='')=>api(sessionPath(what,current.id)+'?path='+encodeURIComponent(path)+extra);
/* One viewer for every file and link (brook 11-23 redesign; Mac side: plugins/remote/preview/core.ts). A tap shows the Mac's
   quick preview (poster frame, first page, screenshot, small image) at once, then the full content: video and audio play in
   the phone's own <video>/<audio> from /phi-media/, which the service worker serves with real Range answers (206) from
   1 MB pieces, so playback starts at once and seeking works. Pieces and quick previews are kept in Cache Storage by
   path + mtime + size (300 MB, least recently used goes first), so a second open is instant. Download original is one button. */
const pvApi=(q,extra='',sid=current.id)=>api(sessionPath('preview',sid)+'?'+q+extra);
const pvQ=t=>t.url?'url='+encodeURIComponent(t.url):'path='+encodeURIComponent(t.path);
const PIECE=1048576,PV_CAP=300*1048576;
const pvCache=()=>typeof caches!=='undefined'?caches.open('phi-preview-v1').catch(()=>null):Promise.resolve(null);
function pvLru(key,n){try{const l=JSON.parse(localStorage.phiPreviewLru||'{}');if(n===undefined){if(!l[key])return;l[key].at=Date.now()}else l[key]={at:Date.now(),n};let total=0;const ks=Object.keys(l).sort((a,b)=>l[b].at-l[a].at),drop=[];for(const k of ks){total+=l[k].n;if(total>PV_CAP){drop.push(k);delete l[k]}}localStorage.phiPreviewLru=JSON.stringify(l);if(drop.length)pvCache().then(c=>{for(const k of drop)c?.delete(k)})}catch{}}
async function pvCacheGet(key){const c=await pvCache();const r=c&&await c.match(key).catch(()=>null);if(r)pvLru(key);return r}
async function pvCachePut(key,body,type){const c=await pvCache();if(!c)return;try{await c.put(key,new Response(body,{headers:{'content-type':type||'application/octet-stream'}}));pvLru(key,body.byteLength||body.size||body.length||0)}catch{}}
const b64bytes=s=>{const bin=atob(s),out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out};
/* One 1 MB piece holding byte start: from the cache, else from the Mac. as='page' reads the bundled HTML page instead,
   as='pic&n=…&v=…' a picture that was left out of it. */
const pvPending=new Map();
async function pvPiece(path,v,start,as='',sid){const s=Math.floor(start/PIECE)*PIECE,key='/phi-cache/'+(as||'f')+'/'+v+'/'+s+'?p='+encodeURIComponent(path);
  const hit=await pvCacheGet(key);if(hit){const total=Number(hit.headers.get('x-total'));const buf=await hit.arrayBuffer();if(total)return {start:s,end:s+buf.byteLength,total,buf,mime:hit.headers.get('content-type')||''}}
  if(pvPending.has(key))return pvPending.get(key);
  const p=pvApi('what=bytes&path='+encodeURIComponent(path)+'&start='+s+(as?'&as='+as:''),'',sid).then(async r=>{/* Changed on the Mac meanwhile: these bytes are not this version's, and must not be kept as such. */if(!as&&v&&r.v&&r.v!==v)throw Object.assign(Error('This file just changed on the Mac'),{status:409});const bytes=b64bytes(r.data);const c=await pvCache();if(c){try{await c.put(key,new Response(bytes,{headers:{'x-total':String(r.total),...(r.mime?{'content-type':r.mime}:{})}}));pvLru(key,bytes.length)}catch{}}return {start:r.start,end:r.end,total:r.total,buf:bytes.buffer,v:r.v,mime:r.mime||''}}).finally(()=>pvPending.delete(key));
  pvPending.set(key,p);return p}
async function pvWhole(path,v,as='',{progress,lanes=1,sid}={}){let first=await pvPiece(path,v,0,as,sid);const parts=[first.buf];let got=first.end,next=first.end;progress?.(got,first.total);const lane=async()=>{while(next<first.total){const s=next;next+=PIECE;const p=await pvPiece(path,as?first.v||v:v,s,as,sid).catch(e=>{next=Infinity;throw e});parts[s/PIECE]=p.buf;progress?.(got+=p.buf.byteLength,first.total)}};await Promise.all(Array.from({length:lanes},lane));return new Blob(parts,{type:first.mime||''})}
/* The service worker asks this page for pieces of /phi-media/ URLs. */
navigator.serviceWorker?.addEventListener('message',e=>{const q=e.data?.phiPiece;if(!q||!e.ports[0])return;pvPiece(q.path,q.v,q.start).then(r=>e.ports[0].postMessage({start:r.start,end:r.end,total:r.total,buf:r.buf},[r.buf]),err=>e.ports[0].postMessage({error:err.message||'Mac did not answer'}))});
navigator.serviceWorker?.register('/sw.js').catch(()=>null);
async function pvWorker(){const sw=navigator.serviceWorker;if(!sw)return false;if(sw.controller)return true;await Promise.race([new Promise(r=>sw.addEventListener('controllerchange',r,{once:true})),new Promise(r=>setTimeout(r,4000))]);return !!sw.controller}
async function pvMediaSrc(path){const info=await pvApi('what=info&path='+encodeURIComponent(path));return (await pvWorker())?'/phi-media/'+info.v+'/'+encodeURIComponent(info.name)+'?p='+encodeURIComponent(path)+'&m='+encodeURIComponent(info.mime):URL.createObjectURL(await pvWhole(path,info.v))}
/* Old name kept for chat pictures (13-chat-images): the whole file as a Blob, through the piece cache. */
async function fetchFileBlob(path){const info=await pvApi('what=info&path='+encodeURIComponent(path));const blob=await pvWhole(path,info.v);return {info:{name:info.name,size:info.size,kind:info.fileKind,mimeType:info.mime},blob:new Blob([blob],{type:info.mime})}}
async function pvQuick(t,info,w){const key='/phi-cache/q/'+info.v+'/'+w+'?'+pvQ(t);const hit=info.v!=='link'&&await pvCacheGet(key);if(hit)return hit.json();const q=await pvApi(pvQ(t)+'&what=quick&width='+w);if(info.v!=='link'&&q.image)void pvCachePut(key,new Blob([JSON.stringify(q)]),'application/json');return q}
/* Close the file in front: its tab goes (36g-file-tabs asks about unsaved text first) and the chat is back. */
function closeFile(){return fileFront?ws.close(wsKey('file',fileFront.id)):true}
function csvTable(text){const rows=text.split(/\r?\n/).filter(Boolean).slice(0,500).map(line=>{const out=[];let cell='',q=false;for(let i=0;i<line.length;i++){const c=line[i];if(q){if(c=='"'&&line[i+1]=='"'){cell+='"';i++}else if(c=='"')q=false;else cell+=c}else if(c=='"')q=true;else if(c==','){out.push(cell);cell=''}else cell+=c}out.push(cell);return out});return '<div class="table-scroll rich"><table>'+rows.map((r,i)=>'<tr>'+r.map(c=>'<'+(i?'td':'th')+'>'+esc(c)+'</'+(i?'td':'th')+'>').join('')+'</tr>').join('')+'</table></div>'}
/* PDF and slide pages: one column. Page 1 is asked alone (docLoad asks a PDF's in its first request, the first argument here),
   then the others 3 at a time in page order; a failed page is retried once before it offers a Retry button. Each place has the
   page's shape from the start, so nothing moves. After a change on the Mac the old picture stays until the new one is there. */
const pageWidth=()=>Math.max(400,Math.min(1600,Math.round(($('fileBody').clientWidth||innerWidth||800)*Math.min(typeof devicePixelRatio==='number'?devicePixelRatio:1,3))));
async function renderDocumentPages(t,full,job,box,first){const label=full.label||'Page',n=full.pages,width=pageWidth();
const valid=r=>{if(r.mime!=='image/jpeg'||!/^[A-Za-z0-9+/]+={0,2}$/.test(r.image||''))throw Error('Invalid page preview');return r};
const get=page=>pvApi(pvQ(t)+'&what=full&page='+page+'&width='+width).then(valid);
const figs=[...box.querySelectorAll('.document-page')];while(figs.length>n)figs.pop().remove();
while(figs.length<n){const figure=document.createElement('figure');figure.className='document-page';const hold=document.createElement('div');hold.className='page-hold';figure.append(hold);box.append(figure);figs.push(figure)}
if(full.ratio)for(const h of box.querySelectorAll('.page-hold'))h.style.aspectRatio=String(full.ratio);
const put=(page,r)=>{const img=document.createElement('img');img.alt=label+' '+page;if(full.ratio){img.style.aspectRatio=String(full.ratio);img.onload=()=>{img.style.aspectRatio=''}}img.src='data:image/jpeg;base64,'+r.image;figs[page-1].replaceChildren(img)};
const load=async page=>{const figure=figs[page-1];try{const r=await get(page).catch(()=>job.off?Promise.reject():get(page));if(!job.off)put(page,r)}catch{if(job.off)return;const retry=document.createElement('button');retry.type='button';retry.textContent='Retry '+label.toLowerCase()+' '+page;retry.onclick=()=>{retry.disabled=true;void load(page)};figure.replaceChildren(retry)}};
if(first)put(1,valid(first));else await load(1);
let next=2;const lane=async()=>{while(next<=n&&!job.off)await load(next++)};await Promise.all([lane(),lane(),lane()])}
/* An HTML file: the Mac's bundle (one self-contained file) runs in /phi-frame, sandboxed (allow-scripts, no same-origin, no network;
   the frame's side is web-frame.ts). Only the page itself knows its scroll place: it tells it, and gets it back after a change on the
   Mac. A big page (full.pics) comes without its large pictures; the frame names one by its number, and only numbers of this version
   have an answer. What the frame says counts only from its own window. */
async function pvRunPage(d,info,full,job,box,ready){const path=d.t.path,v=encodeURIComponent(full.page),html=await (await (full.pics?pvWhole(path,full.page,'page&v='+v):pvWhole(path,info.v,'page'))).text();if(job.off)return;const f=document.createElement('iframe');f.className='web-page';f.setAttribute('sandbox','allow-scripts allow-modals allow-pointer-lock allow-popups');f.title=info.name;f.hidden=true;
const keep='<scr'+'ipt>addEventListener("load",()=>{scrollTo(0,'+(d.frameY||0)+');addEventListener("scroll",()=>parent.postMessage({phiScroll:scrollY},"*"),{passive:true})})</scr'+'ipt>';
const picture=n=>Number.isInteger(n)&&n>=0&&n<full.pics?pvWhole(path,full.page,'pic&n='+n+'&v='+v):Promise.reject(Error('No such picture'));
const onMsg=async e=>{const m=e.data,w=f.contentWindow;if(!w||e.source!==w||!m)return;
if(typeof m.phiScroll==='number'){d.frameY=m.phiScroll;return}
if(Array.isArray(m.phiStore)){pvStore(info.path,m.phiStore);return}
if(m.phiPic!==undefined){const b=await picture(m.phiPic).catch(()=>null),buf=await b?.arrayBuffer();w.postMessage({phiPicture:{n:m.phiPic,buf,mime:b?.type}},'*',buf?[buf]:[]);return}
if(m.phiSave){const s=m.phiSave,b=s.pic===undefined?s.buf instanceof ArrayBuffer?new Blob([s.buf],{type:String(s.type||'')}):null:await picture(s.pic).catch(()=>null);if(!f.isConnected)return;if(!b||b.size>50*1048576){composerStatus(s.large||b?'This file is too large to save from here (50 MB at most)':'Could not save the file');return}pvOffer(box,new File([b],pvName(s.name),{type:b.type||'application/octet-stream'}));return}
if(m.phiFrameReady){w.postMessage({phiPage:html+keep,phiKept:pvStore(info.path),phiPics:!!full.pics},'*');ready();f.hidden=false}};
addEventListener('message',onMsg);d.ends.push(()=>removeEventListener('message',onMsg));f.src='/phi-frame';box.append(f)}
/* A page's localStorage, kept here per file path (so a rebuilt file finds it) as [[key,value],…]: 256 KB for one file, 2 MB for all, the
   file unused longest goes first. changes: [[key, value or null (removed)],…]. */
function pvStore(path,changes){const pre='phiPageStore:',key=pre+path,cost=(k,v)=>2*(k.length+v.length);let kept=[];try{kept=JSON.parse(localStorage.getItem(key)||'').kept}catch{}if(!changes)return kept;
const m=new Map(kept);for(const c of changes){if(!Array.isArray(c)||typeof c[0]!=='string')continue;if(c[1]===null)m.delete(c[0]);else if(typeof c[1]==='string')m.set(c[0],c[1])}
let n=0;for(const [k,v] of m)n+=cost(k,v);if(n>262144)return kept;kept=[...m];
const text=JSON.stringify({at:Date.now(),kept}),others=Object.keys(localStorage).filter(k=>k.startsWith(pre)&&k!==key).map(k=>{const v=localStorage.getItem(k);return {k,n:cost(k,v),at:+/^\{"at":(\d+)/.exec(v)?.[1]||0}}).sort((a,b)=>a.at-b.at);
let total=cost(key,text)+others.reduce((n,o)=>n+o.n,0);const drop=()=>{const o=others.shift();total-=o.n;localStorage.removeItem(o.k)};while(total>2*1048576&&others.length)drop();
for(;;)try{localStorage.setItem(key,text);return kept}catch{if(!others.length){composerStatus('This page could not keep its data on this device');return kept}drop()}}
/* A page wants to save a file: one bar above the page, and nothing is saved without a tap on it. */
const pvName=s=>{const n=String(s||'').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/^\.+/,'').trim(),x=/\.[^.]{1,12}$/.exec(n)?.[0]||'';return n.length>120?n.slice(0,120-x.length)+x:n||'download'};
function pvOffer(box,file){box.querySelector('.pv-save')?.remove();const bar=document.createElement('div');bar.className='pv-save';bar.setAttribute('role','status');const b=document.createElement('button'),no=document.createElement('button');b.type=no.type='button';b.textContent=b.title='Save '+file.name;no.textContent='Not now';no.onclick=()=>bar.remove();b.onclick=async()=>{try{await saveFile(file);bar.remove()}catch(err){if(err?.name!=='AbortError')composerStatus(err.message||'Could not save')}};bar.append(b,no);box.prepend(bar)}
/* Share sheet where there is one, else a download. */
async function saveFile(f){if(navigator.canShare?.({files:[f]}))return navigator.share({files:[f]});const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=f.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}
/* The one entry for a Mac file (path, also path:line) and a link shown in the viewer (url): a file tab (36g-file-tabs). */
async function openFile(path,kind){if(kind==='folder'){await showFiles(path);setFiles(true);return}const m=path.match(/^(.*[^:/]):(\d+)(?:[-:]\d+)?$/);if(m)path=m[1];return openPreview({path},path.split('/').pop(),m?+m[2]:0)}
async function openLink(url,title){return openPreview({url},title||url)}
/* Code: every line is a block, its number is drawn by CSS, so a copy has the text only. */
const codeHtml=text=>{const l=text.split('\n');if(l.length>1&&!l[l.length-1])l.pop();return '<pre class="code-lines" style="--ln:'+String(l.length).length+'ch"><code>'+l.map(x=>'<span class="cl">'+esc(x)+'\n</span>').join('')+'</code></pre>'};
/* Draw a file tab's document d. again: it changed on the Mac; what is on screen stays until the new content is ready, at the same scroll place. */
async function docLoad(d,again=false){d.job.off=true;const job=d.job={off:false},t=d.t,name=d.name,old=again?d.el.querySelector('.pv-full'):null;
if(!old){d.el.innerHTML='<p class="file-meta pv-note">Loading…</p><img class="pv-quick" alt="" hidden><div class="pv-quick-text" hidden></div><div class="pv-full"></div>';d.pages=0}d.missing=false;d.edit=false;
const note=d.el.querySelector('.pv-note'),qi=d.el.querySelector('.pv-quick'),qt=d.el.querySelector('.pv-quick-text');let box=old||d.el.querySelector('.pv-full'),quickShown=!!old;
if(old){box=document.createElement('div');box.className='pv-full'}
const w=Math.max(320,Math.min(1600,Math.round($('fileBody').clientWidth||innerWidth||1180)));
/* The content is ready: it takes the place of the quick preview, or of the version before. */
const show=()=>{quickShown='full';qi.hidden=qt.hidden=note.hidden=true;if(old?.isConnected)old.replaceWith(box);docPlace(d)};
const editable=full=>{d.edit=!!full.edit;fileHead(d)};
try{
if(/\.pdf$/i.test(t.path||'')){if(await pdfLoad(d,job,old||box,!!old,note))return;
  /* One question brings the page count, the page's shape and page 1; its place is on screen before the answer. */
  const pages=old||box;if(!old){note.hidden=true;pages.innerHTML='<figure class="document-page"><div class="page-hold"></div></figure>'}
  const r=await pvApi(pvQ(t)+'&what=full&page=1&width='+pageWidth());if(job.off)return;d.info=r;d.v=r.v;if(r.view!=='page')throw Object.assign(Error(r.error||'No preview'),{status:415});
  d.pages=r.pages;pages.classList.add('pv-pages');const rest=renderDocumentPages(t,r,job,pages,r);docPlace(d);fileHead(d);await rest;return}
/* Asked together with the info: one round trip less. */const asked=pvApi(pvQ(t)+'&what=full&width='+w);asked.catch(()=>{});
const info=t.url?{kind:'link',v:'link',name}:await pvApi(pvQ(t)+'&what=info');if(job.off)return;d.info=info;d.v=info.v;if(!old)note.textContent='';
const quick=old?null:pvQuick(t,info,w).then(q=>{if(job.off||quickShown==='full')return;if(q.title)docTitle(d,q.title);if(q.image){qi.src='data:'+(q.mime||'image/jpeg')+';base64,'+q.image;qi.alt='Preview of '+info.name;qi.hidden=false}else if(q.text&&info.kind==='text'){qt.textContent=q.text;qt.hidden=false}quickShown=true}).catch(()=>{});
/* Text, documents and pages are shown as soon as they are there; the others still need the quick preview first (a poster, a title, or nothing better to show). */const full=await asked;if(!['html','code','table','pages','page'].includes(full.view))await quick;if(job.off)return;
if(full.view==='video'||full.view==='audio'){const src=(await pvWorker())?'/phi-media/'+info.v+'/'+encodeURIComponent(info.name)+'?p='+encodeURIComponent(t.path)+'&m='+encodeURIComponent(info.mime):URL.createObjectURL(await pvWhole(t.path,info.v));if(job.off)return;
  const m=document.createElement(full.view);m.controls=true;m.preload='metadata';m.setAttribute('playsinline','');m.className='pv-media';if(full.view==='video'&&!qi.hidden){m.poster=qi.src}m.src=src;box.append(m);show();return}
if(full.view==='image'){const blob=await pvWhole(t.path,info.v);if(job.off)return;const img=document.createElement('img');img.className='pv-image';img.alt=info.name;img.src=URL.createObjectURL(new Blob([blob],{type:info.mime}));await img.decode().catch(()=>{});if(job.off)return;box.append(img);show();return}
if(full.view==='pages'){d.pages=full.pages;box=old||box;box.classList.add('pv-pages');const rest=renderDocumentPages(t,full,job,box);show();fileHead(d);await rest;return}
if(full.view==='html'){box.innerHTML='<div class="rich doc'+(full.sheet?' sheet':'')+'">'+full.html+'</div>';show();void loadDocImages(box,job);editable(full);if(d.line&&full.edit)await docTextLine(d,box,job);return}
if(full.view==='table'){box.innerHTML=csvTable(full.text);show();return}
if(full.view==='code'){box.innerHTML=codeHtml(full.text);show();editable(full);docLine(d);return}
if(full.view==='page'){if(!old)note.textContent='Loading page…';else old.after(box);try{await pvRunPage(d,info,full,job,box,()=>{old?.remove();show()})}catch(err){if(old)box.remove();else if(!job.off)note.textContent=(err.message||'The page could not run')+'. Showing a screenshot from the Mac.'}return}
if(full.view==='frame'){const f=document.createElement('iframe');f.className='web-page';f.src=full.url;f.title=name;f.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-popups');f.onload=show;box.append(f);return}
/* brook 12-04: a site that refuses frames shows as a reader page the Mac extracted (title, text, images, PDF link). */
if(full.view==='reader'){const art=document.createElement('article');art.className='reader rich';art.innerHTML='<header class="reader-head"><p class="reader-site"></p><h1></h1><p class="reader-by"></p></header><div class="reader-body"></div><footer class="reader-foot"></footer>';art.querySelector('.reader-site').textContent=full.site||'';art.querySelector('h1').textContent=full.title||name;docTitle(d,full.title||name);const by=art.querySelector('.reader-by');by.textContent=full.byline||'';by.hidden=!full.byline;art.querySelector('.reader-body').innerHTML=full.html;const foot=art.querySelector('.reader-foot');if(full.pdfUrl){const p=document.createElement('button');p.type='button';p.className='file-link';p.textContent='Open the PDF';p.onclick=()=>openLink(full.pdfUrl,full.title);foot.append(p)}const o=document.createElement('a');o.href=full.url;o.target='_blank';o.rel='noopener';o.textContent='Original page';foot.append(o);box.append(art);show();return}
/* Last fallback: open it in Safari. A tap that already ended cannot open a tab on iPadOS, so the button stays too. */
if(full.view==='safari'||full.view==='blocked'){note.hidden=false;note.textContent='Opening in Safari: '+(full.reason||'this page cannot show here')+'.';const b=document.createElement('button');b.type='button';b.className='file-link pv-open';b.textContent='Open in Safari';b.onclick=()=>newTab(full.url,'_blank','noopener');box.append(b);newTab(full.url,'_blank','noopener');return}
if(old)return;/* what is on screen says more than a note */
if(full.view==='error'){note.textContent=full.error||'No preview';return}
note.textContent=full.note||'';note.hidden=!full.note}
catch(err){if(job.off)return;if(fileGone(err)){docMissing(d);return}if(old){/* The new version did not come: docCheck asks again. */if(err.status!==415)d.v='?';return}d.el.querySelector('.pv-full').innerHTML='';note.hidden=false;note.textContent=err.message||'Could not open';/* 415: this file has no preview. Else the way to the Mac failed: docCheck asks again. */if(err.status!==415){d.missing=true;d.v=''}}}
/* Nothing at that path, or a path the Mac does not serve: the Mac gives one answer for both, and the tab says it. It looks again every few seconds. */
const fileGone=err=>err?.status===404&&/file unavailable/.test(err.message||'');
function docMissing(d){d.job.off=true;d.pdf?.end();d.pdf=null;d.missing=true;d.v='';d.edit=false;d.pages=0;d.el.innerHTML='<p class="file-meta pv-note"></p>';d.el.firstChild.textContent='No file to show at '+shortPath(d.t.path)+'. It was moved or deleted, or it is one Phi does not show.';fileHead(d)}
/* Download original: the plain file (through the same pieces), shared or saved; a link opens in a new tab. */
$('shareFile').onclick=async()=>{const d=fileFront,t=d?.t;if(!t)return;if(t.url){newTab(t.url,'_blank','noopener');return}const b=$('shareFile');try{b.textContent='Downloading…';const info=d.info||await pvApi(pvQ(t)+'&what=info');const blob=await pvWhole(t.path,info.v,'',{sid:d.sid,progress:(n,all)=>{b.textContent='Downloading '+Math.round(n*100/Math.max(all,1))+'%'}});b.textContent='Download original';await saveFile(new File([blob],info.name,{type:info.mime}))}catch(err){b.textContent='Download original';if(err?.name!=='AbortError')composerStatus(err.message||'Could not download')}};
/* openLink(url) shows a web link (a PDF) in this viewer; other chat link taps open a web tab (19-web-pane). */
$('closeFile').onclick=closeFile;
// Phone editor for Markdown and text files: edits the real file on the Mac, saves on a pause and with ⌘S,
// and never overwrites a change made on the Mac (the hub answers 409) without asking. The editor belongs to its file tab (d.ed) and
// stays in it while another tab is in front; editor is the one in front. Text that is not on the Mac yet is also kept in
// localStorage (phiFileDrafts), so a reload brings it back into the editor.
let editor=null;
function saveState(t,d=fileFront){if(!d)return;d.save=t;if(d===fileFront)$('saveState').textContent=t}
function fileDrafts(path,draft){let l={};try{l=JSON.parse(localStorage.phiFileDrafts||'{}')}catch{}if(draft===undefined)return l[path];if(draft)l[path]=draft;else if(!(path in l))return;else delete l[path];try{localStorage.phiFileDrafts=JSON.stringify(l)}catch{}}
async function startEdit(d=fileFront){const path=d?.t.path;if(!path||!current||d.ed)return;const job=d.job,front=d===fileFront;ws.keep(wsKey('file',d.id),d.sid);saveState('Opening…',d);
try{const src=await fileApi('source',path);if(job.off)return;const draft=fileDrafts(path),ed=d.ed={path,kind:src.kind,hash:draft?.hash||src.hash,saved:draft?null:src.text,timer:0,saving:null,at:d.scroll};
d.job.off=true;d.el.innerHTML='<textarea class="editor'+(src.kind==='markdown'?' prose':'')+'" aria-label="Edit '+esc(src.name)+'" spellcheck="true" autocapitalize="sentences"></textarea>';const ta=ed.ta=d.el.firstChild;ta.value=draft?draft.text:src.text;
ta.oninput=()=>{saveState('Edited',d);fileDrafts(path,ta.value===ed.saved?null:{text:ta.value,hash:ed.hash});clearTimeout(ed.timer);ed.timer=setTimeout(()=>void saveEdit(false,d),1500)};
saveState('',d);d.scroll=0;d.pages=0;fileHead(d);docPlace(d);if(draft)ta.oninput();if(front&&d===fileFront){ta.focus();ta.setSelectionRange(0,0);$('fileScroll').scrollTop=0}}
catch(err){saveState('',d);composerStatus(err.message||'Could not open for editing')}}
async function saveEdit(force=false,d=fileFront){const ed=d?.ed;if(!ed)return true;clearTimeout(ed.timer);const text=ed.ta.value;if(text===ed.saved&&!force){fileDrafts(ed.path,null);saveState('Saved',d);return true}
if(ed.saving)await ed.saving.catch(()=>{});if(d.ed!==ed)return true;
ed.saving=sessionApi('save',[current?.id||active],'',{body:JSON.stringify({path:ed.path,text,hash:ed.hash,force})});saveState('Saving…',d);
try{const r=await ed.saving;ed.hash=r.hash;ed.saved=text;const same=ed.ta.value===text;fileDrafts(ed.path,same?null:{text:ed.ta.value,hash:ed.hash});if(d.ed===ed)saveState(same?'Saved':'Edited',d);return true}
catch(err){if(d.ed!==ed)return true;if(err.status===409){saveState('Changed on Mac',d);/* Behind another tab the question waits until this one is in front again. */if(d!==fileFront){ed.ask=true;return false}if(confirm('This file changed on the Mac since you opened it.\n\nOK keeps your phone version and overwrites the Mac. Cancel keeps editing without saving.'))return saveEdit(true,d);return false}
saveState('Not saved',d);composerStatus(err.message||'Could not save');return false}finally{ed.saving=null}}
function leaveEditor(d=fileFront){const ed=d?.ed;if(!ed)return true;if(ed.ta.value!==ed.saved&&!confirm('Discard unsaved changes?'))return false;endEdit(d);return true}
function endEdit(d){const ed=d.ed;clearTimeout(ed.timer);fileDrafts(ed.path,null);d.ed=null;d.scroll=ed.at||0;d.save='';fileHead(d)}
// Pictures in a Markdown preview load from the Mac like any file, one at a time.
/* Chat images: markdown ![x](/abs/path) in a message. Fetched once per path (cached), filled in on every render; tap opens the file. */
const chatImgs=new Map();function foldAlbums(root){for(const b of root.querySelectorAll('.bubble:not(.has-album)')){const imgs=[...b.querySelectorAll('img.md-image[data-src-path]')];if(imgs.length<=3)continue;const paths=imgs.map(i=>i.dataset.srcPath);imgs.forEach(i=>i.removeAttribute('data-src-path'));b.classList.add('has-album');b.insertAdjacentHTML('beforeend',albumHtml(paths));loadThumbs(b)}}
function loadChatImages(root){foldAlbums(root);for(const pd of root.querySelectorAll('img[data-pdf-path]')){const p=pd.dataset.pdfPath;pd.dataset.openPath=p;pd.dataset.openKind='pdf';pd.removeAttribute('data-pdf-path');const k='pdf1:'+p;let c=chatImgs.get(k);if(!c){c=pvApi('what=quick&width=640&path='+encodeURIComponent(p)).then(r=>{if(!r.image)throw Error('no preview');return 'data:'+r.mime+';base64,'+r.image});chatImgs.set(k,c);c.catch(()=>chatImgs.delete(k))}c.then(u=>{pd.src=u}).catch(()=>{pd.replaceWith(Object.assign(document.createElement('span'),{className:'image-reference',textContent:'PDF: '+(pd.alt||'')}))})}for(const img of root.querySelectorAll('[data-src-path]')){const p=img.dataset.srcPath;img.removeAttribute('data-src-path');if(img.tagName==='VIDEO'){/* streamed with Range like the viewer, never downloaded whole */void pvMediaSrc(p).then(u=>{img.src=u}).catch(()=>{});continue}img.dataset.openPath=p;let c=chatImgs.get(p);if(!c){c=fetchFileBlob(p).then(({blob})=>URL.createObjectURL(blob));chatImgs.set(p,c);c.catch(()=>chatImgs.delete(p))}c.then(u=>{img.src=u}).catch(err=>/cancelled/.test(err?.message)?(img.dataset.srcPath=p):img.replaceWith(Object.assign(document.createElement('span'),{className:'image-reference',textContent:'Image: '+(img.alt||'missing')})))}}
new MutationObserver(()=>{if($('messages').querySelector('[data-src-path],[data-pdf-path],img[data-thumb]'))loadChatImages($('messages'))}).observe($('messages'),{childList:true,subtree:true});
/* Chat images: a loaded picture ignores a single tap (zoom rule below); a PDF thumbnail or a picture not loaded yet opens the document. */
document.addEventListener('click',e=>{const im=e.target.closest('#messages img[data-open-path]');if(!im)return;e.preventDefault();if(im.src&&!im.classList.contains('md-pdf'))return;if(typeof openFile==='function')openFile(im.dataset.openPath,im.dataset.openKind||'image')});
/* PDF/slide pages and chat pictures: a single tap does nothing, so scrolling and tapping are safe; double-tap or long-press opens the full-screen viewer (the already-loaded picture, no second download). */
const zoomSel='.document-page img,#messages img[data-open-path]:not(.md-pdf),#messages .image-card img';function zoomOpen(im){const card=im.closest('.image-card');if(card&&typeof openImageCard==='function'){openImageCard(card);return}$('fullImage').src=im.src;$('imageViewer').hidden=false}
document.addEventListener('dblclick',e=>{const im=e.target.closest(zoomSel);if(!im||!im.src)return;e.preventDefault();zoomOpen(im)});
{let held=0,sx=0,sy=0,lastT=0,lastIm=null,fired=false;const cancel=()=>{clearTimeout(held);held=0};document.addEventListener('touchstart',e=>{const im=e.target.closest?.(zoomSel);cancel();fired=false;if(!im||e.touches.length!==1)return;sx=e.touches[0].clientX;sy=e.touches[0].clientY;held=setTimeout(()=>{held=0;if(im.src){fired=true;zoomOpen(im)}},500)},{passive:true});document.addEventListener('touchmove',e=>{if(held&&Math.hypot(e.touches[0].clientX-sx,e.touches[0].clientY-sy)>10)cancel()},{passive:true});document.addEventListener('touchcancel',cancel,{passive:true});document.addEventListener('touchend',e=>{const im=e.target.closest?.(zoomSel);const was=held;cancel();if(fired){fired=false;e.preventDefault();return}if(!im||!was)return;const now=Date.now();if(lastIm===im&&now-lastT<350){lastIm=null;e.preventDefault();if(im.src)zoomOpen(im)}else{lastIm=im;lastT=now}})}
async function loadDocImages(root,job){for(const img of root.querySelectorAll('img[data-src-path]')){try{const {blob}=await fetchFileBlob(img.dataset.srcPath);if(job.off)return;img.src=URL.createObjectURL(blob);img.removeAttribute('data-src-path')}catch{if(job.off)return;img.replaceWith(Object.assign(document.createElement('span'),{className:'image-reference',textContent:'Image: '+(img.alt||'missing')}))}}}
// New file: asks for a name, creates it in the folder shown, and opens it for editing.
$('newFile').onclick=async()=>{if(!current||!filesPath)return;const name=prompt('New Markdown file in '+shortPath(filesPath),'untitled.md');if(!name){$('input').blur();soon(()=>focusIn($('filesPanel'),'.file-row'),true);return}
try{const r=await sessionApi('create',[current.id],'',{body:JSON.stringify({dir:filesPath,name})});await showFiles(filesPath);await openFile(r.path,r.kind);if(!$('editFile').hidden)await startEdit()}catch(err){alert(err.status===404&&/older than the phone/.test(err.message||'')?'phi on the Mac is still starting the new version. Try again in half a minute.':err.message||'Could not create the file');$('input').blur();soon(()=>focusIn($('filesPanel'),'.file-row'),true)}};
// Insert photo while editing Markdown: saved beside the file in name.assets/ (Typora's layout), linked at the cursor.
$('insertImage').onclick=()=>$('mdImageFile').click();
$('mdImageFile').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file||!editor)return;const ed=editor,ta=ed.ta,at=ta.selectionStart,end=ta.selectionEnd;saveState('Adding photo…');
try{const bitmap=await createImageBitmap(file);const scale=Math.min(1,2000/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
let data='';for(const q of [.86,.75,.62,.5]){data=canvas.toDataURL('image/jpeg',q).split(',')[1];if(data.length*.75<1100000)break}
const base=(file.name||'photo').replace(/\.[^.]+$/,'').replace(/[^\w\u4e00-\u9fff-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60)||'photo';
const r=await sessionApi('image',[current.id],'',{body:JSON.stringify({path:ed.path,name:(base==='image'?'photo-'+Date.now():base)+'.jpg',data})});if(editor!==ed)return;
const v=ta.value,before=v.slice(0,at),pre=before&&!before.endsWith('\n')?'\n\n':'',md=pre+r.markdown+'\n';ta.focus();ta.setSelectionRange(at,end);if(!document.execCommand('insertText',false,md)){ta.value=before+md+v.slice(end);ta.selectionStart=ta.selectionEnd=at+md.length}ta.dispatchEvent(new Event('input'))}catch(err){saveState('Photo not added');alert(err.message||'Could not add the photo')}};
$('editFile').onclick=async()=>{const d=fileFront;if(!d?.ed)return startEdit(d);if(!await saveEdit(false,d))return;endEdit(d);await docLoad(d)};
let filesPath='',filesOf='',filesAsk=0;/* filesOf: the session whose folder the list shows, or has asked for */
async function showFiles(path,quiet){if(!current)return;const ask=++filesAsk;if(filesOf!==current.id){filesOf=current.id;filesPath='';$('fileCrumbs').innerHTML=$('fileList').innerHTML=''}
try{const r=await fileApi('files',path||'');if(ask!==filesAsk)return;/* a later folder or session was asked for meanwhile */filesPath=r.path;const rel=r.path===r.home?[]:r.path.slice(r.home.length+1).split('/');let acc=r.home;$('fileCrumbs').innerHTML=(r.parent?'<button type="button" class="crumb-up" data-dir="'+esc(r.parent)+'">Up</button>':'')+'<button type="button" data-dir="'+esc(r.home)+'">Home</button>'+rel.map(p=>{acc+='/'+p;return '<span>/</span><button type="button" data-dir="'+esc(acc)+'">'+esc(p)+'</button>'}).join('');const pics=r.entries.filter(e=>e.kind==='image'&&/\.(png|jpe?g|gif|webp|heic)$/i.test(e.name)).sort((x,y)=>x.name.localeCompare(y.name,undefined,{numeric:true})).map(e=>e.path);$('fileList').innerHTML=(pics.length>3?albumHtml(pics,'album-files'):'')+r.entries.map(e=>'<button type="button" class="file-row" data-open="'+esc(e.path)+'" data-kind="'+e.kind+'"><span class="file-icon kind-'+e.kind+'">'+fileIcons[e.kind]+'</span><span class="file-name">'+esc(e.name)+'</span>'+(e.dir?'<small>Folder</small>':'<small>'+fmtSize(e.size)+'</small>')+'</button>').join('')||'<p class="file-meta">Empty folder</p>';loadThumbs($('fileList'));if(!quiet&&(kbd||hardwareKeyboard())&&document.body.classList.contains('files-open')&&!$('filesPanel').querySelector('.file-row:focus')&&!document.activeElement?.closest?.('textarea,input'))focusIn($('filesPanel'),'.file-row')}catch(err){if(ask===filesAsk)$('fileList').innerHTML='<p class="file-meta">'+esc(err.message||'Folder unavailable')+'</p>'}}
/* While Files is open its list is the shown session's folder: also when the session came after Files, or changed under it. */
hooks.on('inspector',()=>{if(document.body.classList.contains('files-open')&&current?.id===active&&filesOf!==active)void showFiles('',true)});
/* brook 12-04: Files is the inspector's Files tab. Open = inspector on that tab; close = the inspector closes. Opening never moves
   focus out of the message box (Shift+Enter there must stay a newline). */
function setFiles(open){const typing=document.activeElement?.closest?.('textarea,input');if(open){setDrawer(false);if(current&&(!filesPath||filesOf!==current.id))void showFiles('');inspGo({type:'tab',tab:inspTabOf('files')||'files'});const of=current?.id;/* for the session it was opened in: one switched to meanwhile keeps the keyboard where it is */if(!typing)soon(()=>{if(current?.id===of&&document.body.classList.contains('files-open')&&!$('filesPanel').contains(document.activeElement)&&(kbd||hardwareKeyboard()))focusIn($('filesPanel'),'.file-row')})}else if(document.body.classList.contains('files-open'))inspGo({type:'close'})}
$('fileCrumbs').onclick=e=>{const b=e.target.closest('[data-dir]');if(b)void showFiles(b.dataset.dir)};
$('fileList').onclick=e=>{const b=e.target.closest('[data-open]');if(!b)return;if(b.dataset.kind==='folder')void showFiles(b.dataset.open);else void openFile(b.dataset.open,b.dataset.kind)};
`;
