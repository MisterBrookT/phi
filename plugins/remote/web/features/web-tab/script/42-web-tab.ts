// New page: the web tab kind (brook 12-12, docs/page-plugins.md). A link clicked in a terminal opens one (⌘-click is the
// system browser, 04-term termLink). Mac app (Phi.app): a real browser view, a Tauri child webview placed over the tab's pane
// (apps/phi-mac web_* commands). A plain browser (iPad, iPhone, the Mac in a browser): the hub decides (GET /api/web-open):
// a Mac localhost link loads through the pin proxy (/pin/<port>/, the service worker carries it), a site that forbids framing
// (X-Frame-Options, CSP frame-ancestors) or a PDF shows the Mac's reader or pages (pvView, 41-file-tab), else an iframe.
// Web tabs are saved with the layout (ui.webs).
export default String.raw`
const nativeWeb=()=>!!window.__TAURI_INTERNALS__?.invoke&&document.documentElement.classList.contains('is-mac-app');
const webInvoke=(cmd,args)=>window.__TAURI_INTERNALS__.invoke(cmd,args).catch(e=>composerStatus(String(e?.message||e)));
const webHost=u=>{try{return new URL(u).host.replace(/^www\./,'')}catch{return u}};
/* The pin proxy needs the service worker in control of this page; it asks the page, the page asks the Mac. */
navigator.serviceWorker?.addEventListener('message',e=>{const q=e.data?.phiPin;if(!q||!e.ports[0])return;
  pageApi('postPinProxy',[],'',{body:q}).then(r=>e.ports[0].postMessage(r),err=>e.ports[0].postMessage({status:err.status||502,error:err.message||'Mac did not answer'}))});
async function pinReady(){const sw=navigator.serviceWorker;if(!sw)return false;if(sw.controller)return true;sw.register('/sw.js').catch(()=>null);
  await Promise.race([new Promise(r=>sw.addEventListener('controllerchange',r,{once:true})),new Promise(r=>setTimeout(r,10000))]);return !!sw.controller}
async function openWeb(url,title){let u;try{u=new URL(url)}catch{return false}if(!/^https?:$/.test(u.protocol))return false;
  await newTab({url:u.href,title:title||webHost(u.href)},'web');return true}
window.__openWeb=openWeb;
hooks.on('termLink',uri=>{void openWeb(uri);return true});
/* Browser: frame, pin frame, or the reader. */
async function webShow(box,info){const url=info.url;let r={ok:true};try{r=await api(pagePath('getWebOpen')+'?url='+encodeURIComponent(url))}catch{}
  const frame=src=>{const f=document.createElement('iframe');f.className='web-frame';f.title=info.title||url;f.src=src;box.append(f);return f};
  if(r.pin){const u=new URL(url);if(!await pinReady()){box.append(Object.assign(document.createElement('p'),{className:'pv-note',textContent:'The page is still starting up; open the link again in a moment.'}));return}
    return void frame('/pin/'+r.pin+u.pathname+u.search+u.hash)}
  if(r.ok===false||r.pdf||location.protocol==='https:'&&url.startsWith('http:'))return void pvView(box,{url},info.title);
  frame(url)}
tabKind({id:'web',label:'Web',list:async()=>(ui.webs||[]),
  async open({url,title}){const had=(ui.webs||[]).find(x=>x.url===url);if(had)return had;const w={id:'web-'+Date.now().toString(36),url,title:title||webHost(url),created:Date.now()};
    ui.webs=[...(ui.webs||[]),w];await saveUi(['webs']);return w},
  rows:()=>(ui.webs||[]).map(w=>({id:w.id,kind:'web',created:w.created||0,updated:w.created||0,program:'',folder:w.title,cwd:w.url,running:false,doneAt:0})),
  async mount(info,el){const bar=document.createElement('div');bar.className='web-bar';const where=document.createElement('span');where.className='web-url';where.textContent=info.url;where.title=info.url;
    const out=document.createElement('button');out.type='button';out.className='open-out';out.textContent=nativeWeb()?'Open in Browser':'Open in Safari';out.onclick=()=>window.open(info.url,'_blank','noopener');
    bar.append(where,out);const box=document.createElement('div');box.className='web-box';el.append(bar,box);
    const tab={id:info.id,url:info.url,focus:()=>{},resize:()=>{},close:()=>{ui.webs=(ui.webs||[]).filter(x=>x.id!==info.id);void saveUi(['webs'])}};
    if(!nativeWeb()){void webShow(box,info);tab.dispose=()=>box.remove();return tab}
    /* Mac app: the native view sits over box while this tab shows, and hides otherwise (it would cover menus and sheets). */
    const label='web-'+String(info.id).replace(/[^\w-]/g,'');let shown=false;
    const place=()=>{const r=box.getBoundingClientRect(),on=el.classList.contains('on')&&!document.hidden&&$('#settings').hidden&&!document.querySelector('.menu')&&r.width>0&&r.height>0;
      if(on){shown=true;void webInvoke('web_show',{label,url:info.url,x:r.left,y:r.top,w:r.width,h:r.height})}else if(shown){shown=false;void webInvoke('web_hide',{label})}};
    const ro=new ResizeObserver(place);ro.observe(box);const mo=new MutationObserver(place);mo.observe(el,{attributes:true,attributeFilter:['class']});mo.observe(document.body,{childList:true});mo.observe($('#settings'),{attributes:true});
    addEventListener('resize',place);document.addEventListener('visibilitychange',place);
    Object.assign(tab,{resize:place,dispose:()=>{ro.disconnect();mo.disconnect();removeEventListener('resize',place);document.removeEventListener('visibilitychange',place);void webInvoke('web_close',{label})}});
    return tab}});
`;
