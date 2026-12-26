// TEMPORARY (part B): what one hub worker spends, by load, profiled after its start
import { scratch, startHub, ask, sleep, pids } from "./rig.mjs"; import { snapshot } from "./data.mjs";
const s=scratch(); try{ const h=await startHub(s), all=pids(s,20).map((p,i)=>snapshot(i,p,process.env.BIG?{outputChars:7500}:{}));
console.log(`== ${process.env.LABEL} snapshot ${(JSON.stringify(all[0]).length/1024).toFixed(0)} KB`);
for(const x of all) await h.call("PUT","/agent/"+x.id,x); const ac=new AbortController(); s.after(()=>ac.abort());
for(const x of all)(async()=>{for(;;)await h.call("GET","/agent/"+x.id+"/next",undefined,ac.signal)})().catch(()=>{});
const ev=await fetch(h.base+"/api/events",{headers:{authorization:"Bearer "+"b".repeat(32)},signal:ac.signal});(async()=>{for await(const _ of ev.body);})().catch(()=>{});
const top=p=>{const by=new Map(p.nodes.map(n=>[n.id,n])),par=new Map();for(const n of p.nodes)for(const c of n.children??[])par.set(c,n.id);const S={},T={},nm=n=>{const f=n.callFrame;return f.functionName+" "+f.url.split("/").slice(-2).join("/")+":"+(f.lineNumber+1)};let tot=0;
p.samples.forEach((id,i)=>{const ms=p.timeDeltas[i]/1000,n=nm(by.get(id));if(/^\((idle|program)/.test(n))return;tot+=ms;S[n]=(S[n]??0)+ms;const seen=new Set();for(let k=id;k;k=par.get(k)){const m=nm(by.get(k));if(!seen.has(m)){seen.add(m);T[m]=(T[m]??0)+ms}}});
const sh=o=>Object.entries(o).filter(([k])=>!/^\(root|process\/|:0$|internal\//.test(k)||/garbage|spawnSync|parse|stringify/.test(k)).sort((a,b)=>b[1]-a[1]).slice(0,12).map(([k,v])=>`   ${(100*v/tot).toFixed(1).padStart(5)}% ${k}`).join("\n");return `  on the main thread ${tot.toFixed(0)} ms\n  self\n${sh(S)}\n  with callees\n${sh(T)}`};
const run=async(name,n,f)=>{for(let i=0;i<40;i++)await f(i,all[i%20]);await ask(h.sock,"profile-start");const a=await ask(h.sock,"cpu"),w=[];for(let i=0;i<n;i++){const t=performance.now();await f(i,all[i%20]);w.push(performance.now()-t)}const b=await ask(h.sock,"cpu"),p=await ask(h.sock,"profile-stop");w.sort((x,y)=>x-y);
console.log(`${name}: ${((b.cpuMs-a.cpuMs)/n).toFixed(2)} ms CPU each, answer median ${w[n>>1].toFixed(1)} p90 ${w[Math.floor(n*.9)].toFixed(1)} ms, processes ${(b.spawns-a.spawns)/n}\n${process.env.TOP?top(p):""}`)};
await sleep(1000);await ask(h.sock,"profile-start");let a=await ask(h.sock,"cpu");await sleep(30000);let b=await ask(h.sock,"cpu"),p=await ask(h.sock,"profile-stop");console.log(`idle: ${((b.cpuMs-a.cpuMs)/300).toFixed(2)} % CPU\n${process.env.TOP?top(p):""}`);
await run("PUT",300,(i,x)=>h.call("PUT","/agent/"+x.id,{...x,busy:true,progress:"p"+i}));
await run("stream",600,(i,x)=>{const t="some words ".repeat(i%100*10);return h.call("PUT","/agent/"+x.id+"/stream",{streaming:t,streamingHtml:"<p>"+t})});
}finally{await s.stop()} process.exit();
