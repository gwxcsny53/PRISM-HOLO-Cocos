// Follow the extended soak browser using stable expressions and CDP heap counters.
// No input or presentation changes; sampling is outside frame-time benchmarks.
import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE, sleep } from './browser-helper.mjs';
const file=path.join(WORKSPACE,'docs/performance/data/desktop-extended.json');
const pages=await(await fetch('http://127.0.0.1:9355/json/list')).json();
const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const pending=new Map(),samples=[];
ws.addEventListener('message',e=>{const m=JSON.parse(String(e.data));if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
try{
  await send('Performance.enable');
  let last=-5;
  for(;;){
    let d;try{d=JSON.parse(fs.readFileSync(file,'utf8'));}catch{await sleep(100);continue;}
    if(d.status)break;
    if(d.soak.length<last+5){await sleep(100);continue;}
    const r=await send('Runtime.evaluate',{expression:'window.__PRISM_HOST_DEMO__.getOpeningSnapshot().state',returnByValue:true});
    if(r.result.value!=='ready'){await sleep(30);continue;}
    await send('HeapProfiler.collectGarbage');
    const heap=await send('Runtime.getHeapUsage');
    const {metrics}=await send('Performance.getMetrics');
    last=d.soak.length;
    samples.push({roundAtRequest:last,heap,metrics:Object.fromEntries(metrics.filter(m=>['Nodes','Documents','JSEventListeners','JSHeapUsedSize'].includes(m.name)).map(m=>[m.name,m.value]))});
    fs.writeFileSync(path.join(WORKSPACE,'docs/performance/data/extended-heap-observations.json'),JSON.stringify(samples,null,2)+'\n');
    console.log(last,JSON.stringify(heap));await sleep(200);
  }
}finally{ws.close();}
