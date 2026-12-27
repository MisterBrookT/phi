// Phone page script, verbatim, in page order.
// brook 12-13 (inspector PR 3, Otty-like): the inspector section `info`: Working Directory (the path, mono) with Copy Path,
// Reveal in Finder and Open in VS Code, each this device's way (core/js/01c-device.ts), then
// Pi: the Context and Session cost lines (from the footer the page already has) and Copy Session ID. Accent action rows.
export default String.raw`const inspInfo=(()=>{const d=document.createElement('div');d.id='inspInfoBox';inspSection('info','Working Directory','inspInfo',d);return d})();
const infoAct=(k,ic,t)=>'<button type="button" class="insp-row insp-act" data-info="'+k+'">'+svgIcon(ic,'ic insp-ic')+'<b>'+t+'</b></button>';
/* Context and cost from the footer metrics ("42.1%/200k", "$1.234"). */
function infoMetrics(m){const s=String(m||''),c=s.match(/(\S+%)\/(\S+)/),$c=s.match(/\$\d[\d.]*/);return {context:c?c[1].trim()+' of '+c[2]:'',cost:$c?$c[0]:''}}
/* A new chat has no session yet: its folder, and only what works without one. */
function renderInfo(){const c=current||newChat&&{cwd:newChat.path};inspInfo.hidden=!c;if(!c)return;const cwd=(sessions.find(x=>x.id===c.id)||{}).cwd||c.cwd||'',m=infoMetrics(c.footer?.metrics),line=(l,v)=>v?'<p class="insp-kv"><span>'+l+'</span><code>'+esc(v)+'</code></p>':'';
const h='<p class="insp-path" title="'+esc(cwd)+'">'+esc(shortPath(cwd))+'</p>'+infoAct('copy','<rect x="7" y="7" width="9" height="9" rx="2"/><path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 4 5v6.5A1.5 1.5 0 0 0 5.5 13H7"/>','Copy Path')+(!current?'':infoAct('finder','<path d="M3.5 6V15.5h13V7.5H9.5L8 5.5H3.5z"/>',deviceWay('finder')==='files'?'Show in Files':'Reveal in Finder')+(deviceWay('code')?infoAct('code','<path d="M7.5 6 3.5 10l4 4M12.5 6l4 4-4 4"/>','Open in VS Code'):'')+'<h2 class="insp-sub">Pi</h2>'+line('Context',m.context)+line('Session cost',m.cost)+infoAct('sid','<path d="M7 4.5 5.5 15.5M13.5 4.5 12 15.5M4 8h12M3.5 12h12"/>','Copy Session ID'));
if(inspInfo.innerHTML!==h)inspInfo.innerHTML=h;inspInfo.dataset.cwd=cwd}
wsWatch(renderInfo);hooks.on('model',renderInfo);hooks.on('newChat',()=>{if(newChat){renderInspector();renderInfo();inspSections()}});
inspInfo.addEventListener('click',e=>{const b=e.target.closest('[data-info]');if(!b||!current&&!newChat)return;const k=b.dataset.info,cwd=inspInfo.dataset.cwd;
if(k==='copy')copyText(cwd);else if(k==='sid')copyText(current.id);else if(k==='code')openCode();else if(deviceWay('finder')==='files')void openFile(cwd,'folder');else macReveal('finder')});
/* brook 12-13 (phi-personal docs/agents.md step 6): the 'board' section: the selected session's group as a tree (core/js/07b-board-tree.ts,
   core/js/07b-board-tree.ts), from the board the sidebar also reads (sideBoard, event 'groups'). A session row opens it. */
const inspBoard=(()=>{const d=document.createElement('div');d.id='inspBoardBox';d.className='board-tree';inspSection('board','Board','inspBoard',d);return d})();
function renderBoard(){const h=sideBoard?boardTreeHtml(boardTree(sideBoard,current?.id)):'';inspBoard.hidden=!h;if(inspBoard.innerHTML!==h)inspBoard.innerHTML=h}
wsWatch(renderBoard);hooks.on('model',renderBoard);hooks.on('stream',ev=>ev.addEventListener('groups',renderBoard));
inspBoard.addEventListener('click',e=>{const r=e.target.closest('[data-session]');if(r&&sessions.some(s=>s.id===r.dataset.session))open(r.dataset.session)});
`;