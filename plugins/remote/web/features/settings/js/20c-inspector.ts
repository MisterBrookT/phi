// Phone page script, verbatim, in page order.
// brook 12-13 (inspector PR 3): Settings > Inspector lists the tabs (config.json inspector.tabs); per tab the known sections
// with a checkbox and up/down; add, rename, remove a tab. Each change saves at once (POST /api/inspector) and the inspector repaints.
export default String.raw`let inspEdit=null;
/* Known sections: those the page draws (data-insp-sec), in page order. */
const inspKnown=()=>[...new Set([...document.querySelectorAll('#inspWork>section[data-insp-sec]')].map(s=>s.dataset.inspSec))];
const inspSecName=k=>document.querySelector('#inspWork>section[data-insp-sec="'+k+'"]')?.getAttribute('aria-label')||k;
function inspSetHtml(){const tabs=inspEdit||inspCfg,known=inspKnown();return tabs.map((t,i)=>{const order=[...t.sections.filter(k=>known.includes(k)),...known.filter(k=>!t.sections.includes(k))];
return '<div class="set-row insp-set-tab" data-ti="'+i+'"><input aria-label="Tab name" data-is="name" value="'+esc(t.name)+'"><button type="button" data-is="del" aria-label="Remove tab '+esc(t.name)+'"'+(tabs.length<2?' disabled':'')+'>Remove</button></div>'+order.map(k=>{const on=t.sections.includes(k),j=t.sections.indexOf(k);
return '<div class="set-row insp-set-sec" data-ti="'+i+'" data-k="'+esc(k)+'"><label><input type="checkbox" data-is="on"'+(on?' checked':'')+'> '+esc(inspSecName(k))+'</label><span><button type="button" data-is="up" aria-label="Move up"'+(!on||j<1?' disabled':'')+'>↑</button><button type="button" data-is="down" aria-label="Move down"'+(!on||j>=t.sections.length-1?' disabled':'')+'>↓</button></span></div>'}).join('')}).join('')+'<div class="set-row"><button type="button" data-is="add">Add tab</button></div>'}
async function inspSave(){const tabs=inspEdit;inspApply(tabs);const el=$('inspSetRows');if(el)el.innerHTML=inspSetHtml();try{await api('/api/inspector',{method:'POST',body:JSON.stringify({tabs})})}catch(err){composerStatus(err.message||'Not saved')}}
document.addEventListener('click',e=>{const b=e.target.closest('#inspSetRows [data-is]');if(!b||b.dataset.is==='name')return;inspEdit=structuredClone(inspEdit||inspCfg);const r=b.closest('[data-ti]'),t=r&&inspEdit[+r.dataset.ti],k=r?.dataset.k,a=t?.sections;
switch(b.dataset.is){case 'add':inspEdit.push({name:'Tab '+(inspEdit.length+1),icon:'list',sections:[]});break;case 'del':inspEdit.splice(+r.dataset.ti,1);break;
case 'on':if(a.includes(k))a.splice(a.indexOf(k),1);else a.push(k);break;case 'up':case 'down':{const j=a.indexOf(k),n=j+(b.dataset.is==='up'?-1:1);if(j<0||n<0||n>=a.length)return;[a[j],a[n]]=[a[n],a[j]];break}}void inspSave()});
document.addEventListener('change',e=>{const i=e.target.closest?.('#inspSetRows [data-is="name"]');if(!i||!i.value.trim())return;inspEdit=structuredClone(inspEdit||inspCfg);inspEdit[+i.closest('[data-ti]').dataset.ti].name=i.value.trim().slice(0,40);void inspSave()});
`;
