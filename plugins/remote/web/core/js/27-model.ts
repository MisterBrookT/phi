// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`let pickerScope='all';
function renderModel(){hooks.run('model');/* brook 11-25 workspace (features/workspace) repaints with every snapshot. */if(typeof wsPaint==='function')wsPaint();renderPiFooter();renderHelpers();renderTodos();const m=current?.model;for(const b of document.querySelectorAll('#sessionActions button'))b.disabled=!current||!!current.busy;if(!m)return;
const scoped=pickerScope==='scoped',models=scoped?(current.scopedModels||[]):(current.models||[{id:autoModelId(),name:autoModelName(current)}]);
$('modelList').innerHTML='<div role="group" aria-label="Model scope"><button type="button" data-model-scope="all" aria-pressed="'+!scoped+'">All</button><button type="button" data-model-scope="scoped" aria-pressed="'+scoped+'">Scoped</button></div>'+(models.length?models.map(x=>'<button type="button" role="menuitemradio" data-model="'+esc(x.id)+'" aria-checked="'+(x.id===(current.selectedModel||current.model?.id))+'"><b>'+esc(x.name||x.id)+'</b></button>').join(''):'<p class="empty">No scoped models</p>');
$('levelList').innerHTML=(current.thinkingLevels||[]).map(l=>'<button type="button" role="menuitemradio" data-level="'+esc(l)+'" aria-checked="'+(l===current.thinking)+'">'+esc(l)+'</button>').join('');
for(const b of document.querySelectorAll('#modelSheet button'))b.disabled=!!current.busy}
// Rewind: pick an earlier message; Pi goes back to just before it and the text returns to the composer to edit.
function showRewind(){const list=(current?.rewinds||[]).slice().reverse();sheet('Rewind to',list.length?list.map(r=>'<button type="button" class="setting-row" data-rewind="'+esc(r.id)+'">'+esc(r.text.length>140?r.text.slice(0,140)+'…':r.text)+'</button>').join(''):'<p class="empty">No earlier messages</p>')}
async function rewindTo(id){const r=(current?.rewinds||[]).find(x=>x.id===id);if(!r)return;if(!confirm('Rewind to this message? Later turns stay saved in the session tree.'))return;sheet('');try{await sessionApi('action',[current.id],'',{body:JSON.stringify({action:'rewind',value:id})});const el=$('input');el.value=r.text;el.dispatchEvent(new Event('input'));el.focus({preventScroll:true});composerStatus('')}catch(err){composerStatus(err.message||'Could not rewind')}}
$('sheetBody').addEventListener('click',e=>{const b=e.target.closest('[data-rewind]');if(b){e.stopPropagation();void rewindTo(b.dataset.rewind)}},true);
function showModel(open){if(open)loadAccounts(true);$('modelSheet').hidden=!open;$('modelShade').hidden=!open;if(open)renderModel()}
/* brook 12-04: no model button in the composer; the + menu's Model and the strip's model text open this. */
function openModel(){if(newChat)return newModelSheet();if(current)showModel($('modelSheet').hidden)}
/* Auto as the session's own list names it (phi-auto, or pi-auto after pi-x's rename). */
function autoModelId(models){return models?.find(m=>/^(phi|pi)-auto\/auto$/.test(m.id))?.id||'phi-auto/auto'}
function autoModelName(c){return c?.models?.find(m=>m.id===autoModelId(c.models))?.name||(c?.model?.name?'Auto: '+c.model.name:'Auto')}
function newModelSheet(){sheet('Model','<button type="button" data-new-model="'+esc(autoModelId(newChat?.models))+'" aria-checked="true"><b>'+esc(autoModelName(newChat))+'</b></button>')}
document.addEventListener('click',e=>{const b=e.target.closest('[data-new-model]');if(!b||!newChat)return;newChat.model=b.dataset.newModel;try{localStorage.phiLastModel=newChat.model}catch{}sheet('');paintNewChat();$('input').focus({preventScroll:true})});$('modelShade').onclick=()=>showModel(false);
$('modelSheet').onclick=async e=>{const scope=e.target.closest('[data-model-scope]');if(scope){pickerScope=scope.dataset.modelScope;renderModel();return}const a=e.target.closest('[data-action]');if(a){runAction(a.dataset.action);return}const b=e.target.closest('[data-model],[data-level]');if(!b||!current)return;if(current.busy){composerStatus('Pi is working. Stop it or wait, then try again.');return}
const body=b.dataset.model?{action:'model',value:b.dataset.model}:{action:'thinking',value:b.dataset.level};
try{await sessionApi('action',[current.id],'',{body:JSON.stringify(body)});if(b.dataset.model)showModel(false)}catch(err){composerStatus(err.message||'Could not change the model')}};
$('actions').onclick=e=>{const b=e.target.closest('[data-action]');if(b)runAction(b.dataset.action)};
`;
