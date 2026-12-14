// The service worker's part of preview (brook 11-23): /phi-media/<v>/<name>?p=<path>&m=<mime> is a real URL for the phone's
// native <video>/<audio>. Safari asks it with HTTP Range; the worker asks the page that played it for the 1 MB piece holding
// the start (the page reads its cache, or the Mac through the relay) and answers 206 Partial Content with Content-Range.
// So playback starts after the first piece, a seek fetches only the piece it lands in, and nothing has a size cap.
export const previewWorker = String.raw`
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(u.origin!==location.origin||!u.pathname.startsWith("/phi-media/"))return;
  e.respondWith((async()=>{const v=u.pathname.split("/")[2],path=u.searchParams.get("p")||"",mime=u.searchParams.get("m")||"application/octet-stream";
    const m=/bytes=(\d+)-(\d*)/.exec(e.request.headers.get("range")||""),start=m?Number(m[1]):0;
    const ask=async c=>c&&await new Promise(res=>{const ch=new MessageChannel();const t=setTimeout(()=>res(null),60000);ch.port1.onmessage=x=>{clearTimeout(t);res(x.data)};c.postMessage({phiPiece:{path,v,start}},[ch.port2])});
    let r=await ask(e.clientId&&await self.clients.get(e.clientId));
    if(!r)for(const c of await self.clients.matchAll({type:"window"})){r=await ask(c);if(r)break}
    if(!r||r.error)return new Response(r?.error||"Mac did not answer",{status:502});
    if(start>=r.total)return new Response(null,{status:416,headers:{"content-range":"bytes */"+r.total}});
    const end=Math.min(r.end,m&&m[2]?Number(m[2])+1:r.end),body=new Uint8Array(r.buf).subarray(start-r.start,end-r.start);
    return new Response(body,{status:m?206:200,headers:{"content-type":mime,"accept-ranges":"bytes","content-length":String(body.length),"cache-control":"no-store",...(m?{"content-range":"bytes "+start+"-"+(end-1)+"/"+r.total}:{})}})})())});
`;
