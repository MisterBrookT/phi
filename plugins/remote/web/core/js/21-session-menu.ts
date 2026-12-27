// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`function sessionMenu(id){const s=sessions.find(x=>x.id===id);if(!s)return;sheet(s.name,'<button type="button" data-close="'+esc(id)+'"><b>Close</b><small>Quit this Pi on the Mac, like /quit. The chat stays saved.</small></button><button type="button" data-delete="'+esc(id)+'"><b>Delete</b><small>Quit and delete its saved session file.</small></button>')}
async function closeSession(id,del){const s=sessions.find(x=>x.id===id);if(!s)return sheet('');if(s.busy){sheet('');composerStatus('Pi is working. Stop it or wait, then try again.');return}
sheet('');if(!confirm(del?'Delete "'+s.name+'"? Pi quits and its saved session file is removed.':'Close "'+s.name+'"? Pi quits on the Mac; the chat stays saved.'))return;
try{await sessionApi('action',[id],'',{body:JSON.stringify({action:del?'delete':'close'})});composerStatus('')}catch(err){composerStatus(err.message||'Could not close')}}
if(openOnLoad)hooks.run('openOnLoad',openOnLoad);
$('sheetBody').onclick=e=>{const b=e.target.closest('button');if(b?.dataset.close)closeSession(b.dataset.close,false);else if(b?.dataset.delete)closeSession(b.dataset.delete,true)};
function composerStatus(text){if(text&&linkErrRe.test(String(text))){linkNote(String(text));text=''}else if(/^Not sent/.test($('connection')?.dataset.note||''))linkNote('');$('composerStatus').textContent=text;$('composerStatus').hidden=!text}
`;
