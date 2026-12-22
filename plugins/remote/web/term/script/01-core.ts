// Terminal page script: login, the one API path (hub fetch, or the encrypted relay), page hooks for plugins, theme.
export default String.raw`
const $=s=>/^[\w-]+$/.test(s)?document.getElementById(s):document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const tilde=(p,home)=>home&&p&&p.startsWith(home)?'~'+p.slice(home.length):p||'';
/* Page hooks: a plugin piece adds to a named point (detailsViews, ...); run returns the first answer. */
const hooks={l:{},on(n,f){(this.l[n]||(this.l[n]=[])).push(f)},run(n,...a){let r;for(const f of this.l[n]||[]){const v=f(...a);if(r===undefined)r=v}return r}};
/* Tab kinds (docs/page-plugins.md): a kind is {id, label, devices?, plus?, list(), open(opts), mount(info, el)}; plus (a label) puts it in the + menu. list() gives the saved tabs
   at boot, open() makes a new one, mount() draws it into el and returns {focus, resize, dispose, close}. The frame names no kind. */
const tabKinds=new Map();function tabKind(k){tabKinds.set(k.id,k)}
/* brook 12-20: under 1000 px (iPhone, iPad portrait) the sidebar and details panel open over the terminal with the scrim, never docked; 1000 px and up they are columns. Same breakpoint as v1's inspOverlay(). */const panelOverlay=()=>matchMedia('(max-width:999px)').matches;
const deviceOf=()=>innerWidth<700?'iphone':innerWidth<1400?'ipad':'mac';
const kindsHere=()=>[...tabKinds.values()].filter(k=>!k.devices||k.devices.includes(deviceOf()));
/* brook 12-07: a phone paired before the rename keeps its old-prefix keys; move them to the phi names once. */
{const o='p'+'ix';try{for(const k of Object.keys(localStorage))if(k.startsWith(o)){const n='phi'+k.slice(o.length);if(localStorage.getItem(n)==null)localStorage.setItem(n,localStorage.getItem(k));localStorage.removeItem(k)}}catch{}}
const paired=typeof remoteRelayMode!=="undefined"&&remoteRelayMode;const storageKey=paired?"phiRelayKey":"phiRemoteToken";
let token=localStorage[storageKey]||(!paired&&window.phiTrusted?"trusted":"");
{const h=new URLSearchParams(location.hash.slice(1)),v=h.get(paired?"key":"token");if(v){token=v;localStorage[storageKey]=v;history.replaceState(null,"",location.pathname+location.search)}}
function pairingKey(value){value=String(value||"").trim();try{const u=new URL(value);value=new URLSearchParams(u.hash.slice(1)).get("key")||""}catch{}return /^[A-Za-z0-9_-]{32,128}$/.test(value)?value:""}
/* One call for the hub API: direct fetch with the token (Mac app, browser, tailnet), or a request frame over the relay. */
async function api(path,opts={}){
  const o={...opts};if(o.body!==undefined&&typeof o.body!=="string")o.body=JSON.stringify(o.body);
  if(paired)return relayApi(path,o);
  const r=await fetch(path,{...o,headers:{...(token&&token!=="trusted"?{authorization:"Bearer "+token}:{}),"content-type":"application/json"}});
  if(r.status===401){logout();throw Error("unauthorized")}
  const v=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(v.error||r.statusText),{status:r.status});return v}
function logout(){localStorage.removeItem(storageKey);token="";if(paired&&typeof phiKeyPut==="function")phiKeyPut("");$("#login").hidden=false;document.body.dataset.ready='';
  if(paired){$("#loginHelp").innerHTML="Run <code>/rc pair</code> on your Mac, then paste the link";$("#token").placeholder="Pairing link";window.passkeyLead?.()}}
$("#save").onclick=()=>{const v=$("#token").value.trim(),k=paired?pairingKey(v):v;if(!k)return;token=k;localStorage[storageKey]=k;connect()};
$("#token").onkeydown=e=>{if(e.key==="Enter")$("#save").click()};
/* Theme: Auto (system light/dark -> the Mac's remote.theme.light/.dark, GET /api/theme) or one theme by name, per device. */
let autoThemes={light:"glass-light",dark:"glass-dark"};try{Object.assign(autoThemes,JSON.parse(localStorage.phiAutoThemes||"{}"))}catch{}
const darkMq=matchMedia("(prefers-color-scheme: dark)");
function themeChoice(){return localStorage.phiTheme||"auto"}
function applyTheme(){const c=themeChoice(),name=c==="auto"?autoThemes[darkMq.matches?"dark":"light"]:c;document.documentElement.dataset.theme=name;syncThemeColor();window.termRetheme?.()}
/* brook 11-02: the window top (status bar, iPadOS windowed) takes theme-color; keep it the page background in every theme. */
function syncThemeColor(){const bg=getComputedStyle(document.body||document.documentElement).backgroundColor;if(!bg)return;let m=document.querySelector('meta[name="theme-color"]');if(!m){m=document.createElement('meta');m.name='theme-color';document.head.appendChild(m)}m.content=bg}
darkMq.addEventListener?.("change",applyTheme);applyTheme();
setInterval(()=>loadAutoThemes(),5000);
async function loadAutoThemes(){if(!token)return;try{const t=await api(pagePath('getTheme')+"?ui");if(t?.light&&t?.dark){applySharedUi(t);autoThemes={light:t.light,dark:t.dark};localStorage.phiAutoThemes=JSON.stringify(autoThemes);applyTheme()}}catch{}}
`;
