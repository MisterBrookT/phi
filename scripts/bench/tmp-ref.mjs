// TEMPORARY (calibration): candidates for the reference work
import { spawnSync } from "node:child_process"; import { snapshot } from "./data.mjs";
const med=xs=>xs.sort((a,b)=>a-b)[xs.length>>1], cpu=f=>{const c=process.cpuUsage();f();const d=process.cpuUsage(c);return (d.user+d.system)/1000};
const text=JSON.stringify(snapshot(0,1));
const json=med(Array.from({length:7},()=>cpu(()=>{for(let i=0;i<20;i++)JSON.stringify(JSON.parse(text)).replace(/[a-z]+ [a-z]+/g,"x").split("\n")})));
const parse=med(Array.from({length:7},()=>cpu(()=>{for(let i=0;i<20;i++)JSON.stringify(JSON.parse(text))})));
const spawn=med(Array.from({length:7},()=>cpu(()=>{for(let i=0;i<20;i++)spawnSync("true")})));
const code='const {readFileSync}=require("fs");await0=import("typescript").then(()=>{const c=process.cpuUsage();console.log((c.user+c.system)/1000)})';
const cold=med(Array.from({length:5},()=>Number(spawnSync(process.execPath,["-e",code],{encoding:"utf8"}).stdout)));
console.log("REF "+JSON.stringify({json,parse,spawn,cold}));
