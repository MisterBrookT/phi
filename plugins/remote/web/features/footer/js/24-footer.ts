// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`function renderPiFooter(){renderPhoneWaits();const f=$('piFooter');if(!f)return;if(newChat){f.hidden=false;f.innerHTML='<div class="pf-row"><button type="button" class="pf-path pf-folder" data-new-folder aria-label="Folder: '+esc(newChat.path||'choose')+'">'+esc(newChat.path?shortPath(newChat.path):'Choose folder')+'</button>'+(newChat.models.length?'<button type="button" class="pf-model" data-new-model-open>'+esc(autoModelName(newChat))+'</button>':'')+'</div>';return}f.hidden=!current;if(!current)return;
/* brook 11-11: one footer model on every screen (core/screen-state.ts phoneFooter): line 1 path,
   line 2 metrics | notices (talk, health, "4u N held") | model. */
const fs=current.footer||{};f.classList.toggle('talk',!!fs.notices);const sess=sessions.find(x=>x.id===current.id)||{};
f.innerHTML=piFooterHtml(fs,sess.cwd||current.cwd||'')}
/* Pure: the footer's two rows from the Mac's phoneFooter() fields and the folder; any other field (pins, state, memory) is ignored (brook 11-27: tested without a browser). */
function piFooterHtml(fs,cwd){const notices=fs.notices;return '<div class="pf-row"><span class="pf-path">'+esc(shortPath(cwd))+'</span></div><div class="pf-row"><span class="pf-stat">'+esc(fs.metrics||'')+'</span>'+/* brook 12-16: the notices (the evening moon) sit outside the truncating counts, so at 402 the counts shorten and the moon stays. */(notices?'<span class="pf-talk pf-notices">'+esc(notices)+'</span>':'')+'<button type="button" class="pf-model" data-pf-model>'+/* brook 11-10 (core step 4e): the model label is the Mac's shipped one only, no rebuild here. */esc(fs.right||'')+'</button></div>'}
document.addEventListener('click',e=>{if(e.target.closest('[data-pf-model]'))openModel();if(e.target.closest('[data-new-folder]'))folders('',true);if(e.target.closest('[data-new-model-open]'))newModelSheet()});
/* Snip (Snipaste-like, inside Phi): ⌘⇧X or the Snip key, drag a box over anything on this page, release.
   The area becomes an image in the message box (plus what is under it, as text), ready for a note and Enter.
   The page renders itself to a picture (SVG foreignObject of the live DOM + its styles); if the browser refuses,
   the note still says exactly which elements and sizes were boxed, so Pi can find them. */
async function snipRender(r){const z=1,css=[...document.querySelectorAll('style')].map(x=>x.textContent).join('\n');
const root=document.documentElement.cloneNode(true);root.querySelectorAll('script,#snipLayer').forEach(x=>x.remove());
for(const [a,b] of [[document.querySelectorAll('textarea'),root.querySelectorAll('textarea')]])a.forEach((t,i)=>{if(b[i])b[i].textContent=t.value});
const sc=document.querySelectorAll('[class],[id]'),cl=root.querySelectorAll('[class],[id]');sc.forEach((e,i)=>{const c=cl[i];if(c&&(e.scrollTop||e.scrollLeft)){for(const k of c.children)if(k.style)k.style.transform='translate('+(-e.scrollLeft)+'px,'+(-e.scrollTop)+'px)'}});
`;
