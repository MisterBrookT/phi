// Page script: Settings > Keyboard (brook 11-17, 12-13). Every global action of the shared keymap (core/js/14-keymap.ts),
// grouped like Otty's list, with the key it has here (a fallback where the browser or iPadOS keeps the key). Press a key
// chip, then the new key (one with ⌘ or ⌃): it is stored in phiShortcuts {id: 'Meta+Shift+KeyG'}; a key another action has
// swaps the two. The long-press menu on "Sessions" (touch) runs the actions marked menu.
export default String.raw`/* An action shows here when this page has it (keyRun) or a plugin says so (hooks 'scAvailable'). */
const scActions=()=>keyEntries().filter(x=>x.scope==='global');
function scAvailable(id){return !!keyRun[id]||!!hooks.run('scAvailable',id)}
function scRun(id){keyDispatch(id,keyEvent(keyEntries().find(x=>x.id===id)?.keys[0]||''))}
let scRecording='';
addEventListener('keydown',e=>{if(!scRecording)return;if(['Meta','Control','Shift','Alt'].includes(e.key))return;e.preventDefault();e.stopImmediatePropagation();const id=scRecording;scRecording='';
  const want=keyCombo(e);if(e.key!=='Escape'&&id!=='tabN'&&/(Ctrl|Meta)\+/.test(want)){let o={};try{o=JSON.parse(localStorage.phiShortcuts||'{}')}catch{}
    const me=keyEntries().find(x=>x.id===id),was=me.keys[0];for(const x of keyEntries())if(x.id!==id&&x.scope==='global'&&x.keys.some(k=>keyExpand(k).includes(want)))o[x.id]=keyExpand(was)[0];
    o[id]=want;localStorage.phiShortcuts=JSON.stringify(o);keymapReset()}paintShortcuts()},true);
function scRow(x){const shown=keyText(keyShown(x)),rec=scRecording===x.id,fixed=x.id==='tabN';
  return '<div class="set-row sc-row"><p>'+esc(x.label)+'</p><button type="button" class="sc-key" data-sc-edit="'+x.id+'"'+(fixed?' disabled':'')+' aria-label="'+esc(x.label)+' shortcut '+shown+(fixed?'':', press to change')+'">'+(rec?'Press the new key':shown)+'</button><small class="bh-help">'+esc(x.help)+'</small></div>'}
function shortcutsHtml(){const rows=scActions().filter(x=>scAvailable(x.id)),groups=[...new Set(rows.map(x=>x.g))];
  return groups.map(g=>'<p class="sc-group bh-help">'+esc(g)+'</p>'+rows.filter(x=>x.g===g).map(scRow).join('')).join('')+'<button type="button" class="setting-row" data-sc-reset>Reset to defaults</button>'}
function paintShortcuts(){const el=$('shortcutRows');if(el)el.innerHTML=shortcutsHtml()}
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-sc-edit]');if(b){scRecording=b.dataset.scEdit;paintShortcuts();return}if(e.target.closest?.('[data-sc-reset]')){delete localStorage.phiShortcuts;keymapReset();paintShortcuts();return}const m=e.target.closest?.('[data-sc-run]');if(m){sheet('');setDrawer(false);scRun(m.dataset.scRun)}});
function shortcutMenu(){sheet('Shortcuts',keyEntries().filter(x=>x.menu&&x.id!=='clip'&&scAvailable(x.id)).map(x=>'<button type="button" data-sc-run="'+x.id+'"><b>'+esc(x.label)+'</b><small>'+esc(x.help)+', '+keyLabel(x.id)+'</small></button>').join(''))}
{let t=0;const h=$('sessionsTitle');if(h){h.addEventListener('touchstart',()=>{clearTimeout(t);t=setTimeout(()=>{t=-1;shortcutMenu()},500)},{passive:true});for(const n of ['touchend','touchmove','touchcancel'])h.addEventListener(n,()=>{if(t!==-1)clearTimeout(t)},{passive:true});h.addEventListener('contextmenu',e=>{e.preventDefault();if(t!==-1)shortcutMenu();t=0})}}
keyRun.crop=()=>{if(typeof snip!=='function')return false;snip()};keyRun.clip=()=>{if(typeof clipPull!=='function')return false;clipPull()};
`;
