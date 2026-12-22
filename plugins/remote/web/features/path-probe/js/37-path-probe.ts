// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`
/* Path probe (brook 12-04: "measure Cloudflare relay vs Tailscale from the real phone, speed and stability, over a day").
   Every 30 s while the page is on screen: ping the Mac hub over every enabled transport (/api/ping/config lists them:
   {path, origin?}; no origin = this page's paired relay socket, else GET <origin>/api/ping, no token), 5 s limit each. Results queue in localStorage.phiProbeQueue and go to the Mac (/api/ping/log).
   Settings > This device > Path probe; on unless localStorage.phiPathProbe is "0". */
const PROBE_MS=30000,PROBE_TIMEOUT=5000;let probeList=null,probeBusy=false;
// A page served on loopback is the Mac itself or a test, not the phone: no probe (it reached the real tailnet from tests, 12-05).
const probeOn=()=>localStorage.phiPathProbe!=='0'&&!/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname||'');
const probeDevice=()=>/iPad/.test(navigator.userAgent)||/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1?"iPad":/iPhone/.test(navigator.userAgent)?"iPhone":"other";
const probeNet=()=>{const c=navigator.connection;return c?(c.type||c.effectiveType||null):null};
async function probeTime(fn){const t0=performance.now();let timer;try{await Promise.race([fn(),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('timeout')),PROBE_TIMEOUT)})]);return{ok:true,ms:Math.round(performance.now()-t0)}}catch{return{ok:false,ms:Math.round(performance.now()-t0)}}finally{clearTimeout(timer)}}
const probePaths=()=>{const p={};for(const x of probeList||[]){if(!x||!/^[a-z]+$/.test(x.path||''))continue;if(x.origin){if(/^https:\/\//.test(x.origin))p[x.path]=()=>fetch(x.origin+pagePath('getPing'),{cache:'no-store'}).then(r=>{if(!r.ok)throw Error(r.status);return r.json()})}else if(typeof relayApi==='function'&&paired)p[x.path]=()=>relayApi(pagePath('getPing'))}return p};
async function probeFlush(){let q;try{q=JSON.parse(localStorage.phiProbeQueue||'[]')}catch{q=[]}if(!q.length)return;const send=q.slice(0,200);try{await pageApi('postPingLog',[],'',{body:JSON.stringify({device:probeDevice(),origin:location.origin,rows:send})});let now;try{now=JSON.parse(localStorage.phiProbeQueue||'[]')}catch{now=[]}localStorage.phiProbeQueue=JSON.stringify(now.slice(send.length))}catch{}}
async function probeOnce(){if(probeBusy||!probeOn()||document.hidden)return;probeBusy=true;try{
  if(!probeList)try{const c=await pageApi('getPingConfig');if(Array.isArray(c?.paths))probeList=c.paths}catch{}
  const ts=Date.now(),net=probeNet(),paths=probePaths(),rows=await Promise.all(Object.entries(paths).map(async([path,fn])=>({ts,path,network:net,...await probeTime(fn)})));
  let q;try{q=JSON.parse(localStorage.phiProbeQueue||'[]')}catch{q=[]}localStorage.phiProbeQueue=JSON.stringify(q.concat(rows).slice(-2000));await probeFlush()}finally{probeBusy=false}}
function probeRow(){const r=document.createElement('div');r.className='set-row';r.id='probeRow';const draw=()=>{r.innerHTML='<div class="set-lbl"><p id="probe-l">Path probe</p><small class="set-desc">Times the relay and tailnet paths to the Mac every 30 s while this page is open.</small></div><button type="button" class="set-tog" role="switch" data-probe aria-checked="'+probeOn()+'" aria-labelledby="probe-l"></button>';r.querySelector('[data-probe]').onclick=()=>{localStorage.phiPathProbe=probeOn()?'0':'1';draw();r.querySelector('[data-probe]')?.focus()}};draw();return r}
setInterval(()=>void probeOnce(),PROBE_MS);setTimeout(()=>void probeOnce(),3000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)void probeOnce()});
`;
