// Optional diagnostic: attach to the measurement browser without driving its UI.
// Raw snapshots remain local; only aggregate node counts/sizes enter the repository.
import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE, OUT_DIR } from './browser-helper.mjs';
const pages=await(await fetch('http://127.0.0.1:9355/json/list')).json();
const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const pending=new Map();const chunks=[];
ws.addEventListener('message',e=>{const m=JSON.parse(String(e.data));if(m.method==='HeapProfiler.addHeapSnapshotChunk')chunks.push(m.params.chunk);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
try{
  await send('HeapProfiler.enable');await send('HeapProfiler.collectGarbage');await send('HeapProfiler.takeHeapSnapshot');
  const text=chunks.join('');const label=process.argv[2]||'probe';
  fs.writeFileSync(path.join(OUT_DIR,`heap-${label}.heapsnapshot`),text);
  const data=JSON.parse(text),fields=data.snapshot.meta.node_fields,step=fields.length;
  const types=data.snapshot.meta.node_types[0],groups=new Map();
  for(let i=0;i<data.nodes.length;i+=step){
    const type=types[data.nodes[i+fields.indexOf('type')]],name=data.strings[data.nodes[i+fields.indexOf('name')]],bytes=data.nodes[i+fields.indexOf('self_size')];
    const key=type+':'+name;const g=groups.get(key)||{type,name,count:0,bytes:0};g.count++;g.bytes+=bytes;groups.set(key,g);
  }
  const dataset=label.startsWith('extended-')?'desktop-extended.json':'desktop.json';
  const report={label,round:JSON.parse(fs.readFileSync(path.join(WORKSPACE,'docs/performance/data',dataset),'utf8')).soak.length,
    totalsByType:{},groups:[...groups.values()].filter(g=>g.type!=='string'&&g.type!=='concatenated string'&&g.type!=='sliced string').sort((a,b)=>b.bytes-a.bytes)};
  for(const g of groups.values()){const t=report.totalsByType[g.type]||{count:0,bytes:0};t.count+=g.count;t.bytes+=g.bytes;report.totalsByType[g.type]=t;}
  fs.writeFileSync(path.join(WORKSPACE,`docs/performance/data/heap-${label}.json`),JSON.stringify(report,null,2)+'\n');
  console.log(label,report.round,JSON.stringify(report.totalsByType));
}finally{ws.close();}
