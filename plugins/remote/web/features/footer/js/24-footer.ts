// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`function renderPiFooter(){renderPhoneWaits();const f=$('piFooter');if(!f)return;if(newChat){f.hidden=false;f.innerHTML='<div class="pf-row"><button type="button" class="pf-path pf-folder" data-new-folder aria-label="Folder: '+esc(newChat.path||'choose')+'">'+esc(newChat.path?shortPath(newChat.path):'Choose folder')+'</button>'+(newChat.models.length?'<button type="button" class="pf-model" data-new-model-open>'+esc(autoModelName(newChat))+'</button>':'')+'</div>';return}f.hidden=!current;if(!current)return;
/* brook 11-11: one footer model on every screen (core/screen-state.ts phoneFooter). brook 12-20: ONE line like the TUI
   (phi-personal plugins/footer footerLine): left cwd (branch) stats context, notices; right model thinking. */
const fs=current.footer||{};f.classList.toggle('talk',!!fs.notices);const sess=sessions.find(x=>x.id===current.id)||{};
f.innerHTML=piFooterHtml(fs,sess.cwd||current.cwd||'',piFooterCols(f))}
/* Columns the footer row holds, from its width and one monospace character's width. */
let pfCharW=0;function piFooterCols(f){if(!pfCharW){const m=document.createElement('span');m.className='pf-measure';m.textContent='0'.repeat(50);f.appendChild(m);pfCharW=m.getBoundingClientRect().width/50||8;m.remove()}return Math.max(1,Math.floor(f.clientWidth/pfCharW)-1)}
addEventListener('resize',()=>{if(current&&!newChat)renderPiFooter()});
/* Pure: which pieces fit in cols columns. Pieces go in the TUI's order (phi-personal #113): the provider, the other stats,
   the branch, the cwd shortens from the left with … and goes, then the context; brook 12-16: the notices (the evening moon)
   stay until only the model is left; the model goes last. Groups sit 2 columns apart, the model at least 2 from the left. */
function piFooterLine(fs,cwd,cols){const pm=/^(.*?)\s+(\([^()]*\))$/.exec(fs.path||'');let path=pm?pm[1]:(fs.path||shortPath(cwd)),branch=pm?pm[2]:'';
const toks=(fs.metrics||'').split(/\s+/).filter(Boolean),context=toks.find(t=>/%\//.test(t))||'',stats=toks.filter(t=>t!==context).join(' ');
const right=fs.right||'',model=right.replace(/^\([^()]*\)\s+/,''),notices=fs.notices||'';
const len=x=>[...x].length;let s={right,stats:true,branch:true,cwd:path,context:true,notices:true};
const pieces=x=>({path:[x.cwd,x.branch?branch:''].filter(Boolean).join(' '),stats:[x.stats?stats:'',x.context?context:''].filter(Boolean).join(' '),notices:x.notices?notices:'',model:x.right});
const width=x=>{const p=pieces(x),l=[p.path,p.stats,p.notices].filter(Boolean);return l.reduce((n,y)=>n+len(y),0)+2*Math.max(0,l.length-1)+(l.length&&p.model?2:0)+len(p.model)};
const steps=[x=>x,x=>({...x,right:model}),x=>({...x,stats:false}),x=>({...x,branch:false}),x=>{if(!x.cwd)return x;let t=x.cwd;while(len(t)>3&&width({...x,cwd:'…'+t})>cols)t=[...t].slice(1).join('');return{...x,cwd:'…'+t}},x=>({...x,cwd:''}),x=>({...x,context:false}),x=>({...x,notices:false})];
for(const st of steps){s=st(s);if(width(s)<=cols)return pieces(s)}return pieces(s)}
/* Pure: the footer's one row (brook 11-27: tested without a browser); fields other than phoneFooter()'s are ignored. */
/* The moon is written &#9790;, so pi-x's own wrapper (health/web/moon.ts, until deleted) does not wrap it twice. */
function piFooterHtml(fs,cwd,cols){const p=piFooterLine(fs,cwd,cols||1e4);return '<div class="pf-row">'+(p.path?'<span class="pf-path">'+esc(p.path)+'</span>':'')+(p.stats?'<span class="pf-stat">'+esc(p.stats)+'</span>':'')+/* brook 12-16: the notices sit outside the truncating parts. */(p.notices?'<span class="pf-talk pf-notices">'+esc(p.notices).replace('☾','<span class="pf-moon" title="evening" aria-label="evening">&#9790;</span>')+'</span>':'')+'<button type="button" class="pf-model" data-pf-model>'+/* brook 11-10: the Mac's shipped label only. */esc(p.model)+'</button></div>'}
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
