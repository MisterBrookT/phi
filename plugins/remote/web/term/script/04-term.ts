import { themeFiles } from "../../themes/index.ts";

// Terminal page script: the engine (ghostty-web, ?engine=xterm for xterm.js), one socket per tab (direct WebSocket, or a
// stream over the encrypted relay), the replay position that makes a reload or a dropped phone link lossless.
const palettes = Object.fromEntries(Object.entries(themeFiles).map(([n, t]) => [n, (t as { terminal?: { palette?: string[] } }).terminal?.palette ?? []]));
export default String.raw`
const ENGINE=new URLSearchParams(location.search).get('engine')==='xterm'?'xterm':'ghostty';
const termPalettes=${JSON.stringify(palettes)};
const ANSI=['black','red','green','yellow','blue','magenta','cyan','white','brightBlack','brightRed','brightGreen','brightYellow','brightBlue','brightMagenta','brightCyan','brightWhite'];
/* Otty's font-size 20 on the Mac (brook's config.toml); the same size eats a phone, so iPad 16 and iPhone 14. Font: the theme's
   font-mono, Monaco (glass-dark.ottytheme); JetBrains Mono where there is no Monaco (iPhone, iPad). */
const termFontSize=()=>innerWidth<700?14:innerWidth<1400?16:20;
const termFont='Monaco,"JetBrains Mono",Menlo,monospace';
/* Otty's grid, measured on otty-beautiful.png at Monaco 20: cells 12 pt wide (the glyph advance) and 27 pt high (1.35 x the
   size). ghostty-web rounds the width up and sizes rows from the "M" ink (12 -> 13 wide, ~18 high): set both from the font. */
const TERM_LINE=1.35;
function ottyCells(t){const r=t.renderer;if(!r?.measureFont)return;const own=r.measureFont.bind(r);
  r.measureFont=()=>{const m=own(),dpr=r.devicePixelRatio||1,c=document.createElement('canvas').getContext('2d');c.font=r.fontSize+'px '+r.fontFamily;
    const w=Math.round(c.measureText('M').width*dpr)/dpr,h=Math.round(r.fontSize*TERM_LINE),base=m.baseline+Math.floor((h-m.height)/2);
    r.cellWidthPx=Math.round(w*dpr);r.cellHeightPx=Math.round(h*dpr);return{width:w,height:h,baseline:base}};r.remeasureFont()}
/* The grid's background is the theme's terminal background "none": transparent, so the window (glass in the Mac app) shows. */
function termTheme(){const cs=getComputedStyle(document.documentElement),v=k=>cs.getPropertyValue(k).trim(),pal=termPalettes[document.documentElement.dataset.theme]||[];
  const th={foreground:v('--text'),background:'rgba(0,0,0,0)',cursor:v('--text'),cursorAccent:v('--bg'),selectionBackground:v('--tab-active-background')};
  pal.forEach((c,i)=>{if(ANSI[i])th[ANSI[i]]=c});return th}
/* The relay page's CSP allows only scripts with its nonce (and wasm for ghostty): engine scripts carry the page's nonce. */
const pageNonce=document.currentScript?.nonce||'';
const loadScript=src=>new Promise((ok,bad)=>{const s=document.createElement('script');s.nonce=pageNonce;s.src=src;s.onload=ok;s.onerror=()=>bad(Error('cannot load '+src));document.head.append(s)});
let engineReady;
function engine(){return engineReady||=(async()=>{
  try{const f=new FontFace('JetBrains Mono','url(/term/mono.woff2)'),b=new FontFace('JetBrains Mono','url(/term/mono-bold.woff2)',{weight:'700'});document.fonts.add(f);document.fonts.add(b);await Promise.all([f.load(),b.load()])}catch{}
  if(ENGINE==='xterm'){const l=document.createElement('link');l.rel='stylesheet';l.href='/term/xterm.css';document.head.append(l);for(const s of ['xterm','xterm-fit','xterm-links','xterm-image'])await loadScript('/term/'+s+'.js')}
  else{await loadScript('/term/ghostty.js');await GhosttyWeb.init()}})()}
async function makeTerm(size){await engine();
  const opts={fontSize:size||ui.font||termFontSize(),fontFamily:termFont,theme:termTheme(),cursorStyle:'bar',cursorBlink:true,scrollback:100000,allowProposedApi:true,allowTransparency:true,lineHeight:TERM_LINE};
  if(ENGINE==='xterm'){const t=new Terminal({...opts,linkHandler:{activate:(e,uri)=>termLink(uri,e)}}),fit=new FitAddon.FitAddon();t.loadAddon(fit);t.loadAddon(new WebLinksAddon.WebLinksAddon((e,uri)=>termLink(uri,e)));t.loadAddon(new ImageAddon.ImageAddon());return{t,fit}}
  /* ghostty-web's scrollback is in bytes (Ghostty's default is 10 MB). */
  const t=new GhosttyWeb.Terminal({...opts,scrollback:20000000}),fit=new GhosttyWeb.FitAddon();t.loadAddon(fit);return{t,fit}}
/* Links in a terminal (brook 12-12): a URL (OSC 8 or plain text) and whatever a kind adds through hooks 'termLinkKinds'
   ([{re, open(text, e)}], e.g. file paths). ⌘-click (Ctrl elsewhere) is the system browser; a plain click asks the kinds
   (hooks 'termLink'), and nothing happens when none takes it. */
function termLink(uri,e){if(e?.metaKey||e?.ctrlKey){e.preventDefault?.();window.open(uri,'_blank','noopener');return}hooks.run('termLink',uri,e)}
const lineText=l=>l?.translateToString?l.translateToString(false):'';
function termLinks(t){const kinds=(hooks.l.termLinkKinds||[]).flatMap(f=>f()||[]);
  if(ENGINE==='xterm'){for(const k of kinds)t.registerLinkProvider({provideLinks(y,cb){const s=lineText(t.buffer.active.getLine(y-1)),out=[];
    for(const m of s.matchAll(new RegExp(k.re.source,'g')))out.push({text:m[0],range:{start:{x:m.index+1,y},end:{x:m.index+m[0].length,y}},activate:(e,text)=>k.open(text,e)});cb(out.length?out:undefined)}});return}
  /* ghostty-web: its OSC 8 and URL providers only window.open on ⌘-click; route their clicks here, then add the kinds'. */
  for(const p of t.linkDetector?.providers||[]){const orig=p.provideLinks.bind(p);p.provideLinks=(y,cb)=>orig(y,links=>cb(links&&links.map(l=>({...l,activate:e=>termLink(l.text,e)}))))}
  for(const k of kinds)t.registerLinkProvider({provideLinks(y,cb){const s=lineText(t.buffer.active.getLine(y)),out=[];
    for(const m of s.matchAll(new RegExp(k.re.source,'g')))out.push({text:m[0],range:{start:{x:m.index,y},end:{x:m.index+m[0].length-1,y}},activate:e=>{if(!e.metaKey&&!e.ctrlKey)k.open(m[0],e)}});cb(out.length?out:undefined)},dispose(){}})}
window.termRetheme=()=>{for(const tab of tabs.values())try{if(tab.t)tab.t.options.theme=termTheme()}catch{}};

/* One socket per tab. First frame: {start,reset} (where the replay starts); then output. Over the relay the same stream
   rides the encrypted socket as term frames (relay-agent.ts). */
const relayTerms=new Map();let relayTermQ=Promise.resolve();
const relaySendQ=v=>relayTermQ=relayTermQ.then(async()=>{try{relaySocket?.send(await relaySeal(v))}catch{}});
function termSocket(id,from,h){
  const path='/api/term/ws/'+id+'?from='+from;
  if(!paired){const ws=new WebSocket(location.origin.replace(/^http/,'ws')+path+(token&&token!=='trusted'?'&token='+encodeURIComponent(token):''));
    ws.onmessage=e=>h.msg(e.data);ws.onclose=e=>h.close(e.code);ws.onopen=()=>h.open?.();
    return{send:d=>{if(ws.readyState===1)ws.send(d)},close:()=>{ws.onclose=null;ws.close()}}}
  const sid=crypto.randomUUID();relayTerms.set(sid,h);
  (async()=>{if(!await relayWaitOnline(12000)){relayTerms.delete(sid);return h.close(1006)}relaySendQ({kind:'term-open',sid,path});h.open?.()})();
  return{send:d=>relaySendQ({kind:'term-in',sid,data:d}),close:()=>{relayTerms.delete(sid);relaySendQ({kind:'term-close',sid})}}}
/* Called by the relay script: a frame for a stream, or every stream dropped with its socket. */
window.relayTermFrame=msg=>{const h=relayTerms.get(msg.sid);if(!h)return;if(msg.kind==='term')h.msg(msg.data);else{relayTerms.delete(msg.sid);h.close(msg.code)}};
window.relayTermsDrop=()=>{const all=[...relayTerms.values()];relayTerms.clear();for(const h of all)h.close(1006)};

const tabs=new Map();let active=null;window.__tabs=tabs;window.__engine=ENGINE;
/* brook 12-19: a reload keeps each tab's scroll place: lines from the bottom, saved for this browser tab when the page goes
   away, scrolled back once the replay has settled (no output for 250 ms). */
const termUp=t=>ENGINE==='xterm'?t.buffer.active.baseY-t.buffer.active.viewportY:(t.viewportY|0);
const termScrollSaved=(()=>{try{return JSON.parse(sessionStorage.phiTermScroll||'{}')}catch{return{}}})();
window.phiCaptureTermScroll=()=>{try{const o={};for(const tab of tabs.values())if(tab.t&&!tab.view){const up=termUp(tab.t);if(up>0)o[tab.id]=up}const current=JSON.stringify(o);sessionStorage.phiTermScroll=current;return sessionStorage.phiTermScroll===current?current:undefined}catch{}};
addEventListener('pagehide',()=>window.phiCaptureTermScroll());
function termRestoreScroll(tab){const up=termScrollSaved[tab.id];if(!up)return;clearTimeout(tab.restoreT);
  tab.restoreT=setTimeout(()=>{delete termScrollSaved[tab.id];try{tab.t.scrollToBottom?.();tab.t.scrollLines(-up)}catch{}},250)}
function connectTab(tab){let first=true;
  tab.sock=termSocket(tab.id,tab.pos??-1,{
    open:()=>{tab.up=true;sendSize(tab);const q=tab.pend||[];tab.pend=[];for(const d of q)tab.sock.send(d)},
    msg:d=>{if(first){first=false;try{const m=JSON.parse(d);if(m.reset){tab.t.reset?.();tab.t.clear?.()}tab.pos=m.start;return}catch{}}
      tab.t.write(d);tab.pos=(tab.pos||0)+d.length;termRestoreScroll(tab)},
    close:code=>{tab.up=false;if(code===4000)return closeTab(tab.id,false);if(tabs.has(tab.id))tab.retry=setTimeout(()=>tabs.has(tab.id)&&connectTab(tab),document.hidden?3000:800)}})}
/* Keys typed while the tab's stream is down (Mac away, relay swap) wait here and go out once it reopens. */
const sendInput=(tab,d)=>{if(!tab)return;const f=JSON.stringify({t:'i',d});if(tab.up)tab.sock?.send(f);else(tab.pend||=[]).push(f)};
function sendSize(tab){if(!tab?.t)return;try{tab.fit.fit()}catch{}tab.sock?.send(JSON.stringify({t:'r',cols:tab.t.cols,rows:tab.t.rows}))}
/* brook 12-19: an image pasted into a terminal (the engines read only text) is saved on the Mac (POST /api/term/upload, 1 MB
   pieces) and its path pasted, as a Mac terminal does with a dropped file, so pi reads it. */
async function termUpload(file){const size=800000,parts=Math.max(1,Math.ceil(file.size/size)),upload=Date.now().toString(36)+Math.random().toString(36).slice(2,10);let r;
  for(let i=0;i<parts;i++){const data=await new Promise((ok,no)=>{const fr=new FileReader();fr.onload=()=>ok(String(fr.result).split(',')[1]||'');fr.onerror=()=>no(fr.error);fr.readAsDataURL(file.slice(i*size,(i+1)*size))});
    r=await api('/api/term/upload',{method:'POST',body:{upload,index:i,last:i===parts-1,name:file.name||'image.png',size:file.size,data}})}return r.path}
function termPasteImage(e,tab){const files=[...(e.clipboardData?.files||[])].filter(f=>/^image\//.test(f.type));if(!files.length)return;e.preventDefault();e.stopImmediatePropagation();
  composerStatus('Pasting image…');void(async()=>{try{const paths=[];for(const f of files)paths.push((await termUpload(f)).replace(/([ '"()\\&;$\x60])/g,'\\$1'));
    const text=paths.join(' ');try{tab.t.paste(text)}catch{sendInput(tab,text)}composerStatus('')}catch(err){composerStatus('Could not paste the image: '+(err?.message||err))}})()}
/* The terminal tab kind: tabs live in the terminal host (it saves them; a reload gets them back with their scrollback). */
tabKind({id:'terminal',label:'Terminal',list:()=>api('/api/term/tabs'),open:body=>api('/api/term/tabs',{method:'POST',body}),
  async mount(info,el){const {t,fit}=await makeTerm(),tab={id:info.id,el,t,fit};t.open(el);if(ENGINE==='ghostty')ottyCells(t);termLinks(t);
    t.onData(d=>{window.phiLastKey=Date.now();sendInput(tab,mods.ctrl?ctrlify(d):d)});
    if(ENGINE==='ghostty')t.onSelectionChange?.(()=>{const s=t.getSelection();if(s)navigator.clipboard?.writeText(s).catch(()=>{})});
    t.onTitleChange?.(()=>poll());
    el.addEventListener('paste',e=>termPasteImage(e,tab),true);
    Object.assign(tab,{focus:()=>t.focus(),resize:()=>sendSize(tab),dispose:()=>{clearTimeout(tab.retry);tab.sock?.close();t.dispose()},
      close:()=>api('/api/term/tabs/'+tab.id+'/close',{method:'POST'}).catch(()=>{})});
    connectTab(tab);return tab}});
`;
