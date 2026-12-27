// Phone page script, verbatim, in page order.
// brook 12-08 ("links open as a tab next to the chat"): a tap on an http(s) link opens it as a web tab in the focused pane's
// tab bar, beside Chat (ws.open('web', url, title); 36c-tabs draws it as an iframe). A tap with any modifier is the browser's.
// A site that refuses framing (the Mac checks X-Frame-Options / frame-ancestors), or an http page on the https page, opens in
// a new browser tab instead of a blank tab; a PDF opens in the viewer. Mac-local dev links (localhost, LAN IP) map to the relay
// pin proxy or the Mac's tailnet name / public preview (mapTailnet) and frame inside the tab.
import { webAddress, webHostLike, webMacAddress, webShown } from "../address.ts";
export default String.raw`let tailnetWeb=null;function loadTailnet(){pageApi('getWebMap').then(w=>{tailnetWeb=w&&(w.host||w.previews&&Object.keys(w.previews).length)?w:null}).catch(()=>{})}setTimeout(loadTailnet,500);setInterval(loadTailnet,300000);
/* A Mac-local link (localhost, 127.0.0.1, the Mac's LAN IP). Two ways to show it on this device, no setup (brook 11-02):
   the Mac's tailnet https name when Tailscale Serve proxies that port (tried silently first), else its public preview (same path). */
function localPort(url){const w=tailnetWeb;/* On the Mac itself, local links stay as written. */if(!w||/^(localhost|127\.0\.0\.1)$/.test(location.hostname))return null;let u;try{u=new URL(url)}catch{return null}if(u.protocol!=='http:'||!(w.local||[]).includes(u.hostname))return null;return u}
function tailnetUrl(url){const u=localPort(url),w=tailnetWeb;return u&&w.host&&(w.ports||[]).includes(Number(u.port))?'https://'+w.host+':'+u.port+u.pathname+u.search+u.hash:''}
function previewUrl(url){const u=localPort(url),p=u&&tailnetWeb.previews?.[u.port];if(!p)return '';const b=new URL(p),q=new URLSearchParams(b.search);for(const[k,v]of u.searchParams)q.set(k,v);return b.origin+u.pathname+'?'+q+u.hash}
/* Through the relay a Mac-local page (localhost:<port>) loads via /pin/<port>/: the service worker asks this page, which asks the Mac over the encrypted link (brook 11-05). Works with no Tailscale. */
/* Every Mac-local link maps to the relay pin proxy on a paired device, even before the service worker controls the page (brook 11-09: a fresh load opened raw localhost in Safari); openWebTab waits for the worker. */function pinUrl(url){if(!paired||!navigator.serviceWorker)return '';let u;try{u=new URL(url)}catch{return ''}return u.protocol==='http:'&&/^(localhost|127\.0\.0\.1)$/.test(u.hostname)&&u.port?location.origin+'/pin/'+u.port+u.pathname+u.search+u.hash:''}
navigator.serviceWorker?.addEventListener('message',e=>{const q=e.data?.phiPin;if(!q||!e.ports[0])return;pageApi('postPinProxy',[],'',{body:JSON.stringify(q)}).then(r=>e.ports[0].postMessage(r),err=>e.ports[0].postMessage({status:err.status||502,error:err.message||'Mac did not answer'}))});
if(paired)navigator.serviceWorker?.register('/sw.js').catch(()=>null);
function mapTailnet(url){return pinUrl(url)||tailnetUrl(url)||previewUrl(url)||url}
/* The pane needs the worker to carry /pin/: wait for it to take control. */
async function pinReady(){const sw=navigator.serviceWorker;if(!sw)return false;if(!sw.controller)await Promise.race([new Promise(r=>sw.addEventListener('controllerchange',r,{once:true})),new Promise(r=>setTimeout(r,10000))]);return !!sw.controller}
/* Does a server on this Mac port answer? '' when it does. gone: the hub opens only ports a session posted in the last day (hub/pin-proxy.ts
   sessionPorts) or Phi opened itself; typing a port opens none. 11-09: python http.server answers HEAD with 501, so any answer counts;
   only the proxy's own 502 (or no answer) means nothing listens. */
async function macPort(port){return pageApi('postPinProxy',[],'',{body:JSON.stringify({port:Number(port),path:'/',method:'HEAD'})}).then(()=>'',e=>e.status===403?'gone':e.status&&e.status!==502?'':'dead')}
/* brook 12-27: the browser tab. One document per open tab (as fileDocs, 36g), by session and address: its toolbar, its frame, its note.
   It stays in the page while another tab is in front, so nothing loads again; the 4 shown last keep their frame. */
Object.assign(LUCIDE,{'arrow-left':'<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>','arrow-right':'<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>','rotate-cw':'<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>'});
${[webMacAddress, webHostLike, webAddress].map(String).join("\n")}
const webText=${String(webShown)};const webAddr=url=>webText(url,location.origin);
const webHost=u=>{try{return new URL(u).host.replace(/^www\./,'')}catch{return u}};
/* iPadOS calls itself a Mac; a Mac has no touch points. */const webApple=/iPad|iPhone/.test(navigator.userAgent)||/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1;
const webOutText=webApple&&!/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent)?'Open in Safari':'Open in browser',webOutside=webOutText.slice(8).replace(/^browser/,'your browser');
/* The Mac port of an address: through the relay (/pin/<port>/), or this Mac's own localhost. */
const webPin=url=>url.startsWith(location.origin+'/pin/')?url.slice(location.origin.length+5).split('/')[0]:'';
/* A Mac page at an address of its own (web/port-page.ts), when the relay has them; '' when not, or the Mac is older: then /pin/.
   It holds the ticket, so it goes into the frame's src and a new browser tab, nowhere else: the tab keeps its /pin/ address, shown as localhost. */
const webOwn=url=>paired&&webPin(url)&&globalThis.phiPortAddress?phiPortAddress('http://localhost:'+url.slice(location.origin.length+5)).catch(e=>{if(e.status===404)return '';throw e}):Promise.resolve('');
/* The ticket's part of such an address: the same one means the frame can go on. */const webKey=own=>own.replace(/&to=.*/,'');
const webLocal=url=>webPin(url)?'':/^http:\/\/(?:localhost|127\.0\.0\.1):(\d+)/i.exec(url)?.[1]||'';
const webDocs=new Map(),webChecks=new Map();
const webSame=(a,b)=>{try{return new URL(a).href===new URL(b).href}catch{return a===b}};
/* The saved tab of an address in either pane, and its pane's store. */
function webTabOf(sid,url){for(const sk of [wsSk(sid),sid,'b:'+sid]){if(sk!==sid&&!(wsState.split&&wsState.split.b===sid))continue;const t=(wsState.tabs[sk]||[]).find(t=>t.kind==='web'&&(webSame(t.id,url)||t.at&&webSame(t.at,url)));if(t)return{t,sk}}return null}
const webDocTab=d=>{for(const sk of [d.sid,'b:'+d.sid]){const t=(wsState.tabs[sk]||[]).find(t=>t.kind==='web'&&t.id===d.id);if(t)return t}return{}};
/* The same address never opens twice: its tab comes to the front, at that address. */
function webFront(sid,url,keep){const had=webTabOf(sid,url);if(!had)return null;const sp=wsState.split;if(sp&&had.sk!==wsSk(sid))wsFocusPane(sp.focus==='a'?'b':'a');const key=wsKey('web',had.t.id);if(keep)ws.keep(key,sid);ws.focus(key);const d=webDocs.get(sid+'|'+had.t.id);if(d&&(d.note||!webSame(webAt(d),url)))void webLoad(d,{url});return d}
/* A new browser tab. True when it opened. The Mac app always hands it to the default browser and tells the page nothing. */
function webAway(url){const w=newTab(url,'_blank');if(w)try{w.opener=null}catch{}return !!w||document.documentElement.classList.contains('is-mac-app')}
const webRefused=(url,opened)=>({head:webHost(url)+(/^http:/i.test(url)&&location.protocol==='https:'?' has no https, so it cannot show inside Phi.':' does not allow being shown inside Phi.'),text:opened?'It opened in '+webOutside+'.':'',out:true});
const webCheck=url=>api(pagePath('getFrameCheck')+'?url='+encodeURIComponent(url)).catch(()=>null);
const webIsPdf=(check,url)=>check?.pdf||/^https?:\/\/([\w-]+\.)*(arxiv\.org\/(abs|pdf)\/|ssrn\.com\/)/i.test(url)||/\.pdf([?#]|$)/i.test(url);
/* A tapped link. o.keep: a double tap, its tab stays; one tap uses the preview tab again (ws.open). */
async function openWebTab(url,title,o={}){const sid=current?.id,orig=url;url=mapTailnet(url);title=String(title||'').trim().slice(0,60);if(!title||/^https?:\/\//i.test(title))title=webAddr(orig).split('/')[0];if(!sid)return false;
const show=()=>{ws.open('web',url,title,!o.keep);o.at=performance.now();const d=webDocs.get(sid+'|'+url);if(d&&o.tap){d.el.classList.add('web-new');setTimeout(()=>d.el.classList.remove('web-new'),450)}return d};
const had=webFront(sid,url,o.keep);if(had){o.at=performance.now();await had.ready;return !had.note}
if(webPin(url)||webLocal(url)){const d=show();await d?.ready;return !!d&&!d.note}
if(location.protocol==='https:'&&/^http:\/\//i.test(url)){if(!webAway(url))show();return false}
const check=await webCheck(url);if(current?.id!==sid)return false;
if(webIsPdf(check,url)){void openLink(url,title);return false}
if(check?.ok===false){if(webAway(url))composerStatus(webRefused(url,true).head+' It opened in '+webOutside+'.');else{webChecks.set(url,check);show()}return false}
webChecks.set(url,check);show();if(tailnetWeb?.host&&new URL(url).hostname===tailnetWeb.host)void probeTailnet(url,orig,title);return true}
/* Not on the tailnet here: switch the tab to the public preview, silently. */
async function probeTailnet(url,orig,title){const ok=await Promise.race([fetch(url,{mode:'no-cors',cache:'no-store'}).then(()=>true,()=>false),new Promise(r=>setTimeout(()=>r(false),2500))]);if(ok)return;const pv=previewUrl(orig);if(!pv)return;ws.open('web',pv,title,true,wsKey('web',url))}
/* The document of a tab, made when its tab is first on screen. id '' is the empty tab. */
function webDoc(sid,tab){const key=sid+'|'+tab.id;let d=webDocs.get(key);if(d)return d;const el=document.createElement('div');el.className='web-doc';const b=(k,icon,label)=>'<button type="button" class="web-btn" data-web="'+k+'" aria-label="'+label+'" title="'+label+'">'+lucideSvg(icon,16)+'</button>';
el.innerHTML='<header class="web-bar">'+b('back','arrow-left','Back')+b('forward','arrow-right','Forward')+b('reload','rotate-cw','Reload')+'<form><input type="text" inputmode="url" enterkeyhint="go" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Address" placeholder="Address, or a port of the Mac"></form><a class="web-out" target="_blank" rel="noopener" aria-label="'+webOutText+'" title="'+webOutText+'"><span>'+webOutText+'</span>'+lucideSvg('square-arrow-out-up-right',16)+'</a></header><p class="web-say" role="status" hidden></p><div class="web-body" hidden></div>';
d={sid,id:tab.id,el,input:el.querySelector('input'),frame:null,note:null,say:'',own:'',busy:false,moved:false,job:null,trail:[],pos:-1,step:undefined,ready:Promise.resolve(),used:0};webDocs.set(key,d);
el.querySelector('form').onsubmit=e=>{e.preventDefault();webGo(d,d.input.value)};
d.input.onfocus=()=>d.input.select();d.input.onblur=()=>webBar(d);
d.input.onkeydown=e=>{if(e.key!=='Escape')return;e.preventDefault();e.stopPropagation();d.say='';d.input.value='';d.input.blur()};
el.addEventListener('click',e=>{const k=e.target.closest('[data-web]')?.dataset.web,go=e.target.closest('[data-web-go]');if(go)webMove(d,mapTailnet(go.dataset.webGo),go.dataset.title);else if(k==='reload')void webLoad(d,{again:true});else if(k)webGoBy(d,k==='back'?-1:1)});
el.querySelector('.web-out').onclick=e=>{if(!d.own)return;e.preventDefault();void webOutOwn(d)};
return d}
/* The new tab opens inside the tap (Safari blocks one opened later), and goes to a fresh address once the Mac gave it. */
async function webOutOwn(d){const url=webAt(d),w=newTab('','_blank'),say=t=>{d.say=t;webBar(d)};if(!w)return say('The browser did not open a new tab.');w.opener=null;
try{const own=await webOwn(url);w.location.replace(own||url)}catch(e){w.close();say(webAddr(url).split('/')[0]+' did not open: '+(e.message||e)+'.')}}
const webAt=d=>webDocTab(d).at||d.id;
/* What Phi knows of the page inside a tab: its address, its title, step (its place in the frame's history; undefined before Safari 26.2) and
   how to move it. null: nothing. The one place that looks into a frame; only a page on our own address tells, and a Mac page at its own
   says so itself (d.told, checked by phiPortFrame). */
function webInside(d){try{if(!webPin(d.id)||!d.frame)return null;
if(d.own){const p=d.told,go=how=>to=>{/* until it answers, nothing is known: asked again, it gets a new frame */d.told=null;d.go(how,to&&to.slice(webBase(to).length))};return p&&{url:webBase(webAt(d))+p.path,title:p.title.trim(),step:p.step,load:go('assign'),swap:go('replace'),reload:go('reload'),onLink(){}}}
const w=d.frame.contentWindow,url=w.location.href;if(!/^http/.test(url))return null;
return{url,title:w.document.title.trim(),step:w.navigation?.currentEntry?.index,load:to=>w.location.assign(to),swap:to=>w.location.replace(to),reload:()=>w.location.reload(),onLink:f=>w.document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(a)f(a)},true)}}catch{return null}}
/* Back and forward walk the addresses seen in this frame (d.trail, d.pos). The frame's own history cannot do it: WebKit refuses navigation.back()
   in a sandboxed frame, and history.back() takes Phi itself away once the frame is at its first page. Another site tells no address, so there
   both are left out. */
const webBase=url=>location.origin+'/pin/'+webPin(url);
function webSeen(d,page){const l=d.trail,was=d.step;d.step=page.step;if(l[d.pos]===page.url)return;
if(page.step<was){const at=l.lastIndexOf(page.url,d.pos-1);if(at>=0&&d.pos){d.pos=at;return}}/* the browser's own back */
if(!l.length||page.step===undefined||page.step!==was)d.pos++;l.splice(d.pos,l.length,page.url);if(l.length>200){l.shift();d.pos--}}
function webGoBy(d,by){const page=webInside(d),at=d.pos+(d.own&&d.moved&&by<0?0:by),to=d.trail[at];if(!to)return;
/* Another port, or nothing in the frame that can move: a new frame. */if(!page||webPin(to)!==webPin(webAt(d))){if(d.own||d.note){d.pos=at;webTo(d,to)}return}d.pos=at;d.busy=to.split('#')[0]!==page.url.split('#')[0];webBar(d);page.swap(to)}
/* The tab goes on at another address. */
function webTo(d,url){webDocTab(d).at=url;d.told=null;wsSave();void webLoad(d,{url})}
/* A link in the page to another port. The browser proves to Phi at most that he tapped in the frame, not what: so nothing is asked of the Mac
   and nothing opens until he taps this line. It changes once a second at most (phiPortFrame), and a tap right after a change does not count. */
function webAsk(d,{port,path}){const now=Date.now(),url=location.origin+'/pin/'+port+path;let a=d.el.querySelector('.web-ask');if(a?.href===url)return;webAskEnd(d);
a=document.createElement('a');a.className='web-link web-ask';a.style.cssText='flex:none;max-width:calc(100% - 72px);margin:4px auto 8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';a.href=url;a.textContent='Open '+webAddr(url);
a.onclick=e=>{e.preventDefault();if(Date.now()-now<500)return;d.trail.splice(d.pos+1,d.trail.length,url);d.pos++;webTo(d,url)};d.el.querySelector('.web-say').after(a)}
const webAskEnd=d=>d.el.querySelector('.web-ask')?.remove();
function webBar(d){const page=webInside(d)||webPin(d.id)&&d.trail.length,q=k=>d.el.querySelector('[data-web="'+k+'"]'),url=webAt(d),out=d.el.querySelector('.web-out');
q('back').hidden=q('forward').hidden=!page;q('back').disabled=!(d.pos>0||d.own&&d.moved&&d.trail.length);q('forward').disabled=!d.trail[d.pos+1];
q('reload').hidden=!d.id;/* a note has its own way out, or none works */out.hidden=!d.id||!!d.note;q('reload').classList.toggle('web-busy',d.busy);q('reload').setAttribute('aria-label',d.busy?'Loading':'Reload');d.el.setAttribute('aria-busy',String(d.busy));
if(d.id)out.href=url;if(document.activeElement!==d.input&&!d.say)d.input.value=d.id?webAddr(url):'';
/* He went on inside another site: the address is the one opened, and it says so. */d.input.classList.toggle('web-old',d.moved);d.input.title=d.moved?'Opened here. This site does not tell Phi where you went in it.':'';
const s=d.el.querySelector('.web-say');s.hidden=!d.say;if(s.textContent!==d.say)s.textContent=d.say}
/* Load the tab's address: the Mac is asked first, so a page that cannot show says why. tap: it was typed or tapped just now. */
function webLoad(d,o={}){return d.ready=webLoadNow(d,o)}
async function webLoadNow(d,{url=webAt(d),tap=false,again=false}={}){const job=d.job={};d.note=null;d.say='';d.busy=true;d.moved=false;webAskEnd(d);webBar(d);
let note=null,line='',own='';const port=webPin(url)||webLocal(url);
if(port){/* Both at once: without such addresses nothing waits longer than before. */const is=webMacNote(d,url,port);let bad;own=await webOwn(url).catch(e=>{bad=e;return ''});
if(!own)note=await is||(bad?{head:'The Mac did not answer.',text:'Reload this tab in a moment.'}:null)}
else if(location.protocol==='https:'&&/^http:/i.test(url))note=webRefused(url,tap&&webAway(url));
else{const check=webChecks.get(url)||await webCheck(url);webChecks.delete(url);if(d.job!==job)return;
if(tap&&webIsPdf(check,url)){ws.close(wsKey('web',d.id));void openLink(url,webHost(url));return}
if(check?.ok===false)note=webRefused(url,tap&&webAway(url));
else if(/could not check/.test(check?.reason||''))line='The Mac could not reach '+webHost(url)+', so it may stay blank.'}
if(d.job!==job)return;d.say=line;if(note)webNote(d,note,url);else{d.note=null;d.el.querySelector('.web-body').hidden=true;webFrame(d,url,job,again,own);webBar(d)}}
/* Words in place of the page. */
function webNote(d,note,url=webAt(d)){d.note=note;const body=d.el.querySelector('.web-body');body.hidden=false;body.innerHTML='<div class="web-note"><b>'+esc(note.head)+'</b>'+(note.text?'<p>'+esc(note.text)+'</p>':'')+(note.out?'<a class="web-link" target="_blank" rel="noopener" href="'+esc(url)+'">'+webOutText+'</a>':'')+'</div>';
d.busy=false;d.frame?.remove();d.frame=null;if(!d.own){d.trail=[];d.pos=-1}d.own='';webBar(d)}
/* The ticket of a page at its own address is over. whole: the frame shows only that. Otherwise the page is still there: it stays when
   the Mac gives the same address (it was away) or none. Twice in ten seconds is a fault. */
async function webEnded(d,f,whole){if(d.frame!==f)return;if(Date.now()-(d.renewed||0)<10000){if(whole)webNote(d,{head:webAddr(webAt(d)).split('/')[0]+' did not open: its link ended.',text:'Reload this tab to try again.'});return}
d.renewed=Date.now();if(whole)d.told=null;else{const had=d.own,now=await webOwn(webAt(d)).catch(e=>e.status===403);if(d.frame!==f||d.own!==had||!now||now!==true&&webKey(now)===webKey(had))return}void webLoad(d)}
async function webMacNote(d,url,port){const typed=!!webDocTab(d).typed,mac=!webPin(url);
if(mac&&(paired||!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)))return{head:'Not open yet',text:'This device is not connected through the relay, so it cannot reach localhost:'+port+' on the Mac.'};
if(!mac&&!await pinReady())return{head:'Phi is still starting up',text:'Reload this tab in a moment.'};
const is=await macPort(port);
if(is==='gone'&&typed)return{head:'Not open yet',text:'No session posted localhost:'+port+' in the last day. Ask Pi for its link, and it opens here.'};
/* On the Mac itself the browser reaches a tapped link's port without the hub. */if(is==='gone'&&!mac)return{head:'This link expired: a session posted localhost:'+port+' more than a day ago.',text:'Ask it for the link again.'};
return is==='dead'?{head:'Nothing is running on the Mac at localhost:'+port+'.',text:'Start it there, then reload.'}:null}
function webFrame(d,url,job,again,own){const page=webPin(url)&&webKey(own)===webKey(d.own)?webInside(d):null;d.own=own;
const slow=setTimeout(()=>{if(d.job===job&&d.busy){d.say='No answer from '+webAddr(url)+' yet.';webBar(d)}},15000);
d.done=()=>{clearTimeout(slow);d.busy=false;if(/^No answer/.test(d.say))d.say=''};
/* Inside our own address the same frame goes on, so back works; another site gets a new frame, which adds no step to the page's history. */
if(page){if(again)page.reload();else page.load(url);return}
d.frame?.remove();if(!own){d.trail=[];d.pos=-1}d.step=undefined;d.told=null;const f=d.frame=document.createElement('iframe');f.className='ws-web';f.title=webDocTab(d).title||webHost(url);f.referrerPolicy='no-referrer-when-downgrade';
let loads=0,heard=0;const mine=g=>x=>{if(d.frame===f)g(x)};
if(own){f.allow='clipboard-write; fullscreen';d.go=phiPortFrame(f,{ended:whole=>void webEnded(d,f,whole),page:mine(()=>{d.told=null}),at:mine(p=>{heard=Date.now();d.told=p;d.moved=false}),link:mine(p=>webAsk(d,p))}).go}
else f.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads');
f.onload=()=>{if(d.frame!==f)return;d.done();
/* A page of ours speaks when it has loaded, a moment before or after this event. Silence: a picture, or another site. */
if(own&&heard){const at=Date.now()-300;setTimeout(()=>{if(d.frame===f&&heard<at){d.told=null;d.moved=true;webBar(d)}},1000)}
if(webPin(d.id))webFollow(d,true);else if(loads++)d.moved=true;webBar(d)};f.src=own||url;d.el.append(f)}
/* A page on our own address: the tab follows where he goes in it, and its title. Its links stay on its port. */
function webFollow(d,loaded){const page=webInside(d);if(!page)return;
const port=webPin(webAt(d)),own=u=>{const x=new URL(u);return x.origin===location.origin&&!x.pathname.startsWith('/pin/')?location.origin+'/pin/'+port+x.pathname+x.search+x.hash:''};
if(own(page.url)){page.swap(own(page.url));return}webSeen(d,page);
if(loaded)page.onLink(a=>{const to=/^http/.test(a.href)&&(own(a.href)||pinUrl(a.href));if(to)a.href=to});
const t=webDocTab(d),title=page.title.slice(0,60)||t.title;if(t.id===undefined||(t.at||t.id)===page.url&&t.title===title)return;t.at=page.url;t.title=title;wsSave();renderTabs();webBar(d)}
setInterval(()=>{if(document.hidden||$('wsPane').hidden)return;for(const d of webDocs.values())if(!d.el.hidden&&webPin(d.id)&&d.frame&&!d.busy){webFollow(d);webBar(d)}},500);
/* What he typed: his tab goes there and stays. */
function webGo(d,text){const a=webAddress(text);if(a.say){d.say=a.say;webBar(d);d.input.focus();return}d.say='';d.input.blur();webMove(d,mapTailnet(a.url),'',true)}
function webMove(d,url,title,typed){const old=wsKey('web',d.id),had=webTabOf(d.sid,url);
if(had&&had.t.id!==d.id){if(!d.id)ws.close(old);webFront(d.sid,url,true);return}
if(d.id!==url){webDocs.delete(d.sid+'|'+d.id);d.id=url;webDocs.set(d.sid+'|'+url,d);d.moving=true;ws.open('web',url,title||webAddr(url).split('/')[0],false,old);d.moving=false}
const t=webDocTab(d);delete t.at;t.typed=!!typed;ws.keep(wsKey('web',url),d.sid);wsSave();void webLoad(d,{url,tap:true})}
/* Show a tab's document in a pane (wsPaintPane, 36c). */
function webShow(sid,tab,p){const front=current&&wsFocused();const twice=p!==$('wsPane')&&sid===current?.id&&front?.kind==='web'&&front.id===tab.id;
const d=twice?null:webDoc(sid,tab);for(const c of [...p.children])if(!c.classList.contains('web-doc'))c.remove();else c.hidden=c!==d?.el;if(!d)return;
let cold=d.el.parentNode!==p;if(cold){/* moveBefore keeps the page in it; where the browser has none it loads again */if(d.el.parentNode&&p.moveBefore)try{p.moveBefore(d.el,null);cold=false}catch{}if(cold)p.append(d.el)}
d.el.hidden=false;d.used=performance.now();if(!d.id)webPages(d);else if((cold||!d.frame&&!d.note&&!d.busy)&&!d.moving){d.frame?.remove();d.frame=null;void webLoad(d)}webBar(d);
const live=[...webDocs.values()].filter(x=>x.frame).sort((a,b)=>b.used-a.used);for(const x of live.slice(4))if(x.el.hidden){x.frame.remove();x.frame=null}}
/* A document whose tab is gone, goes. */
function webSweep(){for(const [k,d] of webDocs)if(webDocTab(d).id===undefined){d.job=null;d.el.remove();webDocs.delete(k)}}
/* The empty tab: the Mac pages this session posted in the last day, newest first, and whether each answers. */
function webPosted(){const out=new Map();for(const m of (current?.messages||[]).slice().reverse()){if(!(m.timestamp>Date.now()-86400000)||typeof m.text!=='string')continue;
for(const h of m.text.matchAll(/(?:\[([^\]]+)\]\()?(http:\/\/(?:localhost|127\.0\.0\.1):\d{2,5}(?![\d.])(?:[/?#][^\s<>()"'\x60\]]*)?)/g)){const url=h[2].replace(/[.,;:!?*]+$/,'');if(!out.has(url)&&out.size<8)out.set(url,h[1]&&!/^http/.test(h[1])?h[1]:'')}}return out}
function webPages(d){const list=webPosted(),body=d.el.querySelector('.web-body');body.hidden=false;
body.innerHTML='<div class="web-pages">'+(list.size?'<h2>Pages on the Mac</h2>'+[...list].map(([u,t])=>'<button type="button" class="web-page" data-web-go="'+esc(u)+'" data-title="'+esc(t||webAddr(u))+'"><b>'+esc(t||webAddr(u))+'</b>'+(t?'<span>'+esc(webAddr(u))+'</span>':'')+'<small>Checking…</small></button>').join(''):'<p>This session has posted no Mac pages in the last day.</p>')+'</div>';
for(const b of body.querySelectorAll('[data-web-go]'))void macPort(webLocal(b.dataset.webGo)).then(is=>{b.querySelector('small').textContent=is==='dead'?'Not running':is==='gone'?'Not open':'Running'})}
function webNew(){if(!current)return;ws.open('web','','Browser');webDocs.get(current.id+'|')?.input.focus()}
/* One tap opens a link; a second one at the same spot belongs to it, so its tab stays (as a file's, 36g). */
let webTap=null;
document.addEventListener('click',e=>{const tap=webTap,now=performance.now();webTap=null;if(tap&&e.detail&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<24&&(now-tap.t<450||now-tap.o.at<450)){tap.o.keep=true;e.preventDefault();e.stopPropagation();const had=current&&webTabOf(current.id,mapTailnet(tap.url));if(had)ws.keep(wsKey('web',had.t.id));return}
if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const a=e.target.closest('a[href]');if(!a||a.closest('.web-doc'))return;const h=a.getAttribute('href')||'';if(!/^https?:\/\//i.test(h))return;e.preventDefault();e.stopPropagation();const o={tap:!!e.detail};if(e.detail)webTap={x:e.clientX,y:e.clientY,t:now,url:h,o};void openWebTab(h,a.textContent,o)},true);
`;
