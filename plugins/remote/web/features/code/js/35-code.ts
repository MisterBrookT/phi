// Code view (brook 11-17): window.phiOpenCode(target?) shows a full-page VS Code (code-server on the Mac) over the page.
// A target {path, line} jumps to that file; none opens where brook left off. The same call goes back.
// brook 12-27: words from the first moment until the editor has drawn (the first open on a device downloads 5.5 MB, about
// 14 s over the relay), and a failure says why with a way to try again; never an empty page.
export default String.raw`(()=>{let box=null,run=0,away=0;const LOAD_MS=60000,AWAY_MS=600000;
const part=c=>box.querySelector(c);
function build(){box=document.createElement('div');box.className='code-view';box.id='codeView';box.style.cssText='position:fixed;inset:0;z-index:30;background:var(--bg)';box.setAttribute('role','dialog');box.setAttribute('aria-label','Code');
  box.innerHTML='<div class="code-msg" role="status" style="position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:12px;padding:20px;text-align:center;background:var(--bg);color:var(--text)"><p style="margin:0"></p><button type="button" class="code-again" hidden style="padding:12px 18px;border:1px solid var(--line);border-radius:10px;background:none;color:inherit;font:inherit">Try again</button></div><button type="button" class="code-close" aria-label="Close Code" style="position:fixed;right:12px;bottom:34px;z-index:31;min-height:44px;padding:8px 14px;border-radius:22px;border:1px solid var(--line);background:var(--bg);color:var(--text);font:inherit;opacity:.9">Close</button>';
  part('.code-close').onclick=hide;document.body.appendChild(box)}
function say(text,again){const m=part('.code-msg');m.hidden=!text;m.style.display=text?'grid':'none';m.firstChild.textContent=text;const b=part('.code-again');b.hidden=!again;b.onclick=again||null}
/* Through the relay the frame is this page's own origin, so its workbench can be seen; on the Mac only its load event. */
function drawn(f){try{return !!f.contentDocument.querySelector('.monaco-workbench .part.editor')}catch{return f.dataset.loaded==='1'}}
async function load(target,mine){
  const r=await pageApi('postCode',[],'',{body:JSON.stringify(target||{})});if(mine!==run)return;const local='http://127.0.0.1:'+r.port+r.path;
  if(!paired&&!/^(localhost|127\.0\.0\.1)$/.test(location.hostname))throw Error('it needs Phi opened at its relay address');
  if(paired&&!await pinReady())throw Error('this page is still starting up');if(mine!==run)return;
  const src=paired?pinUrl(local):local;let f=part('iframe');
  /* A server that had to start knows nothing of the old page: load it again. */if(!f||f.dataset.src!==src||r.started){f?.remove();say('Loading VS Code. The first time on this device takes about 15 seconds.');
  f=document.createElement('iframe');f.id='codeFrame';f.title='Code';f.allow='clipboard-read; clipboard-write';f.style.cssText='width:100%;height:100%;border:0;display:block';f.dataset.src=src;f.onload=()=>{f.dataset.loaded='1'};f.src=src;box.prepend(f)}
  const end=Date.now()+LOAD_MS;while(!drawn(f)){if(mine!==run)return;if(Date.now()>end){f.remove();throw Error('the Mac did not send it within a minute')}await new Promise(r=>setTimeout(r,100))}say('')}
async function show(target){if(!box)build();const mine=++run;clearTimeout(away);box.hidden=false;document.body.classList.add('code-open');if(!part('iframe'))say('Starting VS Code on the Mac…');
  try{await load(target,mine)}catch(e){if(mine===run)say('VS Code did not open: '+(e.message||e)+'.',()=>void show(target))}}
/* Kept for ten minutes, so going back is instant; then it goes, and the Mac may stop VS Code. */
function hide(){run++;if(box){box.hidden=true;clearTimeout(away);away=setTimeout(()=>part('iframe')?.remove(),AWAY_MS)}document.body.classList.remove('code-open')}
window.phiOpenCode=target=>{const open=box&&!box.hidden;/* A new target while open jumps there; otherwise toggle. */if(open&&!(target&&target.path)){hide();return Promise.resolve(false)}return show(target).then(()=>true)};
window.phiCodeOpen=()=>!!box&&!box.hidden})();
`;
