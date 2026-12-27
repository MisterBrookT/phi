// Accounts (brook 2026-12-27: "current is very ugly, very big", "functional, simple, pretty like Pi Roam"): the list and the sign-in,
// one component drawn in Settings > Accounts (#accountsRows) and in the panel (#accountsPanel: a popover, on the iPhone a sheet).
// pi-x writes the rows and words (GET /api/accounts), runs the login on the Mac and says its step (GET /api/accounts/signin/<id>);
// the page writes the times, in this device's zone. The steps follow pi-roam's sign-in form.
export default String.raw`/* accountsGone: the Mac answered 404, so no add-on has accounts. Any other error keeps what is on screen. */
let accountsGone=false,accountsData=null,accountsAt=0,accountsAsk=0,accountsGot=0;
/* A slow answer is {pending: run}: ask for that run (hub/package-command.ts). */
async function acctDone(first){let r=await first;for(let n=0;r?.pending&&n<20;n++)r=await pageApi('getAccountsRun',[r.pending]);if(r?.pending)throw Error('Accounts took too long; try again');return r}
async function loadAccounts(force){if(!token||(!force&&Date.now()-accountsAt<60000))return;accountsAt=Date.now();const ask=++accountsAsk;try{const r=await acctDone(pageApi('getAccounts'));/* an answer asked for before the one on screen is old */if(ask<accountsGot)return;accountsGot=ask;accountsData={...r,accounts:r?.accounts||[]};acctGone(false);if(typeof renderPiFooter==='function')renderPiFooter();paintAccounts();void signinBack()}catch(err){if(err?.status===404&&ask>accountsGot)acctGone(true)}}
function acctGone(v){accountsGone=v;if(typeof setSectionGone==='function')setSectionGone('accounts',v)}
const ACCT_NAMES={claude:'Claude',codex:'Codex',google:'Google'},acctName=p=>ACCT_NAMES[p]||p;
function acctLogo(p){if(p==='google')return '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.35 11.1H12v2.98h5.38c-.23 1.47-1.67 4.3-5.38 4.3-3.24 0-5.88-2.68-5.88-6s2.64-6 5.88-6c1.84 0 3.08.79 3.78 1.46l2.58-2.48C16.7 3.83 14.56 2.9 12 2.9 6.98 2.9 2.9 6.98 2.9 12s4.08 9.1 9.1 9.1c5.25 0 8.73-3.69 8.73-8.89 0-.6-.07-1.06-.15-1.51z"/></svg>';return '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path '+(p==='codex'?'fill="currentColor" d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.1419.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"':'fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" d="M12.000 9.400L12.000 0.800 M13.300 9.748L16.550 4.119 M14.252 10.700L21.699 6.400 M14.600 12.000L21.100 12.000 M14.252 13.300L21.699 17.600 M13.300 14.252L16.550 19.881 M12.000 14.600L12.000 23.200 M10.700 14.252L7.450 19.881 M9.748 13.300L2.301 17.600 M9.400 12.000L2.900 12.000 M9.748 10.700L2.301 6.400 M10.700 9.748L7.450 4.119"')+'/></svg>'}
const acctFind=id=>accountsData?.accounts.find(a=>a.id===id);
/* 00:00 within a day, Fri 09:00 within a week, else 3 Jan. */
function acctTime(t){const d=new Date(t),clock=d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),far=t-Date.now();return far<864e5?clock:far<6*864e5?d.toLocaleDateString('en-GB',{weekday:'short'})+' '+clock:d.toLocaleDateString('en-GB',{day:'numeric',month:'short'})}
function acctDays(t){const n=Math.ceil((t-Date.now())/864e5);return n<=1?'within a day':'in '+n+' days'}
function acctAge(t){const m=Math.round((Date.now()-t)/60000);return m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':Math.round(m/1440)+' days ago'}
/* Amber only where brook must act: a sign-in, or a login that ends soon. A used-up account comes back by itself. */
function acctWords(a){return '<span'+(a.act?' class="acct-amber"':'')+'>'+esc(a.text+(a.status==='used'&&a.backAt>Date.now()?', back '+acctTime(a.backAt):''))+'</span>'+(a.endsSoon&&a.endsAt?', <span class="acct-amber">login ends '+acctDays(a.endsAt)+'</span>':'')}

let acctOpen='',acctAsking=false,acctErr='';/* the account whose details are open, whether Remove asks, why it failed */
function acctMoreHtml(a){const line=(k,v)=>v?'<p><span>'+k+'</span><span>'+esc(v)+'</span></p>':'';
  return '<div class="acct-more">'+(a.windows||[]).map(w=>line({'5h':'5 hours',week:'Week'}[w.name]||esc(w.name||'Usage'),Math.round(w.left)+'% left'+(w.resetsAt>Date.now()?', resets '+acctTime(w.resetsAt):''))).join('')
  +line('Plan',a.plan)+line('Email',a.email)+(a.status==='wrongEmail'?line('Signed in as',a.signedInAs):'')+(a.readAt?line('Last read',acctAge(a.readAt)):'')+(a.endsAt?line('Login ends',a.endsAt>Date.now()?acctDays(a.endsAt):'now'):'')
  +(acctAsking?'<div class="acct-ask"><p>Remove '+esc(a.label)+' from Phi? The login and its folder stay on the Mac.</p><button type="button" class="acct-btn acct-danger" data-acct="remove">Remove from Phi</button><button type="button" class="acct-btn" data-acct="keep">Keep</button></div>':'<button type="button" class="acct-quiet" data-acct="ask">Remove</button>')
  +(acctErr?'<p class="acct-err" role="alert">'+esc(acctErr)+'</p>':'')+'</div>'}
function acctRowHtml(a){const on=acctOpen===a.id;
  return '<li><div class="acct-row"><button type="button" class="acct-line" data-acct="more" data-id="'+esc(a.id)+'" aria-expanded="'+on+'"><b>'+esc(a.label)+'</b>'+(current?.account===a.id?'<span class="acct-here">this session</span>':'')+'<span class="acct-state">'+acctWords(a)+'</span></button>'
  +(a.act||a.signingIn?'<button type="button" class="acct-btn" data-acct="signin" data-id="'+esc(a.id)+'" aria-label="'+(a.signingIn?'Continue signing in to ':'Sign in to ')+esc(a.label)+'">'+(a.signingIn?'Continue':'Sign in')+'</button>':'')+'</div>'+(on?acctMoreHtml(a):'')+'</li>'}
function accountsHtml(){if(signin)return signinHtml();const list=accountsData?.accounts||[],by=[...new Set([...Object.keys(ACCT_NAMES),...list.map(a=>a.provider)])];
  return by.map(p=>[p,list.filter(a=>a.provider===p)]).filter(x=>x[1].length).map(([p,rows])=>'<h3 class="acct-provider">'+acctLogo(p)+esc(acctName(p))+'</h3><ul>'+rows.map(acctRowHtml).join('')+'</ul>').join('')}

/* The sign-in on screen: {id, st: the Mac's last answer, opened: he tapped Open, help, note, sent: when the code went, draft}. The code
   he pastes lives in the field and in draft, in memory only: never in storage, a log or the page's markup. What is kept for a
   reload is which account it was and that its page was opened. */
let signin=null,signinTimer=null;
const signinKept={get(){try{const k=JSON.parse(localStorage.phiSignin||'null');return k&&Date.now()-k.at<36e5?k:null}catch{return null}},set(s){try{if(s)localStorage.phiSignin=JSON.stringify({id:s.id,opened:!!s.opened,at:Date.now()});else delete localStorage.phiSignin}catch{}}};
const acctSpin=text=>'<p class="acct-note" role="status"><span class="spin" aria-hidden="true">⠋</span>'+text+'</p>';
function signinOpenLink(s,name,quiet){return /^https?:/.test(s.st.url||'')?'<a class="'+(quiet?'acct-quiet':'acct-btn acct-go')+'" href="'+esc(s.st.url)+'" target="_blank" rel="noopener" data-signin-url>Open '+name+(quiet?' again':' to sign in')+(quiet?'':lucideSvg('square-arrow-out-up-right',13))+'</a>':''}
function signinStepHtml(s,a,name){const st=s.st,as=st.email||a?.email,who=as?'<p class="acct-note">Use <b>'+esc(as)+'</b>.</p>':'';
  if(st.step==='starting')return acctSpin('Starting on the Mac');
  if(st.step==='checking'||s.sent)return acctSpin('Checking the sign-in');
  if(st.step==='open'&&st.code)return '<div class="acct-coderow"><code class="acct-code">'+esc(st.code)+'</code><button type="button" class="acct-btn" data-acct="copy">Copy</button></div><p class="acct-note">'+name+' asks for this code'+(as?'. Use <b>'+esc(as)+'</b>.':'.')+'</p>'+signinOpenLink(s,name)+(s.opened?acctSpin('Waiting for you to sign in'):'');
  if(st.step==='open'&&st.paste&&s.opened)return '<form class="acct-paste" data-signin-form><label for="acctCode">Paste the code '+name+' shows</label>'+(st.error?'<p class="acct-err" role="alert">'+esc(st.error)+'</p>':'')+'<input id="acctCode" type="text" enterkeyhint="send" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="submit" class="acct-btn acct-go">Continue</button></form>'+signinOpenLink(s,name,true);
  if(st.step==='open')return who+signinOpenLink(s,name)+(s.opened?acctSpin('Waiting for you to sign in'):st.paste?'<p class="acct-note">It gives you a code to paste here.</p>':'');
  if(st.step==='done'){const next=(accountsData?.accounts||[]).find(x=>x.act&&x.id!==s.id&&!s.done?.includes(x.id));return '<p class="acct-ok" role="status">'+lucideSvg('check',16)+'<b>Signed in</b></p>'+(next?'<button type="button" class="acct-btn acct-go" data-acct="signin" data-id="'+esc(next.id)+'">Next: '+esc(next.label)+' ('+esc(acctName(next.provider))+')</button>':'')+'<button type="button" class="acct-btn" data-acct="back">Done</button>'}
  const why=st.step==='wrongEmail'?'You signed in as '+(st.signedInAs||'another email')+'. This account needs '+(as||'its own email')+'.':st.error||'The sign-in did not finish.';
  return '<p class="acct-err" role="alert">'+esc(why)+'</p><button type="button" class="acct-btn acct-go" data-acct="again">Try again</button>'}
function signinHtml(){const s=signin,a=acctFind(s.id),name=esc(acctName(a?.provider||'')),busy=['starting','open','checking'].includes(s.st.step);
  return '<div class="acct-form"><div class="acct-head"><button type="button" class="acct-back" data-acct="back" aria-label="Back to accounts">'+lucideSvg('chevron-right',16)+'</button><b>Sign in to '+name+'</b><span>'+esc(a?.label||'')+'</span></div><div class="acct-step">'+signinStepHtml(s,a,name)+'</div>'
  +(s.note?'<p class="acct-err" role="alert">'+esc(s.note)+'</p>':'')
  +(busy&&s.help?'<div class="acct-help">'+(s.st.step==='open'&&s.st.paste&&!s.opened?'<button type="button" class="acct-quiet" data-acct="have">I already have a code</button>':'')+(s.st.url?'<button type="button" class="acct-quiet" data-acct="copylink">Copy the link, to open it elsewhere</button>':'')+'<button type="button" class="acct-quiet" data-acct="restart">Start again</button></div>':'')
  +(busy?'<div class="acct-foot"><button type="button" class="acct-quiet" data-acct="cancel">Cancel</button>'+(s.help?'':'<button type="button" class="acct-quiet" data-acct="help">Doesn\'t work?</button>')+'</div>':'')+'</div>'}

/* The code's field has the focus when it comes, so back from the provider he only pastes (iOS may still want a tap for its keyboard).
   Both places show the same. Only a change repaints, so a tap, a scroll and a half-typed code survive each read. */
const acctHosts=()=>[document.getElementById('accountsRows'),document.querySelector('#accountsPanel:not([hidden]) .acct-host')].filter(Boolean);
/* While the code's field stays, it is never made anew (a paste in progress would be lost, the iPad's keyboard would close): only what is around it. */
function acctAround(was,now,field,to){if(was===field)return;const keep=[...was.childNodes].find(x=>x.contains(field)),at=[...now.childNodes].find(x=>x.contains(to));for(const x of [...was.childNodes])if(x!==keep)x.remove();let before=true;for(const x of [...now.childNodes]){if(x===at)before=false;else if(before)keep.before(x);else was.append(x)}acctAround(keep,at,field,to)}
function paintAccounts(){const h='<div class="acct">'+accountsHtml()+'</div>',empty=!signin&&!accountsData?.accounts.length;for(const r of acctHosts()){if(r.phiHtml===h&&r.firstChild)continue;r.phiHtml=h;const on=r.contains(document.activeElement)?document.activeElement:null,at=on?.dataset?.acct,typing=on?.tagName==='INPUT'||!r.querySelector('.acct-paste');const field=r.querySelector('#acctCode'),next=document.createElement('div');next.innerHTML=empty?'':h;const to=next.querySelector('#acctCode');if(field&&to){acctAround(r,next,field,to);if(on===field||!on)continue}else r.replaceChildren(...next.childNodes);
  const i=r.querySelector('.acct-paste input');if(i&&signin){i.value=signin.draft;if(typing)i.focus({preventScroll:true})}else if(at)(r.querySelector('[data-acct="'+at+'"]'+(on.dataset.id?'[data-id="'+CSS.escape(on.dataset.id)+'"]':''))||r.querySelector('button'))?.focus({preventScroll:true})}}
const signinAsk=id=>api('/api/accounts/signin/'+encodeURIComponent(id));
const signinEnd=id=>api('/api/accounts/signin/'+encodeURIComponent(id)+'/cancel',{method:'POST',body:JSON.stringify({})});
function signinWatch(){clearInterval(signinTimer);signinTimer=setInterval(()=>void signinRead(),2000)}
async function signinRead(){const s=signin;if(!s||s.starting||s.reading||['done','wrongEmail','failed'].includes(s.st.step)||!acctHosts().length)return;s.reading=true;
  try{const st=await signinAsk(s.id);if(signin!==s)return;s.note='';signinTook(s,st)}
  catch(err){if(signin===s)s.note=err?.status===404?'This account is no longer on the Mac.':'No answer from the Mac. Trying again.'}
  finally{s.reading=false}if(signin===s)paintAccounts()}
function signinTook(s,st){/* none: it was cancelled or closed elsewhere */if(!st||st.step==='none')st={step:'failed',error:'This sign-in has ended.'};
  /* after a code went, "open" without an error is the answer from before it; past 30 s he may paste again */
  if(s.sent&&(st.step!=='open'||st.error||Date.now()-s.sent>30000)){if(st.step==='open'&&!st.error)st.error='No answer to that code. Paste it once more.';s.sent=0}
  s.st=st;if(st.step==='done'){(s.done||=[]).push(s.id);signinKept.set(null);void loadAccounts(true)}else if(st.step==='failed'||st.step==='wrongEmail')signinKept.set(null)}
async function signinStart(id,done=signin?.done){const s=signin={id,st:{step:'starting'},draft:'',done,starting:true};signinKept.set(null);acctOpen='';paintAccounts();signinWatch();
  try{await api('/api/accounts/signin',{method:'POST',body:JSON.stringify({id})})}catch(err){if(signin!==s)return;s.st={step:'failed',error:err.message||'Could not start the sign-in'};return paintAccounts()}
  /* only now: before this, the Mac's step is the one of the last sign-in */if(signin===s)signinKept.set(s);s.starting=false;void signinRead()}
function signinLeave(){signin=null;clearInterval(signinTimer);signinKept.set(null);paintAccounts();void loadAccounts(true)}
async function signinCancel(){const id=signin.id;signin=null;clearInterval(signinTimer);signinKept.set(null);paintAccounts();try{await signinEnd(id)}catch{/* the list says it still runs */}void loadAccounts(true)}
/* After a reload: the sign-in begun on this device comes back, if the Mac still has it open. */
let signinAsked=false;
async function signinBack(){if(signinAsked||signin)return;signinAsked=true;const k=signinKept.get();if(!k)return;const a=acctFind(k.id);let st;try{st=a&&await signinAsk(k.id)}catch{signinAsked=false;return}
  if(signin)return;if(!st||!['starting','open','checking','done'].includes(st.step))return signinKept.set(null);signin={id:k.id,st:{step:'starting'},draft:'',opened:k.opened};signinTook(signin,st);signinWatch();showAccounts()}
async function signinSend(f){const s=signin,i=f.querySelector('input'),text=i.value.trim();if(!s||!text)return;const b=f.querySelector('button');b.disabled=true;
  try{await api('/api/accounts/signin/'+encodeURIComponent(s.id)+'/input',{method:'POST',body:JSON.stringify({text})});s.draft='';s.sent=Date.now();s.st={...s.st,error:''};s.note=''}catch(err){s.note=err.message||'Could not send the code'}b.disabled=false;if(signin===s)paintAccounts()}
async function acctCopy(b,text){let ok=true;try{await navigator.clipboard.writeText(text)}catch{ok=false}const was=b.textContent;b.textContent=ok?'Copied':'Copy failed';setTimeout(()=>{b.textContent=was},1500)}
async function acctRemove(b){b.disabled=true;acctErr='';try{await acctDone(pageApi('postAccountsRemove',[],'',{body:JSON.stringify({id:acctOpen,confirm:'unregister-only'})}));accountsGot=accountsAsk+1;acctOpen='';acctAsking=false;await loadAccounts(true)}catch(err){acctErr=err.message||'Could not remove it';b.disabled=false}paintAccounts()}
const acctDo={more(b){acctOpen=acctOpen===b.dataset.id?'':b.dataset.id;acctAsking=false;acctErr=''},ask(){acctAsking=true},keep(){acctAsking=false;acctErr=''},remove:acctRemove,
  signin:b=>signinStart(b.dataset.id),again:()=>signinStart(signin.id),back:signinLeave,cancel:signinCancel,help(){signin.help=true},have(){signin.opened=true;signinKept.set(signin)},copy:b=>acctCopy(b,signin.st.code),copylink:b=>acctCopy(b,signin.st.url),
  async restart(){const s=signin;s.st={step:'starting'};s.starting=true;paintAccounts();try{await signinEnd(s.id)}catch{/* nothing was open */}if(signin===s)await signinStart(s.id)},close:()=>hideAccounts()};
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-acct]');if(!b)return;const copies=/^copy/.test(b.dataset.acct);void acctDo[b.dataset.acct](b);if(!copies)paintAccounts()});
/* The provider's page, in a new tab: inside the click itself, or iPadOS blocks it. At window capture, before the web pane takes links. */
window.addEventListener('click',e=>{const a=e.target.closest?.('[data-signin-url]');if(!a||!signin)return;e.preventDefault();e.stopPropagation();window.newTab(a.href,'_blank','noopener');signin.opened=true;signinKept.set(signin);paintAccounts()},true);
document.addEventListener('submit',e=>{const f=e.target.closest?.('[data-signin-form]');if(!f)return;e.preventDefault();void signinSend(f)});
document.addEventListener('input',e=>{if(signin&&e.target.id==='acctCode')signin.draft=e.target.value});
/* Back from Safari or another app: ask at once. */
for(const [on,ev] of [[document,'visibilitychange'],[window,'pageshow'],[window,'focus']])on.addEventListener(ev,()=>{if(document.visibilityState==='visible')void signinRead()});

/* The panel. Closing it leaves an open sign-in as it is on the Mac. */
let acctBefore=null;
function showAccounts(){let p=document.getElementById('accountsPanel');if(!p){const shade=document.createElement('div');shade.className='acct-shade';shade.onclick=()=>hideAccounts();p=document.createElement('section');p.id='accountsPanel';p.tabIndex=-1;p.setAttribute('role','dialog');p.setAttribute('aria-label','Accounts');
  p.innerHTML='<h2>Accounts</h2><button type="button" class="acct-close" data-acct="close" aria-label="Close accounts">'+lucideSvg('x',16)+'</button><div class="acct-host"></div>';document.body.append(shade,p)}
  if(p.hidden||!acctBefore)acctBefore=document.activeElement;p.hidden=p.previousElementSibling.hidden=false;paintAccounts();if(!p.contains(document.activeElement))p.focus({preventScroll:true});void loadAccounts(true);void signinRead()}
function hideAccounts(){const p=document.getElementById('accountsPanel');if(!p||p.hidden)return;p.hidden=p.previousElementSibling.hidden=true;signinKept.set(null);if(signin&&!['starting','open','checking'].includes(signin.st.step))signin=null;const b=acctBefore;acctBefore=null;if(b?.isConnected&&b!==document.body)b.focus?.({preventScroll:true})}
window.addEventListener('keydown',e=>{const p=document.getElementById('accountsPanel');if(e.key!=='Escape'||e.isComposing||!p||p.hidden)return;e.preventDefault();e.stopImmediatePropagation();hideAccounts()},true);
setInterval(()=>loadAccounts(),60000);setTimeout(()=>loadAccounts(true),/* back in the middle of a sign-in: no wait */signinKept.get()?0:1500);
`;
