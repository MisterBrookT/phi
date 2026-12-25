// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`/* Both pages (brook 12-18: Sign in lives in the shared Settings). The old page also repaints its footer and model sheet. */
/* accountsGone: the Mac answered 404, so no add-on has accounts. Any other error keeps what is on screen. */
let accountsGone=false,accountsData=null,accountsAt=0,accountsAsk=0,accountsGot=0;
/* A slow answer is {pending: run}: ask for that run (hub/package-command.ts). */
async function acctDone(first){let r=await first;for(let n=0;r?.pending&&n<20;n++)r=await pageApi('getAccountsRun',[r.pending]);if(r?.pending)throw Error('Accounts took too long; try again');return r}
async function loadAccounts(force){if(!token||(!force&&Date.now()-accountsAt<60000))return;accountsAt=Date.now();const ask=++accountsAsk;try{const r=await acctDone(pageApi('getAccounts'));/* an answer asked for before the one on screen is old */if(ask<accountsGot)return;accountsGot=ask;accountsData=r;acctGone(false);if(typeof renderPiFooter==='function')renderPiFooter();paintAccounts()}catch(err){if(err?.status===404&&ask>accountsGot)acctGone(true)}}
function acctGone(v){accountsGone=v;if(typeof setSectionGone==='function')setSectionGone('accounts',v)}
/* brook 12-18: agy (Google) accounts get the Google G. */
function acctLogo(p){if(p==='google')return '<svg width="20" height="20" viewBox="0 0 24 24" role="img" aria-label="Google"><path fill="currentColor" d="M21.35 11.1H12v2.98h5.38c-.23 1.47-1.67 4.3-5.38 4.3-3.24 0-5.88-2.68-5.88-6s2.64-6 5.88-6c1.84 0 3.08.79 3.78 1.46l2.58-2.48C16.7 3.83 14.56 2.9 12 2.9 6.98 2.9 2.9 6.98 2.9 12s4.08 9.1 9.1 9.1c5.25 0 8.73-3.69 8.73-8.89 0-.6-.07-1.06-.15-1.51z"/></svg>';return '<svg width="20" height="20" viewBox="0 0 24 24" role="img" aria-label="'+(p==='codex'?'OpenAI':'Anthropic')+'"><path '+(p==='codex'?'fill="currentColor" d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.1419.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"':'fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" d="M12.000 9.400L12.000 0.800 M13.300 9.748L16.550 4.119 M14.252 10.700L21.699 6.400 M14.600 12.000L21.100 12.000 M14.252 13.300L21.699 17.600 M13.300 14.252L16.550 19.881 M12.000 14.600L12.000 23.200 M10.700 14.252L7.450 19.881 M9.748 13.300L2.301 17.600 M9.400 12.000L2.900 12.000 M9.748 10.700L2.301 6.400 M10.700 9.748L7.450 4.119"')+'/></svg>'}
function acctRing(left){const v=left==null?0:Math.max(0,Math.min(100,100-left)),r=7,c=2*Math.PI*r;return '<svg class="acct-ring" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="'+r+'" fill="none" stroke="currentColor" stroke-opacity=".18" stroke-width="2"/><circle cx="9" cy="9" r="'+r+'" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="'+(c*v/100).toFixed(2)+' '+c.toFixed(2)+'" transform="rotate(-90 9 9)"/></svg>'}
function acctReset(at){const t=Date.parse(at);if(!t)return '';const h=(t-Date.now())/3600000;if(h<=0)return 'resets now';if(h<1)return 'resets in '+Math.max(1,Math.round(h*60))+' min';if(h<24)return 'resets in '+Math.round(h)+' h';return 'resets '+new Date(t).toLocaleDateString([],{weekday:'short'})+' '+new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
function acctLine(a){if(a.state==='signedOut')return 'Signed out';if(a.left==null)return 'Usage unknown';return 'Usage '+Math.round(100-a.left)+'%'}
function acctSub(a){const time=t=>new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});return [a.left!=null?acctReset(a.resetsAt):'',a.observedAt?'usage observed '+time(a.observedAt):'',a.state==='stale'?'old reading':'',a.lastResponse&&a.lastResponse.reason!=='ok'?'HTTP '+a.lastResponse.status+' '+a.lastResponse.reason+' at '+time(a.lastResponse.at):'',a.retryAt?(a.retryEligible?'Retry eligible now, capacity unverified':'Retry eligible after '+time(a.retryAt)):'',a.resting?'Cached usage is not proof of capacity':''].filter(Boolean).join(', ')}
/* brook 12-06: display only; there is no account pin to pick. brook 12-19: a row that needs a login shows why (problem). */
function accountRowsHtml(){const list=accountsData?.accounts||[];if(!list.length)return '';
return list.map(a=>{const s=signins.get(a.id),open=!!s&&!s.ok;return '<div class="acct-row'+(s?' acct-open':'')+(s?.ok?' acct-ok':'')+'">'+acctRing(a.left)+acctLogo(a.provider)+'<span class="acct-tx"><b>'+esc(a.label)+(a.provider==='codex'?' (Codex)':'')+'</b><small>'+esc(acctLine(a))+(acctSub(a)?' <i class="acct-reset">'+esc(acctSub(a))+'</i>':'')+'</small>'+(a.problem&&!s?.ok?'<i class="acct-problem">'+esc(a.problem)+'</i>':'')+'</span>'
  +(open?'<button type="button" class="acct-signin" data-signin-close="'+esc(a.id)+'">Close</button>':a.signIn&&!s?.ok?'<button type="button" class="acct-signin" data-signin-account="'+esc(a.id)+'">Sign in</button>':'')
  +(a.signIn&&!open&&acctMac()?'<button type="button" data-signin-terminal="'+esc(a.id)+'">Terminal</button>':'')
  +'<button type="button" data-remove-account="'+esc(a.id)+'">Remove</button>'+(s?acctFlowHtml(a.id):'')+'</div>'}).join('')}
/* brook 12-19 (sign in from the iPhone): Sign in runs the account's login on the Mac (POST /api/accounts/signin) and the row
   follows it, polling GET /api/accounts/signin/<id> every 2 s while the row is open: the login url as a link (a new tab), the
   code with Copy, and a one-line paste box that sends the code the browser shows back to the login (agy, claude). The last
   few output lines show, small and dim, only until a url appears. When the check after the login passes the row turns green
   and the polling stops. Every page and the Mac app use this; the Mac app also keeps Terminal (the row's signIn command in a
   terminal tab). */
const signins=new Map();
const acctMac=()=>document.documentElement.classList.contains('is-mac-app');
const acctSel=(attr,id)=>'['+attr+'="'+CSS.escape(id)+'"]';
function acctFlowInfo(id){const s=signins.get(id);if(!s)return '';const st=s.st||{},tail=(st.tail||[]).slice(-4);
  if(s.ok)return '<p class="acct-flow-ok">Signed in</p>';
  let h='';
  if(st.url)h+='<p class="acct-flow-step"><span>Open</span><a class="acct-url" href="'+esc(st.url)+'" target="_blank" rel="noopener" data-signin-url>'+esc(st.url)+'</a></p>';
  if(st.code)h+='<p class="acct-flow-step"><span>Code</span><code class="acct-code">'+esc(st.code)+'</code><button type="button" data-signin-copy="'+esc(id)+'">Copy</button></p>';
  if(!st.url&&tail.length)h+='<pre class="acct-tail">'+esc(tail.join('\n'))+'</pre>';
  if(!st.url&&!tail.length&&!s.err)h+='<p class="acct-flow-note">Starting the sign-in on the Mac</p>';
  if(st.check&&!st.check.ok)h+='<p class="acct-flow-err">Check failed: '+esc(st.check.reason||'')+'</p>';
  if(s.err)h+='<p class="acct-flow-err">'+esc(s.err)+'</p>';
  if(s.sent)h+='<p class="acct-flow-note">Sent. Waiting for the check</p>';
  return h}
function acctFlowHtml(id){const s=signins.get(id);return '<div class="acct-flow" data-signin-flow="'+esc(id)+'"><div class="acct-flow-info">'+acctFlowInfo(id)+'</div>'
  +(s.ok?'':'<form class="acct-paste" data-signin-form="'+esc(id)+'"><input type="text" enterkeyhint="send" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste the code" aria-label="Code from the browser" value="'+esc(s.draft||'')+'"><button type="submit">Send</button></form>')+'</div>'}
/* Repaint the rows, keeping a half-typed code and its focus. */
function paintAccounts(){const r=document.getElementById('accountsRows');if(!r)return;const h=accountRowsHtml();if(r.dataset.h===h&&r.innerHTML)return;r.dataset.h=h;const f=document.activeElement?.closest?.('[data-signin-form]')?.dataset.signinForm;r.innerHTML=h;if(f)r.querySelector(acctSel('data-signin-form',f)+' input')?.focus()}
/* quarantine-3 (12-20): the 2 s poll and each accounts load repainted the same html, swapping rows, the link and Copy under a
   tap or scroll (lost clicks under load); repaint only a change. */
function paintFlow(id){const el=document.querySelector(acctSel('data-signin-flow',id)+' .acct-flow-info'),h=acctFlowInfo(id);if(el&&el.dataset.h!==h){el.dataset.h=h;el.innerHTML=h}}
function signinStop(id){const s=signins.get(id);if(s){clearInterval(s.timer);s.timer=null}}
async function signinPoll(id){const s=signins.get(id);if(!s||s.ok)return;
  if(!document.querySelector(acctSel('data-signin-flow',id))){signinStop(id);signins.delete(id);return}
  try{s.st=await api('/api/accounts/signin/'+encodeURIComponent(id));s.err=''}catch(err){s.err=err.message||'Could not read the sign-in'}
  if(s.st?.check?.ok){s.ok=true;signinStop(id);paintAccounts();void loadAccounts(true);return}
  paintFlow(id)}
async function signinStart(id){signinStop(id);const s={st:{},draft:''};signins.set(id,s);paintAccounts();
  try{await api('/api/accounts/signin',{method:'POST',body:JSON.stringify({id})})}catch(err){s.err=err.message||'Could not start the sign-in';paintFlow(id);return}
  s.timer=setInterval(()=>void signinPoll(id),2000);void signinPoll(id)}
async function signinSend(f){const id=f.dataset.signinForm,s=signins.get(id),i=f.querySelector('input'),text=i.value.trim();if(!s||!text)return;
  const b=f.querySelector('button');b.disabled=true;
  try{await api('/api/accounts/signin/'+encodeURIComponent(id)+'/input',{method:'POST',body:JSON.stringify({text})});i.value='';s.draft='';s.sent=true;s.err=''}catch(err){s.err=err.message||'Could not send the code'}
  finally{b.disabled=false}paintFlow(id)}
function acctOpenUrl(u){(typeof tabKinds==='undefined'&&typeof window.newTab==='function'?window.newTab:window.open).call(window,u,'_blank','noopener')}
function acctCopy(b){const code=signins.get(b.dataset.signinCopy)?.st?.code||'';navigator.clipboard.writeText(code).then(()=>{b.textContent='Copied';setTimeout(()=>{b.textContent='Copy'},1500)},()=>{b.textContent='Copy failed'})}
/* brook 12-18: the Mac app's terminal path. Terminal opens a visible terminal tab running the row's signIn command (POST
   /api/term/tabs; on the new page through newTab, so the tab comes to the front), and the accounts reload every 3 s while that
   tab is open, so the row turns green by itself. */
let signinTermPoll=null;
async function accountSignIn(a){let tab=null;
  if(typeof newTab==='function'&&typeof tabKinds!=='undefined'&&tabKinds.has('terminal')){if(typeof settingsHost!=='undefined')settingsHost.close();tab=await newTab({cmd:a.signIn},'terminal')}
  else tab=await api('/api/term/tabs',{method:'POST',body:JSON.stringify({cmd:a.signIn})});
  clearInterval(signinTermPoll);const id=tab?.id;signinTermPoll=setInterval(()=>{if(typeof tabs!=='undefined'&&id&&!tabs.has(id)){clearInterval(signinTermPoll);signinTermPoll=null;return}void loadAccounts(true)},3000);
  if(typeof tabs==='undefined')setTimeout(()=>{clearInterval(signinTermPoll);signinTermPoll=null},600000)}
document.addEventListener('click',e=>{const t=e.target;let b;
  if((b=t.closest('[data-signin-account]')))return void signinStart(b.dataset.signinAccount);
  if((b=t.closest('[data-signin-close]'))){signinStop(b.dataset.signinClose);signins.delete(b.dataset.signinClose);return paintAccounts()}
  if((b=t.closest('[data-signin-copy]')))return acctCopy(b);
  if((b=t.closest('[data-signin-terminal]'))){const a=(accountsData?.accounts||[]).find(x=>x.id===b.dataset.signinTerminal);if(a?.signIn)void accountSignIn(a).catch(err=>alert(err.message||'Could not open the sign-in terminal'))}});
/* The login url leaves the app for the browser: caught at window capture, before the old page's web pane takes links. */
window.addEventListener('click',e=>{const a=e.target.closest?.('[data-signin-url]');if(!a)return;e.preventDefault();e.stopPropagation();acctOpenUrl(a.href)},true);
document.addEventListener('submit',e=>{const f=e.target.closest?.('[data-signin-form]');if(!f)return;e.preventDefault();void signinSend(f)});
document.addEventListener('input',e=>{const f=e.target.closest?.('[data-signin-form]');const s=f&&signins.get(f.dataset.signinForm);if(s)s.draft=e.target.value});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-remove-account]');if(!b)return;const id=b.dataset.removeAccount;if(!confirm('Remove this local account registration? This hides it from Phi and account routing. It does NOT log out, delete credentials, remove its profile folder, or delete the provider account.'))return;b.disabled=true;try{await acctDone(pageApi('postAccountsRemove',[],'',{body:JSON.stringify({id,confirm:'unregister-only'})}));accountsGot=accountsAsk+1;await loadAccounts(true)}catch(err){alert(err.message||'Could not remove account')}finally{b.disabled=false}});
setInterval(()=>loadAccounts(),60000);setTimeout(()=>loadAccounts(true),1500);
`;
