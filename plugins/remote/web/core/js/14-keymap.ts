// Page script for both pages (today's chat page and the new page, docs/page-plugins.md), verbatim.
// brook 12-04 ("one keymap table (shortcut -> action) as the single source of truth, used by every key handler"): ⌘⇧F opened
// the Feed on his iPad while Files also claimed it, because two handlers each checked their own keys. Every shortcut lives
// in KEYMAP below; handlers ask keyIs(e, id) / keyMatch(e, scope) and never compare keys themselves. One global dispatcher
// runs the 'global' actions (keyRun[id], registered by the page or feature that owns the action).
// brook 12-13 ("one keymap for phi, used by both pages through the same code"): the keys follow Otty's defaults
// (docs.otty.sh/reference/keybindings) plus brook's Otty config (⌘⇧I details, ⌘⇧L tabs, ⌘↑↓ page scroll, ⌘⇧←→ divider).
// Each page registers its own keyRun[id] for the same ids, so a key that works on one page works on the other
// (tests/remote/web/flow-keys-both-pages.test.mjs fires every global entry on both).
// Where: Phi.app gets every key (apps/phi-mac's menu leaves them to the page). A desktop browser keeps some ⌘ keys for itself
// (BROWSER_KEEPS) and iPadOS others (IPAD_KEEPS): those entries carry a fallback for that place (fb.browser ⌃⇧, fb.ipad ⌃).
// brook 12-17: ⌘⇧[ ⌘⇧] never reach the page in iPad Safari (it switches its own tabs), so the iPad shows ⌃⇧[ ⌃⇧].
// In a terminal tab ⌃ keys go to the terminal (pi and the shell need ⌃P ⌃U ⌃O ...): only ⌘ keys and this place's fallbacks
// are app keys there. at: 'frame' = an app action (tabs, panes, panels); a chat page shown in a new-page tab hands it to the
// page around it. at: 'chat' = a chat action; the new page hands it to the chat tab in front (term/script/08-keys.ts).
// Row: [id, label, help, scope, keys, opts]; opts {g: group, at, fb: {browser, ipad}, menu: in the long-press menu} (or 1 = menu).
// Codes are KeyboardEvent.code; Meta = ⌘, Ctrl = ⌃; Mod = ⌘ or ⌃ (only for the message box's own keys).
// scope: global = anywhere (the dispatcher runs it); composer = only in the message box; read = a plain key when not typing;
// list = inside the session switcher's box only; reserved = handled by a text field itself (listed so nothing else takes it).
export default String.raw`const IPAD_KEEPS=['Meta+KeyW','Meta+KeyN','Meta+KeyT','Meta+KeyQ','Meta+KeyH','Meta+Tab','Meta+Shift+KeyT','Meta+Shift+BracketLeft','Meta+Shift+BracketRight'];
const BROWSER_KEEPS=['Meta+Shift+KeyA','Meta+KeyT','Meta+KeyW','Meta+KeyN','Meta+KeyQ','Meta+KeyH','Meta+KeyM','Meta+Shift+KeyT','Meta+Shift+KeyN','Meta+Shift+KeyW',
  'Meta+Shift+BracketLeft','Meta+Shift+BracketRight',...[1,2,3,4,5,6,7,8,9].map(n=>'Meta+Digit'+n)];
const KEY_DIGITS=[1,2,3,4,5,6,7,8,9];
const KEYMAP=[
['palette','Command palette','Every action, with its key','global',['Meta+Shift+KeyP'],{g:'App',at:'frame'}],
['openQuickly','Open quickly','Jump to a tab or session','global',['Meta+Shift+KeyO','Meta+KeyP'],{g:'App',at:'frame'}],
['jumpTo','Jump to','Links and places in the tab in front','global',['Meta+KeyJ'],{g:'App',at:'frame'}],
['settings','Settings','Settings (⌘, on Mac, ⌘; on iPad)','global',['Meta+Comma','Meta+Semicolon'],{g:'App',at:'frame'}],
['newTab','New tab','A new tab (today\'s page: a new session)','global',['Meta+KeyT'],{g:'Tabs',at:'frame',fb:{browser:['Ctrl+Shift+KeyT'],ipad:['Ctrl+KeyT','Ctrl+Shift+KeyT']}}],
['closeTab','Close tab','Close the tab in front (or its pane)','global',['Meta+KeyW'],{g:'Tabs',at:'frame',fb:{browser:['Ctrl+Shift+KeyW'],ipad:['Ctrl+KeyW','Ctrl+Shift+KeyW']}}],
['reopenTab','Reopen closed tab','Bring back the last closed tab','global',['Meta+Shift+KeyT'],{g:'Tabs',at:'frame',fb:{browser:['Ctrl+Alt+Shift+KeyT'],ipad:['Ctrl+Alt+Shift+KeyT']}}],
['prevTab','Previous tab','The sidebar row above','global',['Meta+Shift+BracketLeft','Alt+ArrowUp'],{g:'Tabs',at:'frame',fb:{browser:['Ctrl+Shift+BracketLeft'],ipad:['Ctrl+Shift+BracketLeft']}}],
['nextTab','Next tab','The sidebar row below','global',['Meta+Shift+BracketRight','Alt+ArrowDown'],{g:'Tabs',at:'frame',fb:{browser:['Ctrl+Shift+BracketRight'],ipad:['Ctrl+Shift+BracketRight']}}],
['tabN','Tab 1 … 9','⌘1 … ⌘9 (hold ⌘ to see numbers)','global',KEY_DIGITS.map(n=>'Meta+Digit'+n),{g:'Tabs',at:'frame',fb:{browser:KEY_DIGITS.map(n=>'Ctrl+Shift+Digit'+n)}}],
['tabsPanel','Tabs panel','Show / hide the sidebar','global',['Meta+Shift+KeyL','Meta+KeyB'],{g:'Tabs',at:'frame'}],
['inspector','Inspector','Show / hide the details panel','global',['Meta+Shift+KeyI','Meta+Shift+KeyR'],{g:'Tabs',at:'frame'}],
['nextUnread','Next unread','The next tab that finished or needs you','global',['Meta+Shift+KeyU'],{g:'Tabs',at:'frame'}],
['inbox','Inbox','What every session is doing; needs you first','global',['Meta+Shift+KeyA'],{g:'Tabs',at:'frame',fb:{browser:['Ctrl+Shift+KeyA']},menu:true}],
['splitRight','Split right','Split the pane side by side','global',['Meta+KeyD'],{g:'Splits',at:'frame'}],
['splitDown','Split down','Split the pane top and bottom (today\'s page: side by side)','global',['Meta+Shift+KeyD'],{g:'Splits',at:'frame'}],
['zoomPane','Zoom pane','Zoom the focused pane and back','global',['Meta+Shift+Enter'],{g:'Splits',at:'frame'}],
['prevPane','Previous pane','Focus the previous pane','global',['Meta+BracketLeft'],{g:'Splits',at:'frame'}],
['nextPane','Next pane','Focus the next pane','global',['Meta+BracketRight'],{g:'Splits',at:'frame'}],
['paneLeft','Pane left','Focus the pane to the left','global',['Ctrl+Meta+ArrowLeft'],{g:'Splits',at:'frame'}],
['paneRight','Pane right','Focus the pane to the right','global',['Ctrl+Meta+ArrowRight'],{g:'Splits',at:'frame'}],
['paneUp','Pane up','Focus the pane above','global',['Ctrl+Meta+ArrowUp'],{g:'Splits',at:'frame'}],
['paneDown','Pane down','Focus the pane below','global',['Ctrl+Meta+ArrowDown'],{g:'Splits',at:'frame'}],
['dividerLeft','Move divider left','Move the split divider left','global',['Meta+Shift+ArrowLeft'],{g:'Splits',at:'frame'}],
['dividerRight','Move divider right','Move the split divider right','global',['Meta+Shift+ArrowRight'],{g:'Splits',at:'frame'}],
['pageUp','Page up','Scroll a page up (today\'s page: to the top)','global',['Meta+ArrowUp'],{g:'Find and view',at:'chat'}],
['pageDown','Page down','Scroll a page down (today\'s page: to the latest)','global',['Meta+ArrowDown'],{g:'Find and view',at:'chat'}],
['find','Find','Find in the tab in front','global',['Meta+KeyF'],{g:'Find and view',at:'chat'}],
['findNext','Find next','Next match','global',['Meta+KeyG'],{g:'Find and view',at:'chat'}],
['findPrev','Find previous','Previous match','global',['Meta+Shift+KeyG'],{g:'Find and view',at:'chat'}],
['searchAll','Search everywhere','Search every tab','global',['Meta+Shift+KeyF'],{g:'Find and view',at:'frame'}],
['textBigger','Text bigger','Text size (Auto in Settings)','global',['Meta+Equal','Meta+Shift+Equal'],{g:'Find and view',at:'frame'}],
['textSmaller','Text smaller','Text size (Auto in Settings)','global',['Meta+Minus'],{g:'Find and view',at:'frame'}],
['textReset','Text size reset','Back to the automatic size','global',['Meta+Digit0'],{g:'Find and view',at:'frame'}],
['clear','Clear screen','Clear the terminal in front','global',['Meta+KeyK'],{g:'Find and view',at:'chat'}],
['files','Files','Show / hide Files (the inspector Files tab)','global',['Meta+KeyE'],{g:'Phi',at:'frame',menu:true}],
['crop','Crop','Snip: drag a box, it lands in the message box','global',['Meta+Shift+KeyX'],{g:'Phi',at:'chat',menu:true}],
['clip','Mac clipboard','Copy what the Mac copied (a terminal: paste it)','global',['Meta+Shift+KeyV'],{g:'Phi',at:'chat',menu:true}],
['save','Save','Save the open file','global',['Meta+KeyS'],{g:'Phi',at:'chat'}],
['stop','Stop Pi','Stop Pi while it works','global',['Meta+Period'],{g:'Phi',at:'chat'}],
['cover','Cover the Mac','Cover the Mac screen on / off','global',['Ctrl+Alt+KeyC'],{g:'Phi',at:'frame'}],
['awake','Keep awake','Keep the Mac awake on / off','global',['Ctrl+Alt+KeyW'],{g:'Phi',at:'frame'}],
['nextModel','Next model','Next / previous model, like Pi (chat)','global',['Ctrl+KeyP','Ctrl+Shift+KeyP'],{g:'Chat',at:'chat'}],
['voice','Voice input','Voice input, even while typing (chat)','global',['Ctrl+KeyM'],{g:'Chat',at:'chat'}],
['attach','Attach a photo','Attach a photo, even while typing (chat)','global',['Ctrl+KeyU'],{g:'Chat',at:'chat'}],
['expandAll','Expand all','Expand / fold every tool output (chat)','global',['Ctrl+KeyO'],{g:'Chat',at:'chat'}],
['model','Model','Model','composer',['Ctrl+KeyL']],
['clearBox','Clear the box','Clear the box','composer',['Ctrl+KeyC']],
['thinking','Thinking','Cycle thinking','composer',['Shift+Tab']],
['send','Send','Send','reserved',['Mod+Enter']],
['newline','New line','New line in the message box','reserved',['Shift+Enter']],
['listDown','Down in a list','Next row in the session switcher','list',['Ctrl+KeyN']],['listUp','Up in a list','Previous row in the session switcher','list',['Ctrl+KeyP']],
['escape','Esc','Stop typing (read mode), close the top layer; stops Pi while it works','reserved',['Escape']],['pageKeys','Space, ⇧Space','Page down / up','reserved',['Space','Shift+Space']],
['readSessions','Sessions','Sessions','read',['KeyS']],['readSwitch','Switch session','Switch session','read',['KeyP']],['readFiles','Files','Files','read',['KeyF']],
['readModel','Model','Model','read',['KeyM']],['readAdd','Add menu','Add menu (photo, reload, new chat, compact)','read',['KeyA','Shift+Equal']],['readAttach','Attach a photo','Attach a photo','read',['KeyU']],
['readVoice','Voice input','Voice input','read',['KeyV']],['readNew','New session','New session','read',['KeyN']],['readEdit','Edit','Edit the open file','read',['KeyE']],
['readType','Type','Type a message','read',['KeyI','Enter','Slash']],['readHelp','Keys','This list','read',['Shift+Slash']],
].map(keyRow);
/* A plugin piece adds its own rows with keyAdd(after, row). */
function keyRow([id,label,help,scope,keys,o]){o=o===1||o===true?{menu:true}:o||{};return {id,label,help,scope,keys,g:o.g||'Phi',at:o.at||'frame',fb:o.fb||{},menu:!!o.menu}}
function keyAdd(after,row){KEYMAP.splice(KEYMAP.findIndex(x=>x.id===after)+1,0,keyRow(row));keymapNow=null}
/* A key as the table writes it. e.code first (layout-proof; Shift+F is 'F' in e.key but KeyF in e.code); iPadOS hardware
   keyboards may leave code empty, then e.key (any case), then keyCode for , ; . */
const KEY_NAMES={',':'Comma',';':'Semicolon','.':'Period','=':'Equal','+':'Equal','-':'Minus','_':'Minus','/':'Slash','?':'Slash',' ':'Space','[':'BracketLeft',']':'BracketRight','{':'BracketLeft','}':'BracketRight'};
function keyCode(e){if(e.code&&/^(Key[A-Z]|Digit\d|Arrow|Comma$|Semicolon$|Period$|BracketLeft$|BracketRight$|Equal$|Minus$|Slash$|Enter$|Tab$|Space$|Escape$|Backspace$)/.test(e.code))return e.code;const k=String(e.key||'');
if(/^[a-z]$/i.test(k))return 'Key'+k.toUpperCase();if(/^\d$/.test(k))return 'Digit'+k;if(KEY_NAMES[k])return KEY_NAMES[k];
return {188:'Comma',186:'Semicolon',190:'Period',187:'Equal',189:'Minus',219:'BracketLeft',221:'BracketRight'}[e.keyCode]||k}
/* '?' and '+' are shifted keys even when a browser reports shiftKey false for them. */
function keyCombo(e){return [e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.metaKey&&'Meta',(e.shiftKey||e.key==='?'||e.key==='+'||e.key==='{'||e.key==='}')&&'Shift'].filter(Boolean).concat(keyCode(e)).join('+')}
/* 'Mod+Enter' -> ['Meta+Enter','Ctrl+Enter']; any key -> its modifiers in one order. */
function keyExpand(k){const p=k.split('+'),code=p.pop(),m=new Set(p),out=[];for(const mod of m.has('Mod')?['Meta','Ctrl']:[null]){const s=new Set(m);s.delete('Mod');if(mod)s.add(mod);out.push(['Ctrl','Alt','Meta','Shift'].filter(x=>s.has(x)).concat(code).join('+'))}return out}
/* Where the page runs: Phi.app (every key), iPad / iPhone (iPadOS keeps some ⌘ keys), or a desktop browser. A chat page in a
   new-page tab asks the page around it. */
function keyFrameParent(){try{return window.parent!==window&&window.parent.document.documentElement.dataset.page==='v2'?window.parent:null}catch{return null}}
function keyPlace(){const p=keyFrameParent();if(p?.keyPlace)return p.keyPlace();if(document.documentElement.classList.contains('is-mac-app'))return 'app';
  return /iPad|iPhone/.test(navigator.userAgent)||/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1?'ipad':'browser'}
/* Settings > Keyboard can move a global action to another key (one with ⌘ or ⌃); an override that would collide is ignored.
   Stored as phiShortcuts {id: 'Meta+Shift+KeyG'}; an old 'KeyG' means ⌘⇧G. */
const keyOverride=v=>/^Key[A-Z]$/.test(v||'')?'Meta+Shift+'+v:/^((Ctrl|Alt|Meta|Shift)\+)+[A-Z][A-Za-z0-9]+$/.test(v||'')&&/(Ctrl|Meta)\+/.test(v)?v:'';
function keymap(){let o={};try{o=JSON.parse(localStorage.phiShortcuts||'{}')}catch{}const base=KEYMAP.map(x=>({...x}));
for(const x of base){const want=keyOverride(o[x.id]);if(x.scope!=='global'||!want)continue;const taken=base.some(y=>y!==x&&keyAll(y).some(k=>keyExpand(k).includes(want)));if(!taken)x.keys=[want]}return base}
let keymapNow=null;function keymapReset(){keymapNow=null}
function keyEntries(){return keymapNow||(keymapNow=keymap())}
/* Every key of an entry in every place (the conflict check), and the ones live here. */
const keyAll=x=>[...x.keys,...(x.fb.browser||[]),...(x.fb.ipad||[])];
function keysHere(x,place=keyPlace()){return [...x.keys,...(x.fb[place]||[])]}
/* The one key to show for an entry here: a fallback when this place keeps the key for itself. */
function keyShown(x,place=keyPlace()){const keeps=place==='ipad'?IPAD_KEEPS:place==='browser'?BROWSER_KEEPS:[];const k=x.keys[0];return keeps.includes(keyExpand(k)[0])&&x.fb[place]?.[0]||k}
/* In a terminal only ⌘ keys and this place's ⌃⇧ fallbacks are app keys; other ⌃ keys go to the terminal (iPad ⌃W stays the
   shell's delete-word there; ⌃⇧W closes the tab). */
function keyMatch(e,scope,terminal=false){const c=keyCombo(e),place=keyPlace();return keyEntries().find(x=>(!scope||x.scope===scope)&&keysHere(x,place).some(k=>keyExpand(k).includes(c)&&(!terminal||c.includes('Meta')||(x.fb[place]||[]).includes(k)&&c.includes('Shift'))))?.id||''}
function keyIs(e,id){const c=keyCombo(e),x=keyEntries().find(y=>y.id===id);return !!x&&keysHere(x).some(k=>keyExpand(k).includes(c))}
const KEY_SIGNS=[['Ctrl+','⌃'],['Alt+','⌥'],['Shift+','⇧'],['Meta+','⌘'],['Mod+','⌘']];
const KEY_GLYPHS={Comma:',',Semicolon:';',Period:'.',Equal:'+',Minus:'−',Slash:'/',BracketLeft:'[',BracketRight:']',Enter:'↩',Escape:'Esc',Space:'Space',Tab:'⇥',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Backspace:'⌫'};
/* 'Ctrl+Meta+ArrowUp' -> '⌃⌘↑' (Apple's order: ⌃⌥⇧⌘). */
function keyText(k){const p=keyExpand(k)[0].split('+'),code=p.pop();return KEY_SIGNS.filter(([m])=>p.includes(m.slice(0,-1))).map(x=>x[1]).join('')+(KEY_GLYPHS[code]||code.replace(/^Key|^Digit/,''))}
function keyLabel(id){const x=keyEntries().find(y=>y.id===id);return x?keyText(keyShown(x)):''}
/* Every pair of actions that share a shortcut (the test runs this; it must stay empty). */
function keyConflicts(table=keyEntries()){const seen=new Map(),bad=[];for(const x of table)for(const k of keyAll({fb:{},...x}))for(const c of keyExpand(k)){const s=x.scope==='read'||x.scope==='list'?x.scope:'mod';const key=s+':'+c;if(seen.has(key)&&seen.get(key)!==x.id)bad.push(c+': '+seen.get(key)+' and '+x.id);else seen.set(key,x.id)}return bad}
/* Actions register here: each page its own keyRun[id] for the same ids. One dispatcher, first of all key handlers (window,
   capture). An action that returns false did not apply (the key goes on to the page). keyRunAt: the page's hand-off for an
   entry ('frame' -> the new page around a chat tab; 'chat' -> the chat tab in front), set by the new page. */
const keyRun={};
function keyDispatch(id,e){const x=keyEntries().find(y=>y.id===id);if(!x)return false;const p=x.at==='frame'&&keyFrameParent();
  if(p?.keyDispatch&&p.keyDispatch(id,e))return true;const f=keyRun[id];if(!f)return false;return f(e)!==false}
/* The page around a framed chat page and the chat page itself reach each other through these. */
if(typeof window==='object'&&window){window.keyDispatch=keyDispatch;window.keyPlace=keyPlace}
/* A key event made from a table key: the palette runs an action as if its key was pressed. */
function keyEvent(k){const p=keyExpand(k)[0].split('+'),code=p.pop(),key=code.replace(/^Key|^Digit/,'').toLowerCase();
  return {type:'keydown',code,key:KEY_GLYPHS[code]&&code.startsWith('Arrow')?code:key,ctrlKey:p.includes('Ctrl'),altKey:p.includes('Alt'),metaKey:p.includes('Meta'),shiftKey:p.includes('Shift'),target:document.activeElement||document.body,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}}}
/* Command palette (⌘⇧P, core/js/16-palette.ts): every global action this page has, with its key here. */
function keyPaletteItems(){return keyEntries().filter(x=>x.scope==='global'&&x.id!=='palette'&&x.id!=='tabN'&&(keyRun[x.id]||(x.at==='frame'&&keyFrameParent())))
  .map(x=>({id:x.id,title:x.label,section:x.g,hotkey:keyText(keyShown(x)),handler:()=>keyDispatch(x.id,keyEvent(x.keys[0]))}))}
keyRun.palette=()=>{if(typeof paletteOpen!=='function')return false;if(typeof paletteOpenNow==='function'&&paletteOpenNow())return void paletteClose();void paletteOpen(keyPaletteItems())};
/* Inside a terminal (ghostty's or xterm's input) or a terminal tab. */
const keyInTerminal=()=>!!document.activeElement?.closest?.('.term.kind-terminal,.xterm,.vterm');
if(typeof addEventListener==='function')addEventListener('keydown',e=>{if(e.isComposing||e.keyCode===229)return;const box=document.getElementById('input'),typing=document.activeElement?.closest?.('textarea,input');
let id=keyMatch(e,'global',keyInTerminal());if(!id&&box&&typing===box)id=keyMatch(e,'composer');if(!id||!keyDispatch(id,e))return;e.preventDefault();e.stopImmediatePropagation()},true);
`;
