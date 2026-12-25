// Terminal page script: the terminal tab kind and the page's tabs, on the shared engine (core/js/33-term-engine.ts).
export default String.raw`
window.termRetheme=()=>{for(const tab of tabs.values())try{if(tab.t)tab.t.options.theme=termTheme()}catch{}};

const tabs=new Map();let active=null;window.__tabs=tabs;window.__engine=ENGINE;
/* brook 12-19: a reload keeps each tab's scroll place: lines from the bottom, saved for this browser tab when the page goes
   away, scrolled back once the replay has settled (no output for 250 ms). */
const termUp=t=>ENGINE==='xterm'?t.buffer.active.baseY-t.buffer.active.viewportY:(t.viewportY|0);
const termScrollSaved=(()=>{try{return JSON.parse(sessionStorage.phiTermScroll||'{}')}catch{return{}}})();
window.phiCaptureTermScroll=()=>{try{const o={};for(const tab of tabs.values())if(tab.t&&!tab.view){const up=termUp(tab.t);if(up>0)o[tab.id]=up}const current=JSON.stringify(o);sessionStorage.phiTermScroll=current;return sessionStorage.phiTermScroll===current?current:undefined}catch{}};
addEventListener('pagehide',()=>window.phiCaptureTermScroll());
function termRestoreScroll(tab){const up=termScrollSaved[tab.id];if(!up)return;clearTimeout(tab.restoreT);
  tab.restoreT=setTimeout(()=>{delete termScrollSaved[tab.id];try{tab.t.scrollToBottom?.();tab.t.scrollLines(-up)}catch{}},250)}
/* The terminal tab kind: tabs live in the terminal host (it saves them; a reload gets them back with their scrollback). */
tabKind({id:'terminal',label:'Terminal',list:()=>api('/api/term/tabs'),open:body=>api('/api/term/tabs',{method:'POST',body}),
  async mount(info,el){const {t,fit}=await makeTerm(),tab={id:info.id,el,t,fit,live:()=>tabs.has(tab.id),exit:()=>closeTab(tab.id,false),wrote:()=>termRestoreScroll(tab)};t.open(el);if(ENGINE==='ghostty')ottyCells(t);termLinks(t);
    t.onData(d=>{window.phiLastKey=Date.now();sendInput(tab,mods.ctrl?ctrlify(d):d)});
    if(ENGINE==='ghostty')t.onSelectionChange?.(()=>{const s=t.getSelection();if(s)navigator.clipboard?.writeText(s).catch(()=>{})});
    t.onTitleChange?.(()=>poll());
    el.addEventListener('paste',e=>termPasteImage(e,tab),true);
    Object.assign(tab,{focus:()=>t.focus(),resize:()=>sendSize(tab),dispose:()=>{clearTimeout(tab.retry);tab.sock?.close();termEnd(t)},
      close:()=>api('/api/term/tabs/'+tab.id+'/close',{method:'POST'}).catch(()=>{})});
    connectTab(tab);return tab}});
`;
