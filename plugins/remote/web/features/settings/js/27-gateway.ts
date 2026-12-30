// The Mac's model gateway (127.0.0.1:8318, hub/gateway.ts), a card under the accounts in Settings > Accounts. The switch is
// mackit's own choice; when it cannot be used, or a try was refused, the line under it says why. Configured (what files say) and Verified (what answered, and when) are two rows: one never stands for
// the other. It shows no accounts or logins of its own. No card when the Mac has no gateway (404). Asked when Settings opens, then
// every 20 s while it is open. The rows are the Settings page's own (setRow, setLbl).
export default String.raw`
let gatewayMount;
{const STATE={on:'On',off:'Off',degraded:'Running, but it does not answer',starting:'Starting',stopping:'Stopping',unknown:'Unknown'},EVERY=20000,SOON=1500;
let data=null,gone=false,fail='',timer=0,seq=0;
const card=()=>document.getElementById('gatewayRows');
const configured=c=>[c.key?'Client key present.':'No client key.',c.pi===true?'A provider in Pi\'s models.json points here.':c.pi===false?'No provider in Pi\'s models.json points here.':'Could not read Pi\'s models.json.'].join(' ');
function verified(v){const n=v.models?.count,at=new Date(v.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
  return at+': '+(!v.ready?'no answer.':v.models?.state==='ok'&&Number.isInteger(n)?'it answers and lists '+n+(n===1?' model.':' models.'):'it answers, but its models could not be read.')+' No model was called.'}
/* What mackit runs beside it (copies, tunnels): only one that is not as it should be is named. */
const partsText=(ps,off)=>{const bad=ps.filter(p=>p.state!==(off?'off':'on'));return bad.length?bad.map(p=>p.name+': '+(p.reason||p.state)).join('. ')+'.':off?'All off.':'All run.'};
function html(){if(!data)return setRow('gw-l','Local gateway',esc(fail||'Loading'));
  const d=data,s=d.switch,why=s.why||(s.busy?'':'Off stays off, also after a restart of the Mac. It cannot be turned off while something uses it.');
  /* A failed read claims no state: what is on screen may be old. */
  return '<div class="set-row">'+setLbl('gw-l','Local gateway','<span role="status">'+esc(fail||(s.busy?(s.on?'Turning on':'Checking whether it is in use, then turning off'):STATE[d.state])||'Unknown')+'</span>')+(fail?'':setToggle('data-gw'+(s.can?'':' disabled')+(why?' aria-describedby="gw-why"':''),'gw-l',s.on))+'</div>'
    +(why&&!fail?'<div class="set-row"><small class="set-desc" id="gw-why" role="status">'+esc(why)+'</small></div>':'')
    +(fail||!d.parts.length||s.busy?'':setRow('gw-p','Runs with it',esc(partsText(d.parts,!s.on))))+(fail?'':setRow('gw-c','Configured',esc(configured(d.configured)))+setRow('gw-v','Verified',esc(verified(d.verified))))
    +'<div class="set-row">'+setLbl('gw-u','Address on the Mac','<code>'+esc(d.url)+'</code>')+'</div>'}
function paint(){const el=card();if(!el)return;el.hidden=gone;const h=html();if(el.gwHtml!==h){el.gwHtml=h;el.innerHTML=h}}
async function load(){clearTimeout(timer);if(!token)return;const mine=++seq;
  try{const d=await pageApi('getGateway');if(mine!==seq)return;if(!d?.switch)throw Error('no gateway in the answer');data=d;fail='';gone=false}
  catch(err){if(mine!==seq)return;gone=err?.status===404;fail='Could not read it from the Mac'}
  paint();if(card()&&!gone)timer=setTimeout(()=>void load(),data?.switch.busy||data?.state==='starting'||data?.state==='stopping'?SOON:EVERY)}
async function turn(b){const on=b.getAttribute('aria-checked')!=='true';b.disabled=true;
  try{await pageApi('postGateway',[],'',{body:JSON.stringify({on})})}catch(err){if(err?.status!==409){fail='Could not reach the Mac';paint();timer=setTimeout(()=>void load(),SOON);return}}
  void load()}
gatewayMount=after=>{after.insertAdjacentHTML('afterend','<div class="set-card" id="gatewayRows"></div>');card().onclick=e=>{const b=e.target.closest('[data-gw]');if(b&&!b.disabled)void turn(b)};paint();void load()}}
`;
