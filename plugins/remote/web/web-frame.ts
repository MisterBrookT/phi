// The frame an HTML preview runs in (brook 11-23: "one code path that works on any network"). Both the relay Worker and
// the hub serve this tiny shell at /phi-frame. The phone loads it in an iframe with sandbox="allow-scripts" (no
// allow-same-origin), then posts the bundled page (one self-contained HTML file from the Mac, every asset inlined) into
// it; the shell writes it over itself. Its own CSP stays with the document: no network at all (only data:/blob:), so the
// page can run its modules and WebGL but can neither read the phi token / localStorage (opaque origin) nor call anything.
//
// Before the page is written, the shell gives its window what the sandbox takes away (brook 2026-12-30). document.open() keeps
// the window and drops its listeners, so all of this is set up after it and before the page's first script:
// - storage: localStorage and sessionStorage throw at an opaque origin. Stand-ins; the parent keeps localStorage per file.
// - saves: the sandbox has no downloads. The bytes behind a clicked <a download> go to the parent, which offers a Save bar.
// - asks: Safari shows no prompt() or confirm() for a frame of another origin. The question is asked in the page; the handler
//   ends there, and after the answer the same click runs again and gets it.
// - pics: a big page comes without its large pictures (preview/kinds/web-pics.ts), each src ending in #phi=N. The ones within a
//   screen of the view are asked from the parent and shown as blob: URLs, the others give their memory back. The page reads the
//   src it set. Only <img> in the page: a canvas or a CSS background drawn from such a string stays empty.
const webFrameScript = String.raw`(function(){
var up=parent,mb=1048576,mkUrl=URL.createObjectURL,rmUrl=URL.revokeObjectURL,ph=/^data:image\/svg\+xml;base64,[A-Za-z0-9+\/=]*#phi=(\d+)$/;
function tell(m,t){up.postMessage(m,'*',t||[])}
function storage(entries,changed){
  var m=new Map(entries),room=262144,size=function(k,v){return 2*(k.length+v.length)};
  var api={
    getItem:function(k){k=String(k);return m.has(k)?m.get(k):null},
    setItem:function(k,v){k=String(k);v=String(v);var n=size(k,v);m.forEach(function(x,y){if(y!==k)n+=size(y,x)});if(n>room)throw new DOMException('The quota has been exceeded.','QuotaExceededError');m.set(k,v);changed(k,v)},
    removeItem:function(k){k=String(k);if(m.delete(k))changed(k,null)},
    clear:function(){Array.from(m.keys()).forEach(api.removeItem)},
    key:function(i){var k=Array.from(m.keys())[i>>>0];return k===undefined?null:k}
  };
  return new Proxy({},{
    get:function(t,k){return k==='length'?m.size:Object.prototype.hasOwnProperty.call(api,k)?api[k]:m.has(k)?m.get(k):t[k]},
    set:function(t,k,v){api.setItem(k,v);return true},
    has:function(t,k){return m.has(k)||k==='length'||k in api},
    deleteProperty:function(t,k){api.removeItem(k);return true},
    ownKeys:function(){return Array.from(m.keys())},
    getOwnPropertyDescriptor:function(t,k){return m.has(k)?{value:m.get(k),writable:true,enumerable:true,configurable:true}:undefined}
  });
}
function stores(kept){
  var dirty=new Map(),give=function(name,s){Object.defineProperty(window,name,{configurable:true,enumerable:true,get:function(){return s}})};
  give('sessionStorage',storage([],function(){}));
  give('localStorage',storage(kept,function(k,v){if(!dirty.size)queueMicrotask(function(){tell({phiStore:Array.from(dirty)});dirty.clear()});dirty.set(k,v)}));
}
function saves(){
  var blobs=new Map(),proto=HTMLAnchorElement.prototype;
  URL.createObjectURL=function(b){var u=mkUrl.call(URL,b);if(b instanceof Blob)blobs.set(u,b);return u};
  URL.revokeObjectURL=function(u){blobs.delete(u);rmUrl.call(URL,u)};
  function offer(a,e){
    var href=a.href,name=a.download,b=blobs.get(href),n=ph.exec(href);
    if(e.defaultPrevented||!b&&!/^data:/i.test(href))return;
    e.preventDefault();
    if(n)return tell({phiSave:{name:name,pic:+n[1]}});
    Promise.resolve(b||fetch(href).then(function(r){return r.blob()})).then(function(b){
      if(b.size>50*mb)return tell({phiSave:{name:name,large:true}});
      return b.arrayBuffer().then(function(buf){tell({phiSave:{name:name,type:b.type,buf:buf}},[buf])});
    });
  }
  addEventListener('click',function(e){var a=e.composedPath().find(function(x){return x instanceof HTMLAnchorElement&&x.hasAttribute('download')});if(a)offer(a,e)});
  /* A click on a link that is not in the page never reaches the window. */
  ['click','dispatchEvent'].forEach(function(name){var was=proto[name];proto[name]=function(e){
    if(this.isConnected||!this.hasAttribute('download'))return was.apply(this,arguments);
    var a=this,on=function(e){offer(a,e)};a.addEventListener('click',on);try{return was.apply(a,arguments)}finally{a.removeEventListener('click',on)}
  }});
}
function asks(){
  var tap=null,answers=null;
  addEventListener('click',function(e){var t=tap={el:e.composedPath()[0]};setTimeout(function(){if(tap===t)tap=null})},true);
  ['prompt','confirm'].forEach(function(kind){var was=window[kind];window[kind]=function(text,def){
    if(answers&&answers.length)return answers.shift();
    var at=performance.now(),r=was.apply(window,arguments),t=tap;
    if(r||r===''||performance.now()-at>100||!t||!t.el.click)return r;
    ask(kind,String(text===undefined?'':text),String(def===undefined?'':def),function(answer){t.had=(t.had||[]).concat([answer]);again(t)});
    throw new Error('Waiting for the answer to '+kind+'()');
  }});
  function again(t){answers=t.had.slice();try{t.el.click();if(tap)tap.had=t.had}finally{answers=null}}
}
function ask(kind,text,def,done){
  var host=document.createElement('div'),root=host.attachShadow({mode:'open'});
  root.innerHTML='<style>dialog{font:16px/1.4 -apple-system,system-ui,sans-serif;border:1px solid #bbb;border-radius:12px;padding:16px;width:min(320px,80vw);box-sizing:border-box;color:#111;background:#fff}label{display:block;white-space:pre-wrap;overflow-wrap:anywhere}input{font:inherit;width:100%;box-sizing:border-box;margin-top:10px;padding:8px}div{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}button{font:inherit;min-height:44px;padding:0 16px;border:1px solid #bbb;border-radius:8px;background:#fff;color:#111}</style><dialog><label><span></span><input></label><div><button type="button">Cancel</button><button type="button">OK</button></div></dialog>';
  var d=root.querySelector('dialog'),input=root.querySelector('input'),b=root.querySelectorAll('button');
  root.querySelector('span').textContent=text;input.value=def;if(kind==='confirm')input.remove();
  function end(answer){d.close();host.remove();done(answer)}
  b[0].onclick=function(){end(kind==='prompt'?null:false)};d.oncancel=function(e){e.preventDefault();b[0].onclick()};
  b[1].onclick=function(){end(kind==='prompt'?input.value:true)};
  /* The sandbox has no forms, so no submit either. */
  input.onkeydown=function(e){if(e.key==='Enter'&&!e.isComposing){e.preventDefault();b[1].onclick()}};
  document.documentElement.append(host);d.showModal();
}
function pics(){
  var P=HTMLImageElement.prototype,D=Object.getOwnPropertyDescriptor(P,'src'),getA=Element.prototype.getAttribute,setA=Element.prototype.setAttribute;
  var all=new Map(),mine=new Map(),state=new WeakMap(),want=new Set(),idle=new Set(),busy=0;
  function write(i,s,url){s.now=url;setA.call(i,'src',url)}
  function blank(i,s){return i.naturalWidth?'data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="'+i.naturalWidth+'" height="'+i.naturalHeight+'"/>')+'#phi='+s.p.n:s.src}
  /* Pictures no place shows now are kept a little (24 MB): a page that draws itself again gets them at once. */
  function rest(p){if(p.url&&!p.on.size){idle.delete(p);idle.add(p)}var n=0;idle.forEach(function(x){n+=x.size});idle.forEach(function(x){if(n>24*mb){n-=x.size;rmUrl.call(URL,x.url);x.url='';idle.delete(x)}})}
  function show(i,s){var p=s.p;p.on.add(i);idle.delete(p);if(s.now!==p.url)write(i,s,p.url)}
  function leave(i,s){eye.unobserve(i);state.delete(i);s.p.near.delete(i);s.p.on.delete(i);rest(s.p)}
  function take(i){
    var raw=getA.call(i,'src')||'',s=state.get(i),m=ph.exec(raw),n=m?+m[1]:mine.has(raw)?mine.get(raw):-1;
    if(s){if(raw===s.now)return;leave(i,s)}
    if(n<0)return;
    var p=all.get(n);if(!p)all.set(n,p={n:n,src:raw,url:'',size:0,on:new Set(),near:new Set(),asked:false,tries:0});
    s={p:p,src:m?raw:p.src,now:raw};state.set(i,s);
    /* A copy (innerHTML, cloneNode) of a place that showed the picture. */
    if(!m)write(i,s,p.src);
    eye.observe(i);
  }
  function gone(i){var s=state.get(i);if(!s||i.isConnected)return;leave(i,s);setA.call(i,'src',s.src)}
  var eye=new IntersectionObserver(function(es){es.forEach(function(e){
    var i=e.target,s=state.get(i);if(!s)return;var p=s.p;
    if(e.isIntersecting){p.near.add(i);p.tries=0;if(p.url)show(i,s);else want.add(p)}
    else{p.near.delete(i);if(s.now===p.url&&p.url){write(i,s,blank(i,s));p.on.delete(i);rest(p)}}
  });pump()},{root:document,rootMargin:'100% 0px'});
  /* Three at a time, the one nearest to the middle of the view first. */
  function far(p){var d=Infinity;p.near.forEach(function(i){var r=i.getBoundingClientRect();d=Math.min(d,Math.max(0,r.top-innerHeight/2,innerHeight/2-r.bottom))});return d}
  function pump(){
    want.forEach(function(p){if(!p.near.size||p.url)want.delete(p)});
    while(busy<3){var best=null,at=Infinity;want.forEach(function(p){if(p.asked)return;var d=far(p);if(!best||d<at){best=p;at=d}});if(!best)return;best.asked=true;busy++;tell({phiPic:best.n})}
  }
  addEventListener('message',function(e){
    var m=e.source===up&&e.data&&e.data.phiPicture;if(!m)return;e.stopImmediatePropagation();
    var p=all.get(m.n);if(!p||!p.asked||p.wait)return;busy--;
    if(m.buf){p.asked=false;want.delete(p);p.size=m.buf.byteLength;p.url=mkUrl.call(URL,new Blob([m.buf],{type:m.mime}));mine.set(p.url,p.n);p.near.forEach(function(i){show(i,state.get(i))});rest(p)}
    else if(++p.tries<5){p.wait=true;setTimeout(function(){p.wait=p.asked=false;pump()},1000*p.tries)}
    else{p.asked=false;want.delete(p)}
    pump();
  });
  Object.defineProperty(P,'src',{configurable:true,enumerable:true,get:function(){var s=state.get(this);return s?s.src:D.get.call(this)},set:D.set});
  P.getAttribute=function(k){var s=String(k).toLowerCase()==='src'&&state.get(this);return s?s.src:getA.call(this,k)};
  function each(n,f){if(n.nodeType!==1)return;if(n instanceof HTMLImageElement)f(n);else n.querySelectorAll('img').forEach(f)}
  new MutationObserver(function(rs){rs.forEach(function(r){
    if(r.type==='attributes'){if(r.target instanceof HTMLImageElement&&r.target.isConnected)take(r.target);return}
    r.removedNodes.forEach(function(n){each(n,gone)});r.addedNodes.forEach(function(n){each(n,function(i){if(i.isConnected)take(i)})});
  })}).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});
}
addEventListener('message',function first(e){
  var m=e.data;if(e.source!==up||!m||typeof m.phiPage!=='string')return;
  removeEventListener('message',first);document.open();
  stores(Array.isArray(m.phiKept)?m.phiKept:[]);saves();asks();if(m.phiPics)pics();
  document.write(m.phiPage);document.close();
});
tell({phiFrameReady:1});
})()`;
export const webFrameHtml = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#fff"><script>${webFrameScript}</script>`;
export const webFrameCsp = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'unsafe-inline' blob: data:; img-src blob: data:; font-src blob: data:; media-src blob: data:; connect-src blob: data:; worker-src blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts allow-modals allow-pointer-lock allow-popups";
export const webFrameHeaders: Record<string, string> = {
  "content-type": "text/html; charset=utf-8", "content-security-policy": webFrameCsp, "cache-control": "no-store",
  "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
};
