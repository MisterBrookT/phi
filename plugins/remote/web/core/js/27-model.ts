// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`const SHORT_MODELS=8;
function renderModel(){hooks.run('model');/* brook 11-25 workspace (features/workspace) repaints with every snapshot. */if(typeof wsPaint==='function')wsPaint();renderPiFooter();renderHelpers();renderTodos();if(!ncBox.hidden&&!newChat)ncPaint()}
/* What the model menu chooses for: the new chat, or the open session (one that lists no models has only its Auto). */
const modelSource=()=>newChat?{models:newChat.models,chosen:newChat.model,scoped:newChat.from?.scopedModels}:{models:(current.models||[{id:autoModelId(),name:autoModelName(current)}]).filter(m=>!m.missing),chosen:current.selectedModel||current.model?.id,scoped:current.scopedModels};
/* The menu's list without a search, brook 2026-12-28: Auto, his own models (models.yaml's roles, then Pi's scope), those used
   lately; at most SHORT_MODELS, the chosen one always among them. A Mac with no more models than that shows them all. */
function shortModels({models,chosen,scoped}){const by=new Map(models.map(m=>[m.id,m])),ids=[autoModelId(models),...ownModels().models,...(scoped||[]).map(m=>m.id),...ncStored('phiLately',[]),...(models.length>SHORT_MODELS?[]:by.keys())];
const list=[...new Set(ids)].filter(id=>by.has(id)).slice(0,SHORT_MODELS);if(by.has(chosen)&&!list.includes(chosen))list.splice(SHORT_MODELS-1,1,chosen);return list.map(id=>by.get(id))}
const usedModel=id=>{if(id)ncKeep('phiLately',[id,...ncStored('phiLately',[]).filter(x=>x!==id)].slice(0,SHORT_MODELS))};
/* The roles' models as the Mac last told them (hub/model-roles.ts), so the menu opens without waiting; read again at each opening. */
const ownModels=()=>({available:false,models:[],...ncStored('phiOwnModels',{})});
async function readOwnModels(){const was=JSON.stringify(ownModels());try{const r=await pageApi('getModelRoles');ncKeep('phiOwnModels',{available:r?.available===true,models:r?.models||(r?.available?ownModels().models:[])})}catch{return}if(!ncBox.hidden&&ncKind==='model'&&JSON.stringify(ownModels())!==was){if(!ncFind.value)ncAt=Math.max(0,ncRows().findIndex(r=>r.on));ncPaint()}}
/* The open session's model or thinking level. False: not changed, and the composer says why. */
async function setSession(action,value){const s=current;if(!s)return false;if(s.busy){composerStatus(BUSY);return false}
try{await sessionApi('action',[s.id],'',{body:JSON.stringify({action,value})});if(action==='model')usedModel(value);return true}catch(err){composerStatus(err.message||'Could not change the model');return false}}
// Rewind: pick an earlier message; Pi goes back to just before it and the text returns to the composer to edit.
function showRewind(){const list=(current?.rewinds||[]).slice().reverse();sheet('Rewind to',list.length?list.map(r=>'<button type="button" class="setting-row" data-rewind="'+esc(r.id)+'">'+esc(r.text.length>140?r.text.slice(0,140)+'…':r.text)+'</button>').join(''):'<p class="empty">No earlier messages</p>')}
async function rewindTo(id){const r=(current?.rewinds||[]).find(x=>x.id===id);if(!r)return;if(!confirm('Rewind to this message? Later turns stay saved in the session tree.'))return;sheet('');try{await sessionApi('action',[current.id],'',{body:JSON.stringify({action:'rewind',value:id})});const el=$('input');el.value=r.text;el.dispatchEvent(new Event('input'));el.focus({preventScroll:true});composerStatus('')}catch(err){composerStatus(err.message||'Could not rewind')}}
$('sheetBody').addEventListener('click',e=>{const b=e.target.closest('[data-rewind]');if(b){e.stopPropagation();void rewindTo(b.dataset.rewind)}},true);
/* Auto as the session's own list names it (phi-auto, or pi-auto after pi-x's rename). */
const isAutoId=id=>/^(phi|pi)-auto\/auto$/.test(id);
function autoModelId(models){return models?.find(m=>isAutoId(m.id))?.id||'phi-auto/auto'}
function autoModelName(c){return c?.models?.find(m=>m.id===autoModelId(c.models))?.name||(c?.model?.name?'Auto: '+c.model.name:'Auto')}
$('actions').onclick=e=>{const b=e.target.closest('[data-action]');if(b)runAction(b.dataset.action)};
`;
