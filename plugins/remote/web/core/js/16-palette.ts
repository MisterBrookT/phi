// The command palette on both pages (brook 12-12): ninja-keys (vendored, term/vendor/ninja-keys.js, served as /term/ninja-keys.js),
// loaded on first use. One script string for both pages: the old page's $ is getElementById, the new page's querySelector,
// so this uses document.* only. Names start with palette so they never meet another piece's globals in the shared script.
// API: paletteOpen(items, opts?) with items [{id, title, section, hotkey?, handler}] (hotkey = a phi label such as '⌘⇧P', shown only;
// phi's keymap runs the keys), paletteClose(), paletteOpenNow() -> bool. opts.scopes [[id, label, placeholder]] adds a tab row
// (Tab / ⇧Tab or a click picks one; the first scope is the items given); in another scope opts.query(scope, q, again) gives
// {items, note} for each search, and again() asks for the list again (data that was loading arrived).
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
  const foot=document.createElement('div');foot.slot='footer';foot.style.cssText='border-top:1px solid var(--line)';
  const tabs=document.createElement('div');tabs.className='palette-scopes';tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Search in');
  tabs.style.cssText='display:flex;gap:4px;padding:6px 10px;overflow-x:auto;scrollbar-width:none;border-bottom:1px solid var(--line)';
  tabs.onmousedown=e=>e.preventDefault();tabs.onclick=e=>{const b=e.target.closest('[data-scope]');if(b)paletteScopeSet(b.dataset.scope)};
  const hint=document.createElement('div');hint.textContent='↵ run   ↑↓ move   esc close';hint.style.cssText='padding:8px 16px;color:var(--muted);font-size:.85em;white-space:pre';
  foot.append(tabs,hint);el.append(foot);
  el.addEventListener('change',()=>{if(paletteOpts.scopes&&paletteScope!==paletteOpts.scopes[0][0])paletteFill()});
  const close=el.close.bind(el);el.close=()=>{close();const back=paletteBefore;paletteBefore=null;
    requestAnimationFrame(()=>{const a=document.activeElement;if(back?.isConnected&&(!a||a===document.body||a===el))back.focus?.({preventScroll:true})})};
  el.addEventListener('keydown',e=>{if(!el.visible)return;e.stopPropagation();if(e.isComposing||e.keyCode===229)return;
    const list=el._actionMatches||[],at=list.indexOf(el._selected),step=e.key==='ArrowDown'||e.key==='Tab'&&!e.shiftKey?1:e.key==='ArrowUp'||e.key==='Tab'?-1:0;
    if(e.key==='Tab'&&paletteOpts.scopes){e.preventDefault();const sc=paletteOpts.scopes,i=sc.findIndex(x=>x[0]===paletteScope);paletteScopeSet(sc[(i+(e.shiftKey?-1:1)+sc.length)%sc.length][0]);return}
    if(e.key==='Escape'){e.preventDefault();el.close()}
    else if(e.key==='Enter'){e.preventDefault();if(el._selected)el._actionSelected(el._selected)}
    else if(step&&list.length){e.preventDefault();el._selected=list[(at+step+list.length)%list.length]}});
  document.body.append(el);return el}
let paletteOpts={},paletteItems=[],paletteScope='';
/* ninja 1.2.2 fills its list from data only when it binds the items' hotkeys; disableHotkeys keeps them unbound, so set the list too.
   keywords: a scope's items are already the answer to the search (a snippet need not hold the words), so each matches it. */
function paletteSet(items,q){const kw=q===undefined?undefined:q;const data=(items||[]).map(x=>({id:String(x.id),title:String(x.title),section:x.section,keywords:kw,hotkey:paletteKeyLabel(x.hotkey),handler:()=>x.handler?.(x)}));
  paletteEl.data=data;paletteEl._flatData=data;paletteEl._selected=undefined;paletteEl.requestUpdate()}
function paletteFill(){const sc=paletteOpts.scopes,first=!sc||paletteScope===sc[0][0];if(first)return paletteSet(paletteItems);
  const q=paletteEl._search||'',label=sc.find(x=>x[0]===paletteScope)[1],r=paletteOpts.query(paletteScope,q,()=>{if(paletteEl.visible)paletteFill()});
  paletteSet(r.items.length?r.items.map(x=>({id:x.id,title:x.sub?x.title+' — '+x.sub:x.title,section:label,handler:x.run})):[{id:'oq-note',title:r.note,section:label,handler:()=>({keepOpen:true})}],q)}
function paletteScopeSet(id){paletteScope=id;const sc=paletteOpts.scopes||[],tabs=paletteEl.querySelector('.palette-scopes');
  for(const b of tabs.children){const on=b.dataset.scope===id;b.setAttribute('aria-selected',String(on));b.style.background=on?'var(--pill)':'transparent';b.style.color=on?'var(--text)':'var(--muted)'}
  paletteEl.placeholder=sc.find(x=>x[0]===id)?.[2]||'Type a command';paletteFill();paletteEl.shadowRoot?.querySelector('ninja-header')?.focusSearch?.()}
function paletteTabs(){const tabs=paletteEl.querySelector('.palette-scopes');tabs.hidden=!paletteOpts.scopes;
  tabs.innerHTML=(paletteOpts.scopes||[]).map(([id,label])=>'<button type="button" role="tab" tabindex="-1" data-scope="'+id+'" style="flex:none;border:0;border-radius:999px;padding:5px 11px;min-height:30px;font:inherit;white-space:nowrap;cursor:pointer">'+label+'</button>').join('');}
/* The scopes of opts changed: redraw the tabs and keep the chosen one if it is still there. Before paletteOpen has drawn these
   opts (the palette loads on first use) there is nothing to redraw; it draws the new list itself. */
function paletteScopes(opts,list){opts.scopes=list;if(paletteOpts!==opts)return;paletteTabs();paletteScopeSet((list.find(x=>x[0]===paletteScope)||list[0])[0])}
async function paletteOpen(items,opts={}){await paletteLoad();paletteEl||=paletteMake();paletteOpts=opts;paletteItems=items||[];
  paletteTabs();
  if(opts.scopes)paletteScopeSet(opts.scopes[0][0]);else{paletteEl.placeholder='Type a command';paletteSet(paletteItems)}
  await paletteEl.updateComplete;
  if(!paletteEl.visible)paletteBefore=document.activeElement;paletteEl.open();
  /* ninja focuses its search box a frame later; a key pressed before that went to the page. */
  await paletteEl.updateComplete;if(paletteEl.visible)paletteEl.shadowRoot.querySelector('ninja-header')?.shadowRoot.querySelector('input')?.focus()}
function paletteClose(){if(paletteEl?.visible)paletteEl.close()}
function paletteOpenNow(){return !!paletteEl?.visible}
`;
