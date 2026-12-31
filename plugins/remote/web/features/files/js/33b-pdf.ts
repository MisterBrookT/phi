// Phone page script, verbatim, in page order.
// brook 2027-01-01: PDFs the way T3 Code shows them. The whole file comes to the device once (pvWhole keeps it), and pdf.js draws it
// there. The Mac's page pictures (33-files renderDocumentPages) show the first page and the ones on screen while the file is on its
// way, and stay for a PDF pdf.js cannot draw, a very big one, and slides.
export default String.raw`const PDF_MAX=50*1048576,PDF_PAGES=1000,PDF_PIXELS=8e6,PDF_SIDE=8192,PDF_V='6.4.299';
let pdfLib=null;const pdfGet=()=>pdfLib??=import('/term/pdf-'+PDF_V+'.mjs').then(m=>{m.GlobalWorkerOptions.workerSrc='/term/pdf.worker-'+PDF_V+'.mjs';return m}).catch(e=>{pdfLib=null;throw e});
/* What pdf.js asks for while it draws: the tables, fonts and decoders this PDF needs, from the Mac, then kept here. */
const pdfParts=sid=>class{async fetch({kind,filename}){const key='/phi-cache/pdf/'+PDF_V+'/'+kind+'/'+filename,hit=await pvCacheGet(key);if(hit)return new Uint8Array(await hit.arrayBuffer());const b=b64bytes((await pvApi('what=pdfpart&kind='+kind+'&name='+encodeURIComponent(filename),'',sid)).data);await pvCachePut(key,b);return b}};
/* Is this version (or, without v, any) of the file kept here? */
const pdfKept=(path,v='')=>{try{const end='/0?p='+encodeURIComponent(path);return Object.keys(JSON.parse(localStorage.phiPreviewLru||'{}')).some(k=>k.startsWith('/phi-cache/f/'+(v&&v+'/'))&&k.endsWith(end))}catch{return false}};
function pdfFigures(box,n){const figs=[...box.querySelectorAll('.document-page')];while(figs.length>n)figs.pop().remove();while(figs.length<n){const f=document.createElement('figure');f.className='document-page';f.innerHTML='<div class="page-hold"></div>';box.append(f);figs.push(f)}return figs}
const pdfPicture=(d,n)=>pvApi(pvQ(d.t)+'&what=full&page='+n+'&width='+pageWidth(),'',d.sid);
function pdfImage(p,n){if(p.mime!=='image/jpeg'||!/^[A-Za-z0-9+/]+={0,2}$/.test(p.image||''))return null;const img=document.createElement('img');img.alt='Page '+n;img.src='data:image/jpeg;base64,'+p.image;return img}
/* true = shown, or no longer wanted. false = pictures have to do it (the caller goes on as for slides).
   A big file comes one piece at a time, so a page picture asked meanwhile does not wait behind three. */
async function pdfLoad(d,job,box,again,note){const t=d.t,lib=pdfGet();lib.catch(()=>{});/* starts while the file is on its way */const working=lib.then(m=>new m.PDFWorker());working.catch(()=>{});
const quit=()=>{void working.then(w=>w.destroy(),()=>{})},pictures=()=>{quit();d.pdf?.end();d.pdf=null;return false};let info=null,waiting=true;
try{if(!again){note.hidden=true;box.innerHTML='<figure class="document-page"><div class="page-hold"></div></figure>'}
if(pdfKept(t.path)){info=await pvApi(pvQ(t)+'&what=info','',d.sid);if(!pdfKept(t.path,info.v))info=null}
if(!info&&!job.off){info=await pdfPicture(d,1);if(!job.off&&info.view==='page'&&!again){const first=info,figs=pdfFigures(box,first.pages);d.info=first;d.v=first.v;d.pages=first.pages;box.classList.add('pv-pages');if(first.ratio)for(const h of box.querySelectorAll('.page-hold'))h.style.aspectRatio=String(first.ratio);
    const put=(n,p)=>{const img=waiting&&!job.off&&p.v===first.v&&pdfImage(p,n);if(!img)return;if(first.ratio)img.style.aspectRatio=String(first.ratio);figs[n-1].replaceChildren(img)};
    put(1,first);docPlace(d);fileHead(d);
    /* The file is still on its way: the pages on screen as pictures, one at a time. */
    void (async()=>{await new Promise(f=>setTimeout(f,400));while(waiting&&!job.off){const s=docScroller(d),b=s?.getBoundingClientRect(),i=b?figs.findIndex(f=>{const q=f.getBoundingClientRect();return q.bottom>b.top&&q.top<b.bottom&&f.querySelector('.page-hold:not([data-asked])')}):-1;if(i<0){await new Promise(f=>setTimeout(f,150));continue}figs[i].firstChild.dataset.asked=1;await pdfPicture(d,i+1).then(p=>put(i+1,p)).catch(()=>{})}})()}}
if(job.off){quit();return true}
if(!d.v)d.v=info.v;/* so a change on the Mac from here on is seen */
if(info.size>PDF_MAX)return pictures();
const data=await(await pvWhole(t.path,info.v,'',{sid:d.sid,lanes:info.size>4*PIECE?1:3,progress:()=>{if(job.off)throw Error('No longer wanted')}})).arrayBuffer();
let pdf;try{pdf=await pdfOpen(d,await lib,await working,data,job)}catch{return job.off||pictures()}
/* What is on screen stays until its new page is drawn over it. */
d.pdf?.end(true);d.info=info;d.v=info.v;d.pages=pdf.count;box.classList.add('pv-pages');pdf.show(box);d.pdf=pdf;docPlace(d);fileHead(d);return true}
catch(e){quit();if(job.off)return true;throw e}finally{waiting=false}}
async function pdfOpen(d,m,worker,data,job){await worker.promise;const task=m.getDocument({data,worker,cMapUrl:'c/',standardFontDataUrl:'f/',wasmUrl:'w/',BinaryDataFactory:pdfParts(d.sid),useWorkerFetch:false,verbosity:0});
let doc,pages;try{doc=await task.promise;if(doc.numPages>PDF_PAGES)throw Error('Too many pages');pages=await Promise.all(Array.from({length:doc.numPages},(_,i)=>doc.getPage(i+1)));if(job.off)throw Error('No longer wanted')}catch(e){await task.destroy().catch(()=>{});worker.destroy();throw e}
const views=pages.map(p=>p.getViewport({scale:1})),on=[],failed=[];let figs=[],busy=null,sharp=false,ended=false,timer=0;const wide=new ResizeObserver(()=>{if(ended)return;void run();clearTimeout(timer);timer=setTimeout(()=>{sharp=true;void run()},300)});
const empty=el=>{for(const c of el.querySelectorAll('canvas'))c.width=c.height=0;el.replaceChildren()};
const drop=i=>{if(!on[i])return;on[i].text?.cancel();on[i]=null;empty(figs[i].firstChild);pages[i].cleanup()};
/* Pages from one screen above to two below are drawn, the ones on screen first; the others give their memory back. */
const next=()=>{const s=docScroller(d);if(!s||ended)return -1;const b=s.getBoundingClientRect(),h=b.height;let best=-1,far=1e9;
  figs.forEach((f,i)=>{const r=f.getBoundingClientRect(),away=r.bottom<b.top?b.top-r.bottom:r.top>b.bottom?r.top-b.bottom:0;if(r.bottom<b.top-h||r.top>b.bottom+2*h){if(busy?.i===i)busy.job?.cancel();drop(i);return}
    const el=f.firstChild,w=el.clientWidth,p=on[i];if(!w)return;el.style.setProperty('--total-scale-factor',w/views[i].width);if(failed[i]!==w&&(!p||sharp&&Math.abs(p.w-w)>1)&&away<far){best=i;far=away}});return best};
async function run(){if(busy||!figs.length)return;for(let i;(i=next())>=0;){const w=figs[i].firstChild.clientWidth;busy={i};try{await draw(i,w)}catch(e){if(e?.name!=='RenderingCancelledException'&&!ended){failed[i]=w;if(!on[i])await pdfPicture(d,i+1).then(p=>{const img=!ended&&!on[i]&&pdfImage(p,i+1);if(img)figs[i].firstChild.replaceChildren(img)}).catch(()=>{})}}busy=null}sharp=false}
/* Drawn out of sight and put in whole, so a page never flashes white. */
async function draw(i,w){const el=figs[i].firstChild,v=views[i],h=w*v.height/v.width,ratio=Math.min(Math.max(1,devicePixelRatio||1),2,Math.sqrt(PDF_PIXELS/(w*h)),PDF_SIDE/w,PDF_SIDE/h);
  const canvas=document.createElement('canvas'),viewport=pages[i].getViewport({scale:w/v.width*ratio});canvas.width=Math.max(1,Math.round(viewport.width));canvas.height=Math.max(1,Math.round(viewport.height));canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Page '+(i+1));
  try{await (busy.job=pages[i].render({canvas,viewport})).promise}catch(e){canvas.width=canvas.height=0;throw e}
  if(ended||!docScroller(d)){canvas.width=canvas.height=0;return}
  const was=on[i];if(was){const old=was.canvas;old.replaceWith(canvas);old.width=old.height=0;was.canvas=canvas;was.w=w;return}
  const mine=on[i]={canvas,w};empty(el);el.append(canvas);const text=document.createElement('div');text.className='pdf-text';
  /* As a stream: collected first (getTextContent), Safari kept a copy of the whole file per opening. */
  mine.text=new m.TextLayer({textContentSource:pages[i].streamTextContent(),container:text,viewport:v});void mine.text.render().then(()=>{if(on[i]===mine&&!ended)mine.canvas.after(text)}).catch(()=>{});
  void pages[i].getAnnotations().then(l=>{if(on[i]===mine&&!ended)for(const a of l)if(a.subtype==='Link'&&(a.dest||/^(https?|mailto):/i.test(a.url||'')))el.append(link(a,v))}).catch(()=>{})}
function link(a,v){const [x,y]=v.convertToViewportPoint(a.rect[0],a.rect[1]),[X,Y]=v.convertToViewportPoint(a.rect[2],a.rect[3]),e=document.createElement('a');Object.assign(e.style,{left:Math.min(x,X)/v.width*100+'%',top:Math.min(y,Y)/v.height*100+'%',width:Math.abs(X-x)/v.width*100+'%',height:Math.abs(Y-y)/v.height*100+'%'});
  if(a.dest){e.href='#';e.setAttribute('aria-label','Go to its page');e.onclick=ev=>{ev.preventDefault();ev.stopPropagation();void go(a.dest).catch(()=>{})}}else{e.href=a.url;e.target='_blank';e.rel='noopener';e.setAttribute('aria-label',a.url)}return e}
async function go(dest){const to=typeof dest==='string'?await doc.getDestination(dest):dest;if(!to)return;const i=typeof to[0]==='number'?to[0]:await doc.getPageIndex(to[0]),s=docScroller(d);if(!s||!figs[i]||ended)return;const v=views[i],r=figs[i].getBoundingClientRect(),y=to[1]?.name==='XYZ'&&typeof to[3]==='number'?v.convertToViewportPoint(0,to[3])[1]/v.height*r.height:0;d.want=null;s.scrollTop+=r.top+y-s.getBoundingClientRect().top-12}
return {count:pages.length,near(){void run()},rest(){busy?.job?.cancel();figs.forEach((_,i)=>drop(i))},
  /* keep: another version takes over what is on screen. */
  end(keep){ended=true;clearTimeout(timer);wide.disconnect();busy?.job?.cancel();if(!keep)figs.forEach((_,i)=>drop(i));void task.destroy().catch(()=>{}).then(()=>worker.destroy())},
  show(box){figs=pdfFigures(box,pages.length);figs.forEach((f,i)=>{let el=f.firstChild;if(!el?.classList.contains('pdf-page')){const was=el;el=document.createElement('div');el.className='pdf-page';if(was?.tagName==='IMG'){was.removeAttribute('style');el.append(was)}f.replaceChildren(el)}else if(!docScroller(d))empty(el);el.style.aspectRatio=views[i].width+'/'+views[i].height});wide.observe(box)}}}
`;
