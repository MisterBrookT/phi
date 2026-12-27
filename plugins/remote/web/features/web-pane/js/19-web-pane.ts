// Phone page script, verbatim, in page order.
// brook 12-08 ("links open as a tab next to the chat"): a tap on an http(s) link opens it as a web tab in the focused pane's
// tab bar, beside Chat (ws.open('web', url, title); 36c-tabs draws it as an iframe). A tap with any modifier is the browser's.
// A site that refuses framing (the Mac checks X-Frame-Options / frame-ancestors), or an http page on the https page, opens in
// a new browser tab instead of a blank tab; a PDF opens in the viewer. Mac-local dev links (localhost, LAN IP) map to the relay
// pin proxy or the Mac's tailnet name / public preview (mapTailnet) and frame inside the tab.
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
/* The pane needs the worker to carry /pin/: wait for it to take control, then ask the Mac whether anything listens on the port. */
async function pinReady(){const sw=navigator.serviceWorker;if(!sw)return false;if(!sw.controller)await Promise.race([new Promise(r=>sw.addEventListener('controllerchange',r,{once:true})),new Promise(r=>setTimeout(r,10000))]);return !!sw.controller}
async function pinCheck(port){if(!await pinReady())return 'The page is still starting up; tap the link again in a moment.';
  /* 11-09: python http.server answers HEAD with 501. Any answer from the page means a server is there; only the proxy's own 502 (or no answer) means nothing listens. */
  const r=await pageApi('postPinProxy',[],'',{body:JSON.stringify({port:Number(port),path:'/',method:'HEAD'})}).then(()=>({up:1})).catch(e=>({up:e.status&&e.status!==502,gone:e.status===403}));
  /* A localhost link a session posted opens for a day without a pin (hub/pin-proxy.ts sessionPorts); after that, say so plainly. */
  if(r.gone)return 'This link expired: a session posted localhost:'+port+' more than a day ago. Ask it for the link again.';
  return r.up?'':'Nothing is running on the Mac at localhost:'+port+'.'}
/* A blocked page: a new browser tab. iPadOS may refuse a tab opened after the tap ended; then the web tab says so with a link. */
function webOut(url,title,why){if(newTab(url,'_blank','noopener'))return;ws.open('web',url,title);webNotes.set(url,why)}
const webNotes=new Map();
async function openWebTab(url,title){const orig=url;url=mapTailnet(url);title=String(title||'').trim().slice(0,60);if(!title||/^https?:\/\//i.test(title))title=webHost(orig);
const pinPort=url.startsWith(location.origin+'/pin/')?url.slice(location.origin.length+5).split('/')[0]:'';
if(pinPort){const dead=await pinCheck(pinPort);ws.open('web',url,title);if(dead)webNotes.set(url,dead);else webNotes.delete(url);wsShown='';wsChanged();return !dead}
if(location.protocol==='https:'&&/^http:\/\//i.test(url)){newTab(url,'_blank','noopener');return false}
const check=await api(pagePath('getFrameCheck')+'?url='+encodeURIComponent(url)).catch(()=>null);
if(check&&check.pdf||/^https?:\/\/([\w-]+\.)*(arxiv\.org\/(abs|pdf)\/|ssrn\.com\/)/i.test(url)||/\.pdf([?#]|$)/i.test(url)){void openLink(url,title);return false}
if(check&&check.ok===false){webOut(url,title,"This site doesn't allow being shown inside phi ("+(check.reason||'it blocks framing')+').');return false}
webNotes.delete(url);ws.open('web',url,title);if(tailnetWeb?.host&&new URL(url).hostname===tailnetWeb.host)void probeTailnet(url,orig,title);return true}
const webHost=u=>{try{return new URL(u).host.replace(/^www\./,'')}catch{return u}};
/* Not on the tailnet here: switch the tab to the public preview, silently. */
async function probeTailnet(url,orig,title){const ok=await Promise.race([fetch(url,{mode:'no-cors',cache:'no-store'}).then(()=>true,()=>false),new Promise(r=>setTimeout(()=>r(false),2500))]);if(ok)return;const pv=previewUrl(orig);if(!pv)return;ws.close(wsKey('web',url));ws.open('web',pv,title)}
document.addEventListener('click',e=>{if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const a=e.target.closest('a[href]');if(!a||a.closest('.ws-web'))return;const h=a.getAttribute('href')||'';if(!/^https?:\/\//i.test(h))return;e.preventDefault();e.stopPropagation();void openWebTab(h,a.textContent)},true);
`;
