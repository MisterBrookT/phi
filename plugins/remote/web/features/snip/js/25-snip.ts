// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`const W=innerWidth,H=innerHeight,host=document.createElementNS('http://www.w3.org/1999/xhtml','div');host.className=document.body.className;const rs=getComputedStyle(document.documentElement),bs=getComputedStyle(document.body);host.setAttribute('style','width:'+W+'px;height:'+H+'px;overflow:hidden;font:'+bs.font+';color:'+bs.color+';background:'+bs.backgroundColor+';'+[...rs].filter(k=>k.startsWith('--')).map(k=>k+':'+rs.getPropertyValue(k)).join(';'));
const st=document.createElementNS('http://www.w3.org/1999/xhtml','style');st.textContent=css;host.append(st);for(const n of [...root.querySelector('body').childNodes])host.append(n);
for(const im of host.querySelectorAll('img,svg image,video,iframe,canvas'))if(!/^data:/.test(im.getAttribute('src')||''))im.remove();
const body=new XMLSerializer().serializeToString(host);
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'"><foreignObject width="100%" height="100%">'+body+'</foreignObject></svg>';
const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);await img.decode();
const d=devicePixelRatio||1,c=document.createElement('canvas');c.width=Math.round(r.w*d);c.height=Math.round(r.h*d);const g=c.getContext('2d');g.fillStyle=getComputedStyle(document.body).backgroundColor;g.fillRect(0,0,c.width,c.height);g.drawImage(img,r.x,r.y,r.w,r.h,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.9)}
function snipDescribe(r){const seen=new Set(),out=[];for(let y=r.y+4;y<r.y+r.h;y+=Math.max(8,r.h/6))for(let x=r.x+4;x<r.x+r.w;x+=Math.max(8,r.w/6)){let e=document.elementFromPoint(x,y);if(!e||seen.has(e))continue;seen.add(e);const cs=getComputedStyle(e),b=e.getBoundingClientRect();out.push((e.id?'#'+e.id:e.tagName.toLowerCase()+(e.classList.length?'.'+[...e.classList].join('.'):''))+' '+Math.round(b.width)+'×'+Math.round(b.height)+' font '+cs.fontSize+' "'+(e.textContent||'').trim().slice(0,40)+'"')}
return 'Snip '+Math.round(r.w)+'×'+Math.round(r.h)+' at '+Math.round(r.x)+','+Math.round(r.y)+' of '+innerWidth+'×'+innerHeight+' (scale '+(document.documentElement.dataset.scale||1)+'):\n'+out.slice(0,8).map(x=>'- '+x).join('\n')}
function snip(){if($('snipLayer'))return;const L=document.createElement('div');L.id='snipLayer';L.innerHTML='<div class="snip-box"></div><p class="snip-tip">Drag a box, Esc cancels</p>';document.body.append(L);const box=L.firstChild;let s=null;
const end=()=>{L.remove();removeEventListener('keydown',esc,true)},esc=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();end()}};addEventListener('keydown',esc,true);
L.onpointerdown=e=>{e.preventDefault();L.setPointerCapture(e.pointerId);s={x:e.clientX,y:e.clientY};box.style.cssText='left:'+s.x+'px;top:'+s.y+'px;width:0;height:0';L.querySelector('.snip-tip').hidden=true};
L.onpointermove=e=>{if(!s)return;const x=Math.min(s.x,e.clientX),y=Math.min(s.y,e.clientY);box.style.cssText='left:'+x+'px;top:'+y+'px;width:'+Math.abs(e.clientX-s.x)+'px;height:'+Math.abs(e.clientY-s.y)+'px'};
L.onpointerup=async e=>{if(!s)return;const r={x:Math.min(s.x,e.clientX),y:Math.min(s.y,e.clientY),w:Math.abs(e.clientX-s.x),h:Math.abs(e.clientY-s.y)};s=null;if(r.w<8||r.h<8)return end();L.style.visibility='hidden';
let url="";try{url=await snipRender(r)}catch{}end();
if(url&&selectedImages.length<MAX_IMAGES){const data=url.split(',')[1];addImage({mimeType:'image/jpeg',data,name:'snip.jpg',url});await refitImages();paintAttachments()}
/* brook 11-05: the text box keeps what he typed (plus the image's label, brook 12-12). */$('input').focus()}}
/* Its key (⌘⇧X by default) lives in the shortcuts list (features/settings/js/20b-shortcuts.ts). */
/* Accounts (Kaji's numbers): % left of the binding window (the tighter of 5 h and week) as a ring, its reset,
   and which account this session runs on. Moving a session applies from its next request; a running turn is not touched. */
let accountsData=null,accountsAt=0;
async function loadAccounts(force){if(!token||(!force&&Date.now()-accountsAt<60000))return;accountsAt=Date.now();try{accountsData=await api('/api/accounts');renderPiFooter();if(!$('sheet').hidden&&$('accountsRows'))$('accountsRows').innerHTML=accountRowsHtml()}catch{}}
// Provider marks reused from Kaji ProviderLogo.swift (OpenAI knot and Claude radial burst).
`;
