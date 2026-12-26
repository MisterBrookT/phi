import { themeFiles } from "../../themes/index.ts";

// The terminal engine, shared by the terminal page (04-term.ts) and the terminal view in today's page (features/term-middle):
// the engine (ghostty-web, ?engine=xterm for xterm.js), one socket per tab (direct WebSocket, or a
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
    r.cellWidthPx=Math.round(w*dpr);r.cellHeightPx=Math.round(h*dpr);return{width:w,height:h,baseline:base}};r.remeasureFont();termDraw(r)}
/* ghostty-web draws the cursor's row and the cursor again in every frame, which kept an idle terminal's page and GPU busy (12-26):
   draw them when the cursor blinks or its row changed. And inverse text on the clear background took that as its colour, black. */
function termDraw(r){let drawn=false,shown;const own={};for(const k of ['render','renderLine','clearLine','renderCursor','renderCellText'])own[k]=r[k].bind(r);
  r.render=(...a)=>{const blink=r.cursorBlink;drawn=false;r.cursorBlink=blink&&shown!==r.cursorVisible;shown=r.cursorVisible;try{own.render(...a)}finally{r.cursorBlink=blink}};
  r.renderLine=(l,y,n)=>{if(y===r.currentBuffer?.getCursor().y)drawn=true;own.renderLine(l,y,n)};
  r.clearLine=(y,n)=>{if(y===r.currentBuffer?.getCursor().y)drawn=true;own.clearLine(y,n)};
  r.renderCursor=(x,y)=>{if(drawn)own.renderCursor(x,y)};
  r.renderCellText=(c,x,y,color)=>own.renderCellText(c,x,y,color||(c.flags&16&&!(c.bg_r|c.bg_g|c.bg_b)&&!r.isInSelection(x,y)?r.theme.cursorAccent:undefined))}
/* The grid's background is the theme's terminal background "none": transparent, so the window (glass in the Mac app) shows. */
function termTheme(){const cs=getComputedStyle(document.documentElement),v=k=>cs.getPropertyValue(k).trim(),pal=termPalettes[document.documentElement.dataset.theme]||[];
  const th={foreground:v('--text'),background:v('--terminal-clear'),cursor:v('--text'),cursorAccent:v('--bg'),selectionBackground:v('--tab-active-background')};
  pal.forEach((c,i)=>{if(ANSI[i])th[ANSI[i]]=c});return th}
/* The relay page's CSP allows only scripts with its nonce (and wasm for ghostty): engine scripts carry the page's nonce. */
const pageNonce=document.currentScript?.nonce||'';
const loadScript=src=>new Promise((ok,bad)=>{const s=document.createElement('script');s.nonce=pageNonce;s.src=src;s.onload=ok;s.onerror=()=>bad(Error('cannot load '+src));document.head.append(s)});
let engineReady;
function engine(){return engineReady||=(async()=>{
  try{const f=new FontFace('JetBrains Mono','url(/term/mono.woff2)'),b=new FontFace('JetBrains Mono','url(/term/mono-bold.woff2)',{weight:'700'});document.fonts.add(f);document.fonts.add(b);await Promise.all([f.load(),b.load()])}catch{}
  if(ENGINE==='xterm'){const l=document.createElement('link');l.rel='stylesheet';l.href='/term/xterm.css';document.head.append(l);for(const s of ['xterm','xterm-fit','xterm-links','xterm-image'])await loadScript('/term/'+s+'.js')}
  else{await loadScript('/term/ghostty.js');await GhosttyWeb.init()}})().catch(e=>{engineReady=null;throw e})/* the next open loads it again */}
async function makeTerm(size){await engine();
  const opts={fontSize:size||(typeof ui!=='undefined'&&ui.font)||termFontSize(),fontFamily:termFont,theme:termTheme(),cursorStyle:'bar',cursorBlink:true,scrollback:100000,allowProposedApi:true,allowTransparency:true,lineHeight:TERM_LINE};
  if(ENGINE==='xterm'){const t=new Terminal({...opts,linkHandler:{activate:(e,uri)=>termLink(uri,e,t)}}),fit=new FitAddon.FitAddon();t.loadAddon(fit);t.loadAddon(new WebLinksAddon.WebLinksAddon((e,uri)=>termLink(uri,e,t)));t.loadAddon(new ImageAddon.ImageAddon());return{t,fit}}
  /* ghostty-web's scrollback is in bytes (Ghostty's default is 10 MB). */
  const t=new GhosttyWeb.Terminal({...opts,scrollback:20000000}),fit=new GhosttyWeb.FitAddon();t.loadAddon(fit);
  /* The engine's own focus() focuses again a moment later, whatever has the keyboard by then: it took it from a palette just
     opened (2026-12-26). The second one is needed (a new tab is still hidden at the first), but only while nothing else took
     the keyboard. While the palette is open it keeps it; this terminal gets it when the palette closes. */
  const own=()=>{if(!t.element)return;if(paletteOpenNow())paletteBefore=t.element;else t.element.focus()};
  t.focus=()=>{own();const was=document.activeElement;setTimeout(()=>{const a=document.activeElement;if(!a||a===was||a===document.body)own()},0)};return{t,fit}}
/* Links in a terminal (brook 12-12): a URL (OSC 8 or plain text) and whatever a kind adds through hooks 'termLinkKinds'
   ([{re, open(text, e)}], e.g. file paths). ⌘-click (Ctrl elsewhere) is the system browser; a plain click asks the kinds
   (hooks 'termLink'); when none takes it, a web address opens in the browser. Not after a drag (that selects text; the engine
   sends a click for it too), and not while the program in the terminal takes the mouse: then the click is the program's. */
let termDown=null;addEventListener('pointerdown',e=>{termDown=[e.clientX,e.clientY]},true);
const termMouse=t=>ENGINE==='xterm'?(t?.modes?.mouseTrackingMode??'none')!=='none':!!t?.wasmTerm?.hasMouseTracking?.();
function termLink(uri,e,t){if(e?.metaKey||e?.ctrlKey){e.preventDefault?.();window.open(uri,'_blank','noopener');return}
  if(termMouse(t)||(termDown&&Math.hypot(e.clientX-termDown[0],e.clientY-termDown[1])>4))return;
  if(!hooks.run('termLink',uri,e)&&/^https?:\/\//i.test(uri))window.open(uri,'_blank','noopener')}
const lineText=l=>l?.translateToString?l.translateToString(false):'';
function termLinks(t){const kinds=(hooks.l.termLinkKinds||[]).flatMap(f=>f()||[]);
  if(ENGINE==='xterm'){for(const k of kinds)t.registerLinkProvider({provideLinks(y,cb){const s=lineText(t.buffer.active.getLine(y-1)),out=[];
    for(const m of s.matchAll(new RegExp(k.re.source,'g')))out.push({text:m[0],range:{start:{x:m.index+1,y},end:{x:m.index+m[0].length,y}},activate:(e,text)=>k.open(text,e)});cb(out.length?out:undefined)}});return}
  /* ghostty-web: its OSC 8 and URL providers only window.open on ⌘-click; route their clicks here, then add the kinds'. */
  for(const p of t.linkDetector?.providers||[]){const orig=p.provideLinks.bind(p);p.provideLinks=(y,cb)=>orig(y,links=>cb(links&&links.map(l=>({...l,activate:e=>termLink(l.text,e,t)}))))}
  for(const k of kinds)t.registerLinkProvider({provideLinks(y,cb){const s=lineText(t.buffer.active.getLine(y)),out=[];
    for(const m of s.matchAll(new RegExp(k.re.source,'g')))out.push({text:m[0],range:{start:{x:m.index,y},end:{x:m.index+m[0].length-1,y}},activate:e=>{if(!e.metaKey&&!e.ctrlKey)k.open(m[0],e)}});cb(out.length?out:undefined)},dispose(){}})}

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
  (async()=>{const up=await relayWaitOnline(12000);if(!relayTerms.has(sid))return;/* closed or dropped meanwhile: opened now, nobody would close it */if(!up){relayTerms.delete(sid);return h.close(1006)}relaySendQ({kind:'term-open',sid,path});h.open?.()})();
  return{send:d=>relaySendQ({kind:'term-in',sid,data:d}),close:()=>{relayTerms.delete(sid);relaySendQ({kind:'term-close',sid})}}}
/* Called by the relay script: a frame for a stream, or every stream dropped with its socket. */
window.relayTermFrame=msg=>{const h=relayTerms.get(msg.sid);if(!h)return;if(msg.kind==='term')h.msg(msg.data);else{relayTerms.delete(msg.sid);h.close(msg.code)}};
window.relayTermsDrop=()=>{const all=[...relayTerms.values()];relayTerms.clear();for(const h of all)h.close(1006)};

/* Close a terminal. ghostty-web leaves a document listener behind that keeps the closed one in memory: empty its canvas (up to
   20 MB each), the large part. */
function termEnd(t){const c=t?.renderer?.getCanvas?.();try{t?.dispose()}catch{}if(c)c.width=c.height=0}
/* Empty the terminal with the reset sequence (screen and scrollback). ghostty-web's own reset() frees the terminal its
   selection and keys still point at: the next copy or key then crashed it. */
const termReset=t=>t.write('\x1bc\x1b[3J');
/* Output an earlier page already had: its questions to the terminal were answered then, so the answers of this one are dropped
   (they would be typed into the program). ghostty-web answers inside write(), xterm before write()'s callback. */
function termReplay(tab,d){tab.mute=true;if(ENGINE==='xterm')tab.t.write(d,()=>{tab.mute=false});else try{tab.t.write(d)}finally{tab.mute=false}}
/* A tab here is {id, el, t, fit} plus what its page adds: live() (reconnect while true), exit() (its program ended), wrote()
   (after output), again() (before a reconnect). */
function connectTab(tab){let first=true;
  tab.sock=termSocket(tab.id,tab.pos??-1,{
    open:()=>{tab.up=true;sendSize(tab);const q=tab.pend||[];tab.pend=[];for(const d of q)tab.sock.send(d)},
    msg:d=>{if(first){first=false;try{const m=JSON.parse(d);if(m.reset)termReset(tab.t);tab.pos=m.start;tab.seen=m.seen||0;return}catch{}}
      const old=Math.max(0,(tab.seen||0)-(tab.pos||0));if(old)termReplay(tab,d.slice(0,old));if(d.length>old)tab.t.write(d.slice(old));tab.pos=(tab.pos||0)+d.length;tab.wrote?.()},
    close:code=>{tab.up=false;if(code===4000)return tab.exit?.();if(tab.live?.())tab.retry=setTimeout(async()=>{try{await tab.again?.()}catch{}if(tab.live())connectTab(tab)},document.hidden?3000:800)}})}
/* Keys typed while the tab's stream is down (Mac away, relay swap) wait here and go out once it reopens. */
const sendInput=(tab,d)=>{if(!tab||tab.mute)return;const f=JSON.stringify({t:'i',d});if(tab.up)tab.sock?.send(f);else(tab.pend||=[]).push(f)};
/* Not fit.fit(): ghostty-web's ignores every call in the 50 ms after a resize, so the second of two quick changes was lost and the
   terminal kept the first size. */
function sendSize(tab){if(!tab?.t)return;try{const d=tab.fit.proposeDimensions();if(d?.cols>0&&d.rows>0&&(d.cols!==tab.t.cols||d.rows!==tab.t.rows))tab.t.resize(d.cols,d.rows)}catch{}tab.sock?.send(JSON.stringify({t:'r',cols:tab.t.cols,rows:tab.t.rows}))}
/* brook 12-19: an image pasted into a terminal (the engines read only text) is saved on the Mac (POST /api/term/upload, 1 MB
   pieces) and its path pasted, as a Mac terminal does with a dropped file, so pi reads it. */
async function termUpload(file){const size=800000,parts=Math.max(1,Math.ceil(file.size/size)),upload=Date.now().toString(36)+Math.random().toString(36).slice(2,10);let r;
  for(let i=0;i<parts;i++){const data=await new Promise((ok,no)=>{const fr=new FileReader();fr.onload=()=>ok(String(fr.result).split(',')[1]||'');fr.onerror=()=>no(fr.error);fr.readAsDataURL(file.slice(i*size,(i+1)*size))});
    r=await pageApi('postTermUpload',[],'',{body:JSON.stringify({upload,index:i,last:i===parts-1,name:file.name||'image.png',size:file.size,data})})}return r.path}
function termPasteImage(e,tab){const files=[...(e.clipboardData?.files||[])].filter(f=>/^image\//.test(f.type));if(!files.length)return;e.preventDefault();e.stopImmediatePropagation();
  composerStatus('Pasting image…');void(async()=>{try{const paths=[];for(const f of files)paths.push((await termUpload(f)).replace(/([ '"()\\&;$\x60])/g,'\\$1'));
    const text=paths.join(' ');try{tab.t.paste(text)}catch{sendInput(tab,text)}composerStatus('')}catch(err){composerStatus('Could not paste the image: '+(err?.message||err))}})()}
`;
