// Phone page script, verbatim, in page order.
// brook 11-25 (CHANGELOG 11-25 workspace): page state for the workspace: open tabs and the focused tab per session, inspector open.
// Per device (localStorage phiWs). The inspector and the tabs never call each other: both read this state and send it the
// four events open, focus, close, toggleInspector; every change repaints all watchers (wsWatch).
export default String.raw`/* brook 12-20: the one rule for "inspector is an overlay": viewport under 1000 px (iPhone and iPad portrait); 1000 px and up it docks as a column. */const inspOverlay=()=>matchMedia('(max-width:999px)').matches;/* brook 12-08: no saved choice = inspector open where it docks beside the chat; as an overlay a fresh page never opens it by itself (a saved open from the wide layout must not cover the chat). */const wsWide=()=>!inspOverlay();let wsState=(()=>{try{const v=JSON.parse(localStorage.phiWs||'{}');return {tabs:v.tabs||{},focus:v.focus||{},insp:wsWide()&&('insp' in v?!!v.insp:true),inspTab:v.inspTab||'',split:v.split||null}}catch{return {tabs:{},focus:{},insp:wsWide(),inspTab:'',split:null}}})();const wsWatchers=[];
function wsWatch(f){wsWatchers.push(f)}
function wsSave(){try{localStorage.phiWs=JSON.stringify(wsState)}catch{}}
function wsChanged(){wsSave();for(const f of wsWatchers)try{f()}catch(e){console.warn(e)}}
const wsKey=(kind,id)=>kind+':'+id;
/* brook 11-26 split: pane A keeps tabs under the session id, pane B under 'b:'+id; the focused pane's store is the one every event acts on. */function wsSk(sid){return wsState.split?.focus==='b'?'b:'+sid:sid}
/* The session's tabs: its chat always first, then what was opened. */function wsTabs(sid=current?.id,sk=wsSk(sid)){return [{kind:'chat',id:'',key:'chat'}].concat((wsState.tabs[sk]||[]).map(t=>({...t,key:wsKey(t.kind,t.id)})))}
function wsFocused(sid=current?.id,sk=wsSk(sid)){const k=wsState.focus[sk],l=wsTabs(sid,sk);return l.find(t=>t.key===k)||l[0]}
const ws={
/* Opening something already open focuses its tab; no duplicates. preview: the one tab that the next file reuses, in its place, until
   it is kept. over: the key of the tab it takes the place of (a browser tab that goes to another address). On an iPhone a file covers the inspector, so the inspector stays open under it. */
open(kind,id,title,preview,over){const sid=current?.id;if(!sid)return;const sk=wsSk(sid),list=wsState.tabs[sk]||(wsState.tabs[sk]=[]);if(!list.some(t=>t.kind===kind&&t.id===id)){const tab={kind,id,title:String(title||id).slice(0,60)},at=over?list.findIndex(t=>wsKey(t.kind,t.id)===over):preview?list.findIndex(t=>t.preview):-1;if(preview)tab.preview=true;if(at<0)list.push(tab);else list[at]=tab}wsState.focus[sk]=wsKey(kind,id);if(inspOverlay()&&!(kind==='file'&&filePhone()))wsState.insp=false;wsChanged()},
keep(key,sid=current?.id){let any=false;for(const sk of [sid,'b:'+sid])for(const t of wsState.tabs[sk]||[])if(t.preview&&wsKey(t.kind,t.id)===key){delete t.preview;any=true}if(any)wsChanged()},
focus(key){const sid=current?.id;if(!sid)return;wsState.focus[wsSk(sid)]=key;wsChanged()},
/* false: what is in the tab asked and was told to stay (hook tabClose). */
close(key){const sid=current?.id;if(!sid||key==='chat')return;if(hooks.run('tabClose',sid,key)===false)return false;const sk=wsSk(sid);wsState.tabs[sk]=(wsState.tabs[sk]||[]).filter(t=>wsKey(t.kind,t.id)!==key);if(!wsState.tabs[sk].length)delete wsState.tabs[sk];if(wsState.focus[sk]===key)delete wsState.focus[sk];wsChanged();return true},
toggleInspector(on){inspGo(on===undefined?{type:'inspector'}:on?{type:'open'}:{type:'close'})}};
/* brook 12-04 ("the panel/inspector state as a small explicit state machine"): state = closed | open(tab); tab = one of
   INSP_TABS, the configured tabs (inspector.tabs, 36b) in order; an unknown or old tab ('work') is the first one. Events: inspector (⌘⇧I: show the last tab, or close), toggle(tab) (⌘⇧F Files: open on that tab, or close
   when it is the one shown), tab(t) (a tab click), open(t?) and close. The state lives in wsState.insp + wsState.inspTab. */
const INSP_TABS=['info','files'];
function inspStep(s,ev){const last=INSP_TABS.includes(s.tab)?s.tab:INSP_TABS[0],t=INSP_TABS.includes(ev.tab)?ev.tab:last;
switch(ev.type){case 'inspector':return s.open?{open:false,tab:last}:{open:true,tab:last};
case 'toggle':return s.open&&last===t?{open:false,tab:last}:{open:true,tab:t};
case 'tab':case 'open':return {open:true,tab:t};
case 'close':return {open:false,tab:last};default:return {open:!!s.open,tab:last}}}
/* Rotating column -> overlay closes it (it would cover the chat). */matchMedia('(max-width:999px)').addEventListener?.('change',e=>{if(e.matches&&wsState.insp){wsState.insp=false;wsChanged()}});
function inspGo(ev){const n=inspStep({open:wsState.insp,tab:wsState.inspTab},ev);wsState.insp=n.open;wsState.inspTab=n.tab;wsChanged()}
`;
