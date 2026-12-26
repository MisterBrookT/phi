// Phone page script, verbatim, in page order.
// brook 12-13 (inspector PR 3): Settings > Inspector lists the tabs; per tab the known sections with a checkbox and up/down; add,
// rename, move, remove a tab. brook 12-27: each change is one action for the hub (inspAct, 36b), never the list this page has.
export default String.raw`function inspSetHtml(note){const known=inspKnown(),info=inspInfoTab(inspCfg),step=(is,off)=>'<button type="button" data-is="'+is+'" aria-label="Move '+is+'"'+(off?' disabled':'')+'>'+(is==='up'?'↑':'↓')+'</button>';
return inspCfg.map((t,i)=>{const at=' data-tab="'+esc(t.name)+'"',order=[...t.sections.filter(k=>known.includes(k)),...known.filter(k=>!t.sections.includes(k))];
return '<div class="set-row insp-set-tab"'+at+'><input aria-label="Tab name" data-is="name" value="'+esc(t.name)+'">'+step('up',!i)+step('down',i===inspCfg.length-1)+'<button type="button" data-is="del" aria-label="Remove tab '+esc(t.name)+'"'+(t===info?' disabled':'')+'>Remove</button></div>'+order.map(k=>{const j=t.sections.indexOf(k),on=j>=0;
return '<div class="set-row insp-set-sec"'+at+' data-k="'+esc(k)+'"><label><input type="checkbox" data-is="on"'+(on?' checked':'')+'> '+esc(inspSecName(k))+'</label><span>'+step('up',j<1)+step('down',!on||j>=t.sections.length-1)+'</span></div>'}).join('')}).join('')+'<div class="set-row"><button type="button" data-is="add">Add tab</button><small class="set-desc" role="status">'+esc(note||'')+'</small></div>'}
/* Drawn again after every change, also another device's: a name being typed stays as typed (taking its field
   away fires change, which must not save the half). */
let inspPainting=false;
function inspSetPaint(note){const el=$('inspSetRows');if(!el)return;const f=document.activeElement,typing=f?.matches?.('#inspSetRows [data-is="name"]')&&f.value!==f.defaultValue&&{tab:f.closest('[data-tab]').dataset.tab,value:f.value,at:f.selectionStart};
inspPainting=true;el.innerHTML=inspSetHtml(note);inspPainting=false;const i=typing&&[...el.querySelectorAll('[data-is="name"]')].find(x=>x.defaultValue===typing.tab);if(i){i.value=typing.value;i.focus();i.setSelectionRange(typing.at,typing.at)}}
const inspSet=action=>inspAct(action).catch(err=>inspSetPaint(err.message||'Not saved'));
document.addEventListener('click',e=>{const b=e.target.closest('#inspSetRows [data-is]');if(!b||b.dataset.is==='name')return;const r=b.closest('[data-tab]'),tab=r?.dataset.tab,section=r?.dataset.k;
switch(b.dataset.is){case 'add':return void inspSet({do:'add',name:'Tab '+(inspCfg.length+1),icon:'list'});case 'del':return void inspSet({do:'remove',tab});case 'on':return void inspSet({do:'section',tab,section,on:b.checked});default:void inspSet({do:'move',tab,section,by:b.dataset.is==='up'?-1:1})}});
document.addEventListener('change',e=>{const i=e.target.closest?.('#inspSetRows [data-is="name"]');if(i&&!inspPainting&&i.value.trim())void inspSet({do:'rename',tab:i.closest('[data-tab]').dataset.tab,name:i.value.trim().slice(0,40)})});
`;
