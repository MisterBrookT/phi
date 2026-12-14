// The command palette on both pages (brook 12-12): ninja-keys (vendored, term/vendor/ninja-keys.js, served as /term/ninja-keys.js),
// loaded on first use. One script string for both pages: the old page's $ is getElementById, the new page's querySelector,
// so this uses document.* only. Names start with palette so they never meet another piece's globals in the shared script.
// API: paletteOpen(items) with items [{id, title, section, hotkey?, handler}] (hotkey = a phi label such as '⌘⇧P', shown only;
// phi's keymap runs the keys), paletteClose(), paletteOpenNow() -> bool.
// ninja must bind no page key: openHotkey '' and disableHotkeys. Its own Enter/arrows/Esc listen on document (hotkeys-js),
// after the pages' listeners (Esc closes the top layer, arrows scroll the chat, keys type into the composer), so while it is
// open every key stops at the palette and Enter, Esc, ↑↓ and Tab are handled here.
export default String.raw`const paletteNonce=document.currentScript?.nonce||'';
let paletteLoading=null,paletteEl=null,paletteBefore=null;
function paletteLoad(){return paletteLoading||(paletteLoading=new Promise((ok,bad)=>{const s=document.createElement('script');s.nonce=paletteNonce;s.src='/term/ninja-keys.js';
  s.onload=ok;s.onerror=()=>{paletteLoading=null;s.remove();bad(Error('cannot load the command palette'))};document.head.append(s)}).then(()=>customElements.whenDefined('ninja-keys')))}
/* Theme: the page's own variables only (ninja reads --ninja-*); both pages define these (core/css/00-theme.ts). */
const paletteVars={'--ninja-width':'min(640px,92vw)','--ninja-top':'min(20%,120px)','--ninja-z-index':'9000','--ninja-font-family':'var(--font-ui)','--ninja-font-size':'var(--size)',
  '--ninja-modal-background':'var(--panel)','--ninja-modal-shadow':'var(--token-shadow)','--ninja-text-color':'var(--text)','--ninja-accent-color':'var(--accent)',
  '--ninja-selected-text-color':'var(--text)','--ninja-selected-background':'var(--pill)','--ninja-secondary-background-color':'var(--line)',
  '--ninja-secondary-text-color':'var(--muted)','--ninja-group-text-color':'var(--muted)','--ninja-placeholder-color':'var(--muted)','--ninja-icon-color':'var(--muted)',
  '--ninja-separate-border':'1px solid var(--line)','--ninja-footer-background':'transparent','--ninja-overflow-background':'color-mix(in srgb,var(--text) 12%,transparent)'};
/* ninja-action splits a hotkey on '+' and ',' into separate keys; a phi label is one key, so those two become lookalikes,
   and word joiners keep the label on one line (ninja's key box is min-content wide). */
const paletteKeyLabel=k=>k?[...String(k).replace(/\+/g,'\uFF0B').replace(/,/g,'\u201A')].join('\u2060'):undefined;
function paletteMake(){const el=document.createElement('ninja-keys');el.openHotkey='';el.disableHotkeys=true;el.noAutoLoadMdIcons=true;el.hideBreadcrumbs=true;el.placeholder='Type a command';
  for(const [k,v] of Object.entries(paletteVars))el.style.setProperty(k,v);
  /* ninja's own footer names a parent menu phi never uses and wraps on a phone: one short line in its footer slot instead. */
  const foot=document.createElement('div');foot.slot='footer';foot.textContent='↵ run   ↑↓ move   esc close';
  foot.style.cssText='padding:8px 16px;border-top:1px solid var(--line);color:var(--muted);font-size:.85em;white-space:pre';el.append(foot);
  const close=el.close.bind(el);el.close=()=>{close();const back=paletteBefore;paletteBefore=null;
    requestAnimationFrame(()=>{const a=document.activeElement;if(back?.isConnected&&(!a||a===document.body||a===el))back.focus?.({preventScroll:true})})};
  el.addEventListener('keydown',e=>{if(!el.visible)return;e.stopPropagation();if(e.isComposing||e.keyCode===229)return;
    const list=el._actionMatches||[],at=list.indexOf(el._selected),step=e.key==='ArrowDown'||e.key==='Tab'&&!e.shiftKey?1:e.key==='ArrowUp'||e.key==='Tab'?-1:0;
    if(e.key==='Escape'){e.preventDefault();el.close()}
    else if(e.key==='Enter'){e.preventDefault();if(el._selected)el._actionSelected(el._selected)}
    else if(step&&list.length){e.preventDefault();el._selected=list[(at+step+list.length)%list.length]}});
  document.body.append(el);return el}
async function paletteOpen(items){await paletteLoad();paletteEl||=paletteMake();
  const data=(items||[]).map(x=>({id:String(x.id),title:String(x.title),section:x.section,hotkey:paletteKeyLabel(x.hotkey),handler:()=>{x.handler?.(x)}}));
  /* ninja 1.2.2 fills its list from data only when it binds the items' hotkeys; disableHotkeys keeps them unbound, so set the list too. */
  paletteEl.data=data;paletteEl._flatData=data;await paletteEl.updateComplete;
  if(!paletteEl.visible)paletteBefore=document.activeElement;paletteEl.open()}
function paletteClose(){if(paletteEl?.visible)paletteEl.close()}
function paletteOpenNow(){return !!paletteEl?.visible}
`;
