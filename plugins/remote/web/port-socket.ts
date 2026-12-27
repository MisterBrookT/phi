// WebSockets for Mac pages shown under /pin/<port>/: the browser can only reach the relay, so the framed page's own
// WebSocket is replaced (portSocketShim, put into its HTML by the service worker) by one the Phi page around it carries
// over its encrypted link (portSocketPage). Mac's end: transports/cloudflare/relay-ports.ts.

/** In the Phi page: phiPortSocket(port, path, protocols, on) -> {send(bytes, isText), close()}. */
export const portSocketPage = String.raw`
const relayPorts=new Map();let relayPortBeat=0;
/* Every 20 s: a frame that was closed ends its sockets, and the Mac hears which ones are still in use. */
function relayPortTick(){for(const[sid,p]of relayPorts)if(p.win?.closed){relayPorts.delete(sid);p.end()}if(!relayPorts.size){clearInterval(relayPortBeat);relayPortBeat=0;return}
  const s=relaySocket;void relaySeal({kind:"port-alive",sids:[...relayPorts.keys()]}).then(f=>{if(s?.readyState===WebSocket.OPEN)s.send(f)})}
function relayPortFrame(m){const p=relayPorts.get(m.sid);if(!p)return;if(m.kind==="port-close"&&m.n===undefined){relayPorts.delete(m.sid);p.on.close(m.code||1006);return}p.held.set(m.n,m);let x;while((x=p.held.get(p.next))){p.held.delete(p.next++);
  if(x.kind==="port-open")p.on.open(x.protocol||"");
  else if(x.kind==="port-close"){relayPorts.delete(x.sid);p.on.close(x.code||1006);return}
  else{p.parts.push(relayUnb64(x.b));if(x.more)continue;const n=p.parts.reduce((a,b)=>a+b.length,0),all=new Uint8Array(n);let at=0;for(const b of p.parts){all.set(b,at);at+=b.length}p.parts=[];p.on.message(all,!!x.t)}}}
/* The link broke or moved to the other slot: the Mac closed its ends, so each page hears a close and reconnects itself. */
function relayPortsDrop(){const all=[...relayPorts.values()];relayPorts.clear();for(const p of all)p.on.close(1006)}
globalThis.phiPortSocket=(port,path,protocols,on,win)=>{const sid=crypto.randomUUID(),p={on,win,held:new Map(),next:0,parts:[]};
  /* One at a time: sealing is async, and the frames must leave in order. */
  let sock,line=(async()=>{if(!await relayWaitOnline(12000))throw Error("offline");sock=relaySocket;relayPorts.set(sid,p);relayPortBeat||=setInterval(relayPortTick,20000);sock.send(await relaySeal({kind:"port-open",sid,port,path,protocols}))})();line.catch(()=>{relayPorts.delete(sid);on.close(1006)});
  p.end=()=>{void relaySeal({kind:"port-close",sid}).then(f=>{if(sock?.readyState===WebSocket.OPEN)sock.send(f)})};
  const put=m=>{line=line.then(async()=>{const f=await relaySeal({...m,sid});if(relayPorts.has(sid)&&sock.readyState===WebSocket.OPEN)sock.send(f)});line.catch(()=>{})};
  return{send:(bytes,t)=>{for(let i=0;i<bytes.length||i===0;i+=700000)put({kind:"port-data",b:relayB64(bytes.subarray(i,i+700000)),...(t?{t:1}:{}),...(i+700000<bytes.length?{more:1}:{})})},
    close:()=>{put({kind:"port-close"});line.finally(()=>{if(relayPorts.delete(sid))on.close(1000)}).catch(()=>{})}}};
`;

/** In the framed page, before its own scripts. A socket to another host stays the browser's own. */
export const portSocketShim = String.raw`(()=>{const port=location.pathname.split("/")[2],Native=WebSocket;
let host=null;try{for(let w=window;w!==w.parent;){w=w.parent;if(w.phiPortSocket){host=w;break}}}catch{}if(!host)return;
class PortSocket extends EventTarget{
  constructor(url,protocols){super();const u=new URL(url,location.href);this.url=u.href.replace(/^http/,"ws");this.readyState=0;this.binaryType="blob";this.protocol="";this.extensions="";this.bufferedAmount=0;
    const pre="/pin/"+port,path=(u.pathname.startsWith(pre+"/")?u.pathname.slice(pre.length):u.pathname)+u.search;
    const fire=(name,e)=>{this.dispatchEvent(e);this["on"+name]?.(e)};
    this.link=host.phiPortSocket(Number(port),path,[].concat(protocols||[]),{open:p=>{if(this.readyState)return;this.readyState=1;this.protocol=p;fire("open",new Event("open"))},
      message:(b,t)=>{if(this.readyState!==1)return;const own=new Uint8Array(b);fire("message",new MessageEvent("message",{data:t?new TextDecoder().decode(own):this.binaryType==="blob"?new Blob([own]):own.buffer,origin:u.origin}))},
      close:code=>{if(this.readyState===3)return;const clean=code!==1006;this.readyState=3;if(!clean)fire("error",new Event("error"));fire("close",new CloseEvent("close",{code,wasClean:clean}))}},window);this.wait=Promise.resolve()}
  send(d){if(this.readyState===0)throw new DOMException("still connecting","InvalidStateError");if(this.readyState!==1)return;
    /* A Blob is read async; everything after it waits its turn. */if(d instanceof Blob){const b=d.arrayBuffer();this.late=(this.late||0)+1;this.wait=this.wait.then(async()=>{this.link.send(new Uint8Array(await b));this.late--});return}
    const text=typeof d==="string",bytes=text?new TextEncoder().encode(d):ArrayBuffer.isView(d)?new Uint8Array(d.buffer.slice(d.byteOffset,d.byteOffset+d.byteLength)):new Uint8Array(d.slice(0));
    if(this.late)this.wait=this.wait.then(()=>this.link.send(bytes,text));else this.link.send(bytes,text)}
  close(){if(this.readyState>1)return;this.readyState=2;this.wait.then(()=>this.link.close())}}
for(const[k,v]of Object.entries({CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3})){PortSocket[k]=v;PortSocket.prototype[k]=v}
const ours=h=>h===location.host||h==="localhost:"+port||h==="127.0.0.1:"+port;
window.WebSocket=new Proxy(Native,{construct(_,[url,protocols]){const u=new URL(url,location.href);return ours(u.host)?new PortSocket(url,protocols):protocols===undefined?new Native(url):new Native(url,protocols)},get:(t,k)=>t[k]})})()`;
