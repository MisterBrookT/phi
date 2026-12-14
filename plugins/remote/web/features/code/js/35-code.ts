// Code view (brook 11-17): window.phiOpenCode(target?) toggles a full-page VS Code (code-server on the Mac) over the Feed.
// A target {path, line} jumps to that file; none opens where brook left off. The same call (shortcut, long-press menu) goes back.
export default String.raw`(()=>{let box=null;
function codeSrc(r){const local='http://127.0.0.1:'+r.port+r.path;return paired?(r.remote||pinUrl(local)||local):local}
async function show(target){if(!box){box=document.createElement('div');box.className='code-view';box.id='codeView';box.style.cssText='position:fixed;inset:0;z-index:30;background:var(--bg)';box.setAttribute('role','dialog');box.setAttribute('aria-label','Code');document.body.appendChild(box)}
  box.hidden=false;document.body.classList.add('code-open');if(!box.querySelector('.code-close')){const c=document.createElement('button');c.type='button';c.className='code-close';c.textContent='✕ Close';c.setAttribute('aria-label','Close Code');c.style.cssText='position:fixed;right:12px;bottom:12px;z-index:31;padding:8px 14px;border-radius:18px;border:1px solid var(--line);background:var(--bg);color:var(--text);font:inherit;opacity:.9';c.onclick=hide;box.appendChild(c)}
  try{const r=await api('/api/code',{method:'POST',body:JSON.stringify(target||{})});const src=codeSrc(r);box.querySelector('.code-msg')?.remove();let f=box.querySelector('iframe');if(!f){f=document.createElement('iframe');f.id='codeFrame';f.title='Code';f.style.cssText='width:100%;height:100%;border:0;display:block';box.appendChild(f)}if(f.dataset.src!==src){f.dataset.src=src;f.src=src}}
  catch(e){box.querySelector('iframe')?.remove();box.querySelector('.code-msg')?.remove();const m=document.createElement('p');m.className='code-msg';m.style.cssText='margin:40px 20px;color:var(--muted)';m.textContent='Code did not open: '+(e.message||e);box.prepend(m)}}
function hide(){if(box)box.hidden=true;document.body.classList.remove('code-open')}
window.phiOpenCode=target=>{const open=box&&!box.hidden;/* A new target while open jumps there; otherwise toggle. */if(open&&!(target&&target.path)){hide();return Promise.resolve(false)}return show(target).then(()=>true)};
window.phiCodeOpen=()=>!!box&&!box.hidden})();
`;
