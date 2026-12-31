// Phone page script, verbatim, in page order.
// brook 12-27: "when i click the file link in the repo, just open it, as another tab in the main session". A tapped file is a tab
// of kind "file" in the one tab system (36a, 36c), its id the path (or the link the viewer shows). The viewer (#fileView, 33-files)
// draws it in the main area under the tab bar; at 600 px and less (iPhone) it covers the screen, with Close as the way back.
// One tap uses the preview tab again; a double tap, an edit or Keep makes it stay. Each open file has one document (fileDocs, by
// session and path) with its own element, scroll place, zoom and editor. The element stays in the page while another tab is in
// front, so nothing is fetched again and no text is lost. In a split the same element is shown in the other pane. A file open in
// one pane is never opened again in the other: that pane gets the focus.
export default String.raw`const fileDocs=new Map();let fileFront=null,fileSide=null;
const filePhoneQuery=matchMedia('(max-width:600px)');function filePhone(){return filePhoneQuery.matches}
const fileViewEl=$('fileView'),fileScroller=$('fileScroll'),fileSideEl=wsOther.querySelector('[data-ws-other-file]'),fileSideScroller=fileSideEl.querySelector('section');
function filePlace(){const home=filePhone()?document.body:$('card');if(fileViewEl.parentNode===home)return;if(home===document.body)home.insertBefore(fileViewEl,$('imageViewer'));else home.insertBefore(fileViewEl,$('chat'));fileViewEl.setAttribute('role',filePhone()?'dialog':'tabpanel');if(fileFront)docPlace(fileFront)}
filePlace();filePhoneQuery.addEventListener('change',filePlace);
/* A second tap at the same spot belongs to the first: the file is already there, so it only makes its tab stay. */
let fileTap={x:0,y:0},fileOpened=0;/* when the tap at fileTap opened a file; performance.now(): the time of day can stand still or jump */
document.addEventListener('click',e=>{if(!e.detail)return;const near=Math.hypot(e.clientX-fileTap.x,e.clientY-fileTap.y)<24,now=performance.now();if(fileOpened&&now-fileOpened<450&&near&&fileFront){fileOpened=0;e.preventDefault();e.stopPropagation();ws.keep(wsKey('file',fileFront.id));return}/* a tap elsewhere ends the pair */fileOpened=0;fileTap={x:e.clientX,y:e.clientY}},true);
function openPreview(t,name,line=0){const sid=current?.id;if(!sid)return Promise.resolve();const id=t.url||t.path,key=wsKey('file',id),sp=wsState.split;
if(sp){const o=sp.focus==='a'?'b':'a';if(sp[o]===sid&&wsTabs(sid,o==='b'?'b:'+sid:sid).some(x=>x.key===key))wsFocusPane(o)}
const was=fileDocs.get(sid+'|'+id);ws.open('file',id,name,true);if(window.event?.type==='click'&&window.event.detail)fileOpened=performance.now();/* opened by the tap being handled, not just after one */const d=fileDocs.get(sid+'|'+id);if(!d)return Promise.resolve();
if(line){d.line=line;if(was&&!d.ed)docLine(d)}if(was)void docCheck(d);if(kbd)soon(()=>fileScroller.focus({preventScroll:true}));return d.ready}
/* The document of a tab, made (and asked from the Mac) when its tab is first on screen. */
function docOf(sid,tab){const key=sid+'|'+tab.id;let d=fileDocs.get(key);if(d)return d;const el=document.createElement('div');el.className='file-doc';el.hidden=true;$('fileBody').append(el);
d={sid,id:tab.id,t:/^https?:\/\//.test(tab.id)?{url:tab.id}:{path:tab.id},name:tab.title,el,job:{off:false},ends:[],scroll:0,want:null,zoom:1,line:0,pages:0,v:'',gone:0,edit:false,ed:null,save:''};fileDocs.set(key,d);
d.ready=d.t.path&&fileDrafts(d.t.path)?startEdit(d).then(()=>d.ed||docLoad(d)):docLoad(d);return d}
function docEnd(d){d.job.off=true;if(d.ed)clearTimeout(d.ed.timer);for(const f of d.ends)f();d.pdf?.end();for(const m of d.el.querySelectorAll('video,audio')){m.pause();m.removeAttribute('src');m.load()}d.el.remove()}
function docHide(d){if(!d||d===fileFront||d===fileSide)return;d.pdf?.rest();for(const m of d.el.querySelectorAll('video,audio'))m.pause();if(d.ed)d.ed.ta.id='';d.el.hidden=true;if(d.el.parentNode!==$('fileBody'))$('fileBody').append(d.el)}
const docScroller=d=>d===fileFront?fileScroller:d===fileSide?fileSideScroller:null;
/* Back to its scroll place: at once, and again as content arrives (want), until the reader scrolls. */
function docPlace(d){d.el.style.width=d.zoom>1?d.zoom*100+'%':'';const s=docScroller(d);if(!s)return;const to=d.want??d.scroll;s.scrollTop=to;d.want=Math.abs(s.scrollTop-to)>1?to:null;docPage(d)}
function docScrolled(s,d){if(!d)return;if(d.want!==null){if(s.scrollTop!==d.want)docPlace(d)}else d.scroll=s.scrollTop;docPage(d);if(d.pages)docSharp(d)}
fileScroller.addEventListener('scroll',()=>docScrolled(fileScroller,fileFront),{passive:true});fileSideScroller.addEventListener('scroll',()=>docScrolled(fileSideScroller,fileSide),{passive:true});
for(const s of [fileScroller,fileSideScroller]){for(const ev of ['wheel','touchstart','keydown','pointerdown'])s.addEventListener(ev,()=>{const d=s===fileScroller?fileFront:fileSide;if(d)d.want=null},{passive:true});s.addEventListener('load',()=>{const d=s===fileScroller?fileFront:fileSide;if(d?.want!=null)docPlace(d);else if(d)docPage(d)},true)}
/* The page in the middle of the screen, as "3 / 30" in the header. */
function docPage(d){d.pdf?.near();const s=docScroller(d);let text='';if(s&&d.pages){const r=s.getBoundingClientRect(),mid=r.top+r.height/2;let n=1;for(const f of d.el.querySelectorAll('.document-page')){if(f.getBoundingClientRect().top>mid)break;n++}text=Math.max(1,n-1)+' / '+d.pages}const p=d===fileFront?$('filePage'):fileSideEl.querySelector('.file-page');if(p&&p.textContent!==text)p.textContent=text}
function docTitle(d,title){if(d.name===title)return;d.name=title;for(const sk of [d.sid,'b:'+d.sid])for(const t of wsState.tabs[sk]||[])if(t.kind==='file'&&t.id===d.id)t.title=String(title).slice(0,60);wsSave();fileHead(d);renderTabs()}
function fileHead(d){if(d===fileSide){fileSideEl.querySelector('header').innerHTML='<div class="title"><b>'+esc(d.name)+'</b></div><span class="file-page"></span><span class="save-state">'+esc(d.save)+'</span>'+(d.edit||d.ed?'<span class="file-action">'+(d.ed?'Done':'Edit')+'</span>':'')+(d.ed?'':'<span class="file-action">'+(d.t.url?'Open in Safari':'Download original')+'</span>');docPage(d)}
if(d!==fileFront)return;/* the keys (⌘S, ⌃U) and #editor mean the one in front */editor=d.ed;if(d.ed)d.ed.ta.id='editor';const tab=wsFocused();$('fileTitle').textContent=d.name;$('fileTitle').title=d.id;$('saveState').textContent=d.save;$('keepFile').hidden=!tab.preview||filePhone();$('editFile').hidden=!d.edit&&!d.ed;$('editFile').textContent=d.ed?'Done':'Edit';$('insertImage').hidden=d.ed?.kind!=='markdown';const b=$('shareFile');b.hidden=!!d.ed||d.missing;b.textContent=d.t.url?'Open in Safari':'Download original';docPage(d)}
$('keepFile').onclick=()=>{if(fileFront)ws.keep(wsKey('file',fileFront.id))};
/* What the tabs say, on screen: the file in front, and in a split the one in the other pane. A document without a tab goes. */
function renderFiles(){const open=new Set();for(const [sk,l] of Object.entries(wsState.tabs))for(const t of l)if(t.kind==='file')open.add(sk.replace(/^b:/,'')+'|'+t.id);for(const [k,d] of fileDocs)if(!open.has(k)){if(d===fileFront)fileFront=null;if(d===fileSide)fileSide=null;docEnd(d);fileDocs.delete(k)}
const sid=current?.id,f=sid&&wsFocused(sid),sp=wsState.split;/* shown before it is made: a new document asks for pages as wide as its place */if(f?.kind==='file')fileViewEl.hidden=false;const front=f?.kind==='file'?docOf(sid,f):null;let side=null,twice=false;
if(sp&&sid&&!wsOther.hidden){const o=sp.focus==='a'?'b':'a',os=sp[o],g=wsFocused(os,o==='b'?'b:'+os:os);if(g.kind==='file'){side=docOf(os,g);if(side===front){side=null;twice=true}}}
const was=[fileFront,fileSide];fileFront=front;fileSide=side;editor=front?.ed||null;if(side?.ed)side.ed.ta.id='';for(const d of was)docHide(d);
fileViewEl.hidden=!front;fileSideEl.hidden=!side&&!twice;if(twice)fileSideEl.querySelector('header').innerHTML='<div class="title"><b>'+esc(front.name)+'</b></div>';
for(const [d,at] of [[front,$('fileBody')],[side,fileSideEl.querySelector('.file-body')]]){if(!d)continue;if(d.el.parentNode!==at)at.append(d.el);const fresh=d.el.hidden||was[d===front?0:1]!==d;d.el.hidden=false;if(fresh){docPlace(d);if(d===front&&d.v)void docCheck(d)}if(fresh||d===front)fileHead(d)}
if(front?.ed?.ask){front.ed.ask=false;void saveEdit(false,front)}}
wsWatch(renderFiles);
/* An x on a tab, ⌃W, Close and Esc: text that is not saved is asked about first. */
hooks.on('tabClose',(sid,key)=>{const d=[...fileDocs.values()].find(x=>x.sid===sid&&wsKey('file',x.id)===key);if(d&&!leaveEditor(d))return false});
/* A line of a code file; of Markdown, the first block with that line's words. */
function docHit(d,el){if(!el)return;for(const x of d.el.querySelectorAll('.file-hit'))x.classList.remove('file-hit');el.classList.add('file-hit');const s=docScroller(d);d.line=0;d.want=null;if(!s)return;s.scrollTop+=el.getBoundingClientRect().top-s.getBoundingClientRect().top-s.clientHeight/3;d.scroll=s.scrollTop}
function docLine(d){if(!d.line)return;const l=d.el.querySelectorAll('.code-lines .cl');if(l.length)docHit(d,l[Math.min(d.line,l.length)-1]);else{const b=d.el.querySelector('.pv-full');if(b&&d.edit)void docTextLine(d,b,d.job)}}
async function docTextLine(d,box,job){const src=await fileApi('source',d.t.path).catch(()=>null);if(!src||job.off||!d.line)return;const lines=src.text.split('\n'),plain=s=>s.replace(/\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/[^\p{L}\p{N}]+/gu,'');let i=Math.min(d.line,lines.length)-1;while(i<lines.length-1&&!plain(lines[i]))i++;const want=plain(lines[i]).slice(0,40);if(!want)return;
docHit(d,[...box.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,tr,pre,blockquote')].reverse().find(e=>plain(e.textContent).includes(want)))}
/* Changed on the Mac: the files on screen are looked at every 3 s, and when their tab comes to the front. An editor without unsaved
   text takes the new text; one with unsaved text keeps it, and saving asks. Gone twice in a row = gone (an editor's save may take it away for a moment). */
async function docCheck(d){if(d.checking||d.t.url||document.hidden||!d.v&&!d.missing||!current)return;d.checking=true;try{const info=await pvApi('what=info&'+pvQ(d.t));d.gone=0;if(!fileDocs.has(d.sid+'|'+d.id)||info.v===d.v)return;
if(d.ed){const ed=d.ed;if(ed.saving)return;const src=await fileApi('source',ed.path);d.v=info.v;if(d.ed!==ed||src.hash===ed.hash||ed.ta.value!==ed.saved)return;const at=ed.ta.selectionStart;ed.ta.value=ed.saved=src.text;ed.hash=src.hash;ed.ta.setSelectionRange(at,at);docPlace(d);return}
if([...d.el.querySelectorAll('video,audio')].some(m=>!m.paused))return;const again=!d.missing;d.v=info.v;d.ready=docLoad(d,again)}catch(err){if(fileGone(err)&&!d.missing&&!d.ed&&++d.gone>1)docMissing(d)}finally{d.checking=false}}
setInterval(()=>{for(const d of [fileFront,fileSide])if(d)void docCheck(d)},3000);
/* Pinch: two fingers, a trackpad (Safari's gesture events, ctrl+wheel elsewhere) make pages wider, the point under the fingers stays. */
function docZoom(d,zoom,x,y){const s=docScroller(d);if(!s||!d.pages)return;zoom=Math.max(1,Math.min(5,zoom));const was=d.el.getBoundingClientRect(),fx=(x-was.left)/was.width,fy=(y-was.top)/was.height;d.zoom=zoom;d.el.style.width=zoom>1?zoom*100+'%':'';const now=d.el.getBoundingClientRect();s.scrollLeft+=now.left+fx*now.width-x;s.scrollTop+=now.top+fy*now.height-y;d.want=null;d.scroll=s.scrollTop;docSharp(d)}
/* Pages are asked at the width they had; zoomed in, or in a wider window, the ones on screen are asked again, sharper. */
let sharpTimer=0;function docSharp(d){clearTimeout(sharpTimer);sharpTimer=setTimeout(async()=>{if(d.pdf)return;/* it watches its own width */const s=docScroller(d),r=s?.getBoundingClientRect(),job=d.job;if(!s||!d.pages)return;const w=Math.min(1600,Math.round(pageWidth()*d.zoom));for(const img of d.el.querySelectorAll('.document-page img')){const b=img.getBoundingClientRect();if(b.bottom<r.top||b.top>r.bottom||img.naturalWidth>=w*.9||+img.dataset.w>=w)continue;img.dataset.w=w;const p=await pvApi(pvQ(d.t)+'&what=full&page='+img.alt.split(' ').pop()+'&width='+w).catch(()=>null);if(job.off)return;if(p?.image)img.src='data:image/jpeg;base64,'+p.image}},300)}
addEventListener('resize',()=>{if(fileFront)docSharp(fileFront)});
{let from=null;const two=e=>{const [a,b]=e.touches;return{gap:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2}},s=fileScroller;
s.addEventListener('touchstart',e=>{from=e.touches.length===2&&fileFront?.pages?{...two(e),zoom:fileFront.zoom}:null},{passive:true});
s.addEventListener('touchmove',e=>{if(!from||e.touches.length!==2||!fileFront)return;e.preventDefault();const n=two(e);docZoom(fileFront,from.zoom*n.gap/from.gap,n.x,n.y)},{passive:false});
s.addEventListener('touchend',()=>{from=null},{passive:true});let g=1;const ios=()=>navigator.maxTouchPoints>0;
s.addEventListener('gesturestart',e=>{if(!fileFront?.pages)return;e.preventDefault();g=fileFront.zoom},{passive:false});s.addEventListener('gesturechange',e=>{if(!fileFront?.pages)return;e.preventDefault();if(!ios())docZoom(fileFront,g*e.scale,e.clientX,e.clientY)},{passive:false});
s.addEventListener('wheel',e=>{if(!e.ctrlKey||!fileFront?.pages)return;e.preventDefault();docZoom(fileFront,fileFront.zoom*Math.exp(-e.deltaY/100),e.clientX,e.clientY)},{passive:false})}
renderFiles();
`;
