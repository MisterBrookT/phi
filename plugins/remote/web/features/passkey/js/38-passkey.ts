// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`
/* Passkey sign-in (brook 12-07: "Face ID instead of pasting pairing links"). Relay page only (the Mac's own page and the
   tailnet use their own login). Enrol on a paired page: Settings > This device > Add passkey (Face ID). A discoverable
   passkey (resident key, user verification required, rpId = this relay's host) syncs through iCloud Keychain, so the Home
   Screen app and brook's other Apple devices sign in with one Face ID tap.
   The relay key never reaches the Worker: it is wrapped (AES-GCM) under a random user handle that only the passkey holds;
   the Worker (router, Durable Object Passkeys) keeps the wrapped blob and returns it after a verified assertion. proof =
   SHA-256("passkey:"+key) lets a paired page list and remove its passkeys. */
const passkeyOk=()=>paired&&!!window.PublicKeyCredential&&!!navigator.credentials;
const pkB64=b=>relayB64(b),pkBytes=s=>relayUnb64(s);
async function pkPost(path,body){const r=await fetch('/passkey/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),cache:'no-store'});const v=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(v.error||'passkey failed'),{status:r.status});return v}
async function pkProof(){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',relayBytes('passkey:'+token)))].map(x=>x.toString(16).padStart(2,'0')).join('')}
const pkAes=(handle,use)=>crypto.subtle.importKey('raw',handle,'AES-GCM',false,[use]);
async function passkeyAdd(){
  const o=await pkPost('options',{kind:'register'}),handle=crypto.getRandomValues(new Uint8Array(32)),iv=crypto.getRandomValues(new Uint8Array(12));
  const c=await navigator.credentials.create({publicKey:{challenge:pkBytes(o.challenge),rp:{id:o.rpId,name:'phi'},user:{id:handle,name:'phi '+o.rpId,displayName:'phi'},pubKeyCredParams:[{type:'public-key',alg:-7}],authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',requireResidentKey:true,userVerification:'required'},attestation:'none',timeout:o.timeout}});
  const wrapped=pkB64(iv)+'.'+pkB64(await crypto.subtle.encrypt({name:'AES-GCM',iv},await pkAes(handle,'encrypt'),relayBytes(token)));
  await pkPost('register',{proof:await pkProof(),name:phiDevice(),wrapped,response:{id:c.id,clientDataJSON:pkB64(c.response.clientDataJSON),attestationObject:pkB64(c.response.attestationObject)}});
}
/* Sign-in order (brook 12-08, "like normal apps"): pairing leads on a fresh device; Face ID leads only with evidence a
   passkey exists (localStorage phiPasskey, set after enrol or a passkey sign-in; or conditional mediation plus the Worker's
   count > 0). A get that finds nothing falls back to pairing. After pairing, one bottom sheet offers Face ID next time;
   "Not now" is remembered (phiPasskeyNo) and Settings keeps Add passkey. */
const PK_NONE='No passkey on this device yet. Pair once with the QR from your Mac.';
function pkPairView(msg){const box=document.querySelector('#login > div');box?.classList.remove('pk-first');if(msg)$('loginHelp').textContent=msg}
async function passkeyLogin(){
  try{
    const o=await pkPost('options',{kind:'login'});
    const a=await navigator.credentials.get({publicKey:{challenge:pkBytes(o.challenge),rpId:o.rpId,userVerification:'required',timeout:o.timeout}});
    if(!a?.response?.userHandle)return pkPairView(PK_NONE);
    const v=await pkPost('login',{response:{id:a.id,clientDataJSON:pkB64(a.response.clientDataJSON),authenticatorData:pkB64(a.response.authenticatorData),signature:pkB64(a.response.signature)}});
    const [iv,data]=String(v.wrapped).split('.');
    const key=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:pkBytes(iv)},await pkAes(new Uint8Array(a.response.userHandle),'decrypt'),pkBytes(data)));
    if(!pairingKey(key))throw Error('bad key');
    localStorage.phiPasskey='1';token=key;localStorage[storageKey]=token;await phiKeyPut(token);connect();
  }catch(e){if(e?.name==='NotAllowedError')return pkPairView(PK_NONE);if(e?.status===403)localStorage.removeItem('phiPasskey');pkPairView(e?.status===403?'This passkey was removed. Pair again with the QR from your Mac.':'Face ID sign-in failed. Pair with the QR from your Mac.')}
}
function passkeyLoginUi(){
  const box=document.querySelector('#login > div');if(!box||$('passkeyLogin'))return;
  const main=document.createElement('button');main.type='button';main.id='passkeyLogin';main.textContent='Sign in with Face ID';main.onclick=()=>void passkeyLogin();
  const alt=document.createElement('button');alt.type='button';alt.id='pairLinkOpen';alt.className='login-alt';alt.textContent='Use pairing link';
  box.append(main,alt);alt.onclick=()=>{pkPairView();$('token').focus()};
}
async function pkKnown(){if(localStorage.phiPasskey)return true;try{return !!await PublicKeyCredential.isConditionalMediationAvailable?.()&&(await pkPost('count',{})).count>0}catch{return false}}
window.passkeyLead=async()=>{passkeyLoginUi();if(await pkKnown()&&!token)document.querySelector('#login > div')?.classList.add('pk-first')};
function passkeyOffer(){
  if($('pkOffer')||localStorage.phiPasskey||localStorage.phiPasskeyNo)return;
  const s=document.createElement('div');s.id='pkOffer';s.className='pk-offer';s.setAttribute('role','dialog');
  s.innerHTML='<p>Use Face ID next time?</p><div><button type="button" id="pkOfferNo">Not now</button><button type="button" id="pkOfferYes">Yes</button></div>';
  document.body.append(s);
  $('pkOfferNo').onclick=()=>{localStorage.phiPasskeyNo='1';s.remove()};
  $('pkOfferYes').onclick=async()=>{try{await passkeyAdd();localStorage.phiPasskey='1';s.remove()}catch(e){if(e?.name!=='NotAllowedError')composerStatus?.('Passkey not added: '+(e?.message||e))}};
}
function passkeyRows(){
  const r=document.createElement('div');r.id='passkeyRows';r.className='set-row pk-rows';
  const draw=list=>{r.innerHTML='<p>Passkeys <small>sign in with Face ID on any of your Apple devices</small></p>'+list.map(p=>'<div class="pk-row"><span>'+esc(p.name)+' <small>added '+new Date(p.added).toLocaleDateString()+'</small></span><button type="button" data-passkey-remove="'+esc(p.id)+'">Remove</button></div>').join('')+'<button type="button" class="setting-row" id="passkeyAdd">Add passkey (Face ID)</button>';
    r.querySelector('#passkeyAdd').onclick=async()=>{try{await passkeyAdd();localStorage.phiPasskey='1';await load()}catch(e){if(e?.name!=='NotAllowedError')composerStatus?.('Passkey not added: '+(e?.message||e))}}};
  const load=async()=>{try{draw(await pkPost('list',{proof:await pkProof()}))}catch{draw([])}};
  r.onclick=async e=>{const id=e.target.closest?.('[data-passkey-remove]')?.dataset.passkeyRemove;if(!id||!confirm('Remove this passkey? Devices using it will need a pairing link or a new passkey.'))return;try{await pkPost('remove',{proof:await pkProof(),id})}catch{}await load()};
  draw([]);void load();return r;
}
if(passkeyOk()){passkeyLoginUi();const c0=connect;connect=function(){c0();if(token)passkeyOffer()};if(!token)void window.passkeyLead()}
`;
