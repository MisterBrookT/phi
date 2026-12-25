// Terminal page script (the new page): its actions for the shared keymap (core/js/14-keymap.ts, brook 12-13 "any key that
// works on the old page works on the new page"). Each id of the table gets a keyRun here; tabs, find, settings and ⌘1-9 sit
// with the tabs in 07-app.ts. A chat tab is today's page in a frame: a 'chat' key pressed on the frame goes into that page
// (its own keyRun), a 'frame' key pressed inside it comes back here (keyDispatch in 14-keymap).
// Splits: two panes (ui.split {a, b, dir: 'right'|'down', zoom, at, focus}); the focused pane is the tab in front. Saved
// with the layout.
export default String.raw`
/* The tab in front, or the chat page in it (a chat tab's frame) for the chat's own actions. */
const keyFrontChat=()=>{const t=tabs.get(active);return t?.kind==='chat'?t.el.querySelector('iframe')?.contentWindow:null};
const keyToChat=(id,e)=>{const w=keyFrontChat();try{return !!w?.keyDispatch?.(id,e)}catch{return false}};
for(const x of keyEntries())if(x.at==='chat'&&!keyRun[x.id])keyRun[x.id]=e=>keyToChat(x.id,e);
/* Palette and Open quickly: the vendored ninja-keys (core/js/16-palette.ts) with the page's tabs. */
const keyTabItems=()=>sideRows(sideItems,ui).filter(r=>r.kind==='row').map((r,i)=>({id:'tab:'+r.item.id,title:tabTitle(r.item,ui),section:r.item.outside?'Sessions':'Tabs',hotkey:i<9?'⌘'+(i+1):undefined,
  handler:()=>r.item.outside?openOutside(r.item):activate(r.item.id)}));
/* Open quickly (brook 12-19, v2 audit): the tabs, then the scopes of core/js/16b-open-quickly.ts (Files and Folders of the
   front tab's folder, Conversations, Text), the same data as today's switcher. */
/* The folder: the front tab's when it is a terminal, else the terminal tab used last. */
let keyLastTerm=null;hooks.on('activated',id=>{if(tabs.get(id)?.kind==='terminal')keyLastTerm=id});
const keyFolder=()=>sideItems.find(x=>x.id===(tabs.get(active)?.kind==='terminal'?active:keyLastTerm))?.cwd||'';
const keyOqCtx=()=>{const cwd=keyFolder();return{files:cwd?pagePath('getOpenFolderItem',cwd):'',noFolder:'Open a terminal tab first',
  live:sideItems.filter(x=>x.session).map(x=>({id:x.session.id,name:tabTitle(x,ui),cwd:x.cwd,open:()=>void(x.outside?openOutside(x):activate(x.id))})),
  openFile:p=>void hooks.run('openPath',p),resume:f=>oqResume(f).then(()=>composerStatus('Resuming…'),err=>composerStatus(err.message||'Could not resume'))}};
keyRun.openQuickly=()=>{if(typeof paletteOpen!=='function')return false;const scopes=()=>[['tabs','Tabs','Jump to a tab or session…'],...oqScopes()];
  const opts={scopes:scopes(),query:(scope,q,again)=>oqQuery(scope,q,keyOqCtx(),again)};oqReset(()=>paletteScopes(opts,scopes()));
  void paletteOpen(keyTabItems(),opts)};
keyRun.jumpTo=()=>{const tab=tabs.get(active);if(!tab?.t||typeof paletteOpen!=='function')return false;const b=tab.t.buffer.active,seen=new Set(),out=[];
  for(let y=b.length-1;y>=0&&out.length<50;y--)for(const m of (b.getLine(y)?.translateToString(true)||'').matchAll(/https?:\/\/[^\s'"<>]+|(?:~\/|\/)[\w.@+-]+(?:\/[\w.@+-]+)+/g))
    if(!seen.has(m[0])){seen.add(m[0]);out.push({id:'jump:'+out.length,title:m[0],section:/^http/.test(m[0])?'Links':'Paths',handler:()=>/^http/.test(m[0])?termLink(m[0],{}):hooks.run('openPath',m[0])})}
  void paletteOpen(out.length?out:[{id:'none',title:'No links or paths in this tab',section:'',handler:()=>{}}])};
/* ⌘⇧T: the tab closed last (a terminal reopens in its folder, a chat with its session). */
const keyClosed=[];
hooks.on('closing',(id,kill)=>{const t=tabs.get(id),row=sideItems.find(x=>x.id===id);if(t&&kill)keyClosed.push({kind:t.kind,cwd:row?.cwd,session:t.kind==='chat'?row?.session:null})});
keyRun.reopenTab=()=>{const c=keyClosed.pop();if(!c)return false;void(c.kind==='chat'&&c.session?newTab({session:c.session.id,name:c.session.name},'chat'):newTab(c.cwd?{cwd:c.cwd}:{}))};
/* ⌘⇧[ ⌘⇧] the sidebar row above / below; ⌘⇧U the next one that finished or needs you. */
const keyRowIds=()=>sideRows(sideItems,ui).filter(r=>r.kind==='row'&&!r.item.outside&&tabs.has(r.item.id)).map(r=>r.item.id);
const keyStep=d=>{const ids=keyRowIds();if(ids.length<2)return false;activate(ids[(ids.indexOf(active)+d+ids.length)%ids.length])};
keyRun.prevTab=()=>keyStep(-1);keyRun.nextTab=()=>keyStep(1);
keyRun.nextUnread=()=>{const ids=keyRowIds(),i=ids.indexOf(active),order=[...ids.slice(i+1),...ids.slice(0,Math.max(0,i))];
  const id=order.find(id=>{const t=sideItems.find(x=>x.id===id);return t&&!t.running&&t.doneAt>(ui.seen[id]||0)});if(!id)return false;activate(id)};
/* ⌘⇧L ⌘⇧I: the sidebar and the details panel (the title-bar buttons). */
keyRun.tabsPanel=()=>{$('#btn-side').click()};keyRun.inspector=()=>{$('#btn-details').click()};
keyRun.files=()=>{if(!allViews().some(v=>v.id==='files'))return false;const open=!document.body.classList.contains(panelOverlay()?'show-details':'hide-details');
  if(detailsView==='files'&&open)return void $('#btn-details').click();detailsView='files';ui.view='files';renderDetailTabs();if(!open)$('#btn-details').click();void detailsRefresh()};
/* Splits: pane a (left or top) and pane b; the focused pane shows the tab in front (activate puts a tab there). */
const keySplit=()=>{const sp=ui.split;return sp&&tabs.has(sp.a)&&tabs.has(sp.b)&&sp.a!==sp.b?sp:null};
function keySplitPaint(){const sp=keySplit(),wide=innerWidth>700;const on=!!sp&&wide;document.body.classList.toggle('split',on);document.body.classList.toggle('split-down',on&&sp.dir==='down');
  document.body.classList.toggle('split-zoom',on&&!!sp.zoom);document.documentElement.style.setProperty('--split-at',((sp?.at??.5)*100)+'%');
  for(const t of tabs.values()){t.el.classList.toggle('pane-a',on&&t.id===sp.a);t.el.classList.toggle('pane-b',on&&t.id===sp.b);t.el.classList.toggle('pane-focus',on&&t.id===active)}
  requestAnimationFrame(()=>{for(const t of tabs.values())if(t.el.classList.contains('on')||t.el.classList.contains('pane-a')||t.el.classList.contains('pane-b'))t.resize?.()})}
hooks.on('activated',id=>{const sp=ui.split;if(sp&&sp.a!==id&&sp.b!==id){sp[sp.focus||'b']=id;void saveUi(['split'])}if(sp)sp.focus=sp.a===id?'a':'b';keySplitPaint()});
hooks.on('closing',id=>{const sp=ui.split;if(sp&&(sp.a===id||sp.b===id)){const stay=sp.a===id?sp.b:sp.a;ui.split=null;void saveUi(['split']);if(active===id&&tabs.has(stay))requestAnimationFrame(()=>activate(stay));keySplitPaint()}});
const keySplitSave=()=>{void saveUi(['split']);keySplitPaint()};
async function keySplitOpen(dir){if(innerWidth<=700||!active)return false;const was=active,row=sideItems.find(x=>x.id===was);
  ui.split=null;const t=await newTab(row?.cwd&&tabs.get(was)?.kind==='terminal'?{cwd:row.cwd}:{},'terminal');ui.split={a:was,b:t.id,dir,zoom:false,at:.5,focus:'b'};keySplitSave()}
keyRun.splitRight=()=>{if(innerWidth<=700)return false;void keySplitOpen('right')};keyRun.splitDown=()=>{if(innerWidth<=700)return false;void keySplitOpen('down')};
keyRun.zoomPane=()=>{const sp=keySplit();if(!sp)return false;sp.zoom=!sp.zoom;keySplitSave()};
const keyPane=p=>{const sp=keySplit();if(!sp)return false;sp.zoom=false;sp.focus=p;activate(sp[p]);keySplitSave()};
keyRun.prevPane=keyRun.nextPane=()=>{const sp=keySplit();return sp?keyPane(sp.focus==='a'?'b':'a'):false};
/* ⌃⌘arrows: the pane that way (a sits left of or above b). */
keyRun.paneLeft=keyRun.paneUp=()=>keySplit()?keyPane('a'):false;keyRun.paneRight=keyRun.paneDown=()=>keySplit()?keyPane('b'):false;
keyRun.dividerLeft=()=>{const sp=keySplit();if(!sp)return false;sp.at=Math.max(.2,(sp.at??.5)-.05);keySplitSave()};
keyRun.dividerRight=()=>{const sp=keySplit();if(!sp)return false;sp.at=Math.min(.8,(sp.at??.5)+.05);keySplitSave()};
/* A terminal: ⌘↑↓ a page, ⌘G find again, ⌘K clear, ⌘= ⌘− ⌘0 its text size (saved with the layout), ⇧⌘V the Mac clipboard pasted. */
const keyTerm=()=>{const t=tabs.get(active);return t?.t?t:null};
keyRun.pageUp=e=>keyTerm()?void keyTerm().t.scrollPages(-1):keyToChat('pageUp',e);
keyRun.pageDown=e=>keyTerm()?void keyTerm().t.scrollPages(1):keyToChat('pageDown',e);
keyRun.find=e=>keyTerm()?void openSearch():keyToChat('find',e);
keyRun.findNext=e=>keyTerm()?void find($('#search input').value,false):keyToChat('findNext',e);
keyRun.findPrev=e=>keyTerm()?void find($('#search input').value,true):keyToChat('findPrev',e);
keyRun.clear=e=>{const t=keyTerm();if(!t)return keyToChat('clear',e);t.t.clear();sendInput(t,'\x0c')};
const keyFont=v=>{ui.font=v;void saveUi(['font']);for(const t of tabs.values())if(t.t&&!t.view)try{t.t.options.fontSize=v||termFontSize()}catch{}for(const t of tabs.values())t.resize?.()};
keyRun.textBigger=()=>keyFont(Math.min(32,(ui.font||termFontSize())+1));keyRun.textSmaller=()=>keyFont(Math.max(9,(ui.font||termFontSize())-1));keyRun.textReset=()=>keyFont(0);
keyRun.clip=e=>{const t=keyTerm();if(!t)return keyToChat('clip',e);void pageApi('getClipboard').then(r=>{if(r?.text)sendInput(t,String(r.text))}).catch(()=>{})};
/* ⌘⇧F: every terminal tab searched at once; a hit opens its tab with the find box on it. */
keyRun.searchAll=()=>{if(typeof paletteOpen!=='function')return false;const q=prompt('Search every tab');if(!q)return;const out=[];
  for(const t of tabs.values()){if(!t.t)continue;const b=t.t.buffer.active;for(let y=0;y<b.length&&out.length<80;y++){const s=b.getLine(y)?.translateToString(true)||'';
    if(s.toLowerCase().includes(q.toLowerCase()))out.push({id:t.id+':'+y,title:s.trim().slice(0,120),section:titleOf(t.id)||'tab '+t.id,handler:()=>{activate(t.id);$('#search input').value=q;openSearch();find(q,false)}})}}
  void paletteOpen(out.length?out:[{id:'none',title:'No match for '+q,section:'',handler:()=>{}}])};
/* Mac actions the old page's Settings owns: the same hub calls. */
const keyMac=k=>pageApi('getMac').then(m=>pageApi('postMac',[],'',{body:{[k]:!m?.[k]}})).then(d=>composerStatus((k==='cover'?'Mac cover ':'Keep awake ')+(d?.[k]?'on':'off'))).catch(()=>{});
keyRun.cover=()=>{void keyMac('cover')};keyRun.awake=()=>{void keyMac('awake')};
addEventListener('resize',keySplitPaint);
`;
