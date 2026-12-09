import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE } from './browser-helper.mjs';
const dir=path.join(WORKSPACE,'docs/performance/data');
function distribution(values){
  const x=values.filter(Number.isFinite).sort((a,b)=>a-b);
  if(!x.length)return null;
  const q=p=>x[Math.floor((x.length-1)*p)];
  return {samples:x.length,mean:x.reduce((a,b)=>a+b,0)/x.length,p50:q(.5),p95:q(.95),p99:q(.99),max:x.at(-1),over33_333:x.filter(v=>v>1000/30).length,over50:x.filter(v=>v>50).length};
}
const summary={};
for(const target of ['desktop','mobile']){
  if(!fs.existsSync(path.join(dir,`${target}.json`)))continue;
  const d=JSON.parse(fs.readFileSync(path.join(dir,`${target}.json`),'utf8'));
  const extendedFile=path.join(dir,`${target}-extended.json`);
  const extended=fs.existsSync(extendedFile)?JSON.parse(fs.readFileSync(extendedFile,'utf8')):null;
  const modes=d.modes.map(m=>({mode:m.mode,stages:Object.fromEntries(['sealed','active','settled'].map(stage=>{
    const f=m.samples.flatMap(s=>s[stage].frames);
    const frameMs=distribution(f.map(x=>x.frameMs));
    return[stage,{fps:1000/frameMs.mean,frameMs,cpuMs:distribution(f.map(x=>x.cpuUpdateMs)),drawCalls:distribution(f.map(x=>x.drawCalls))}];
  })),cache:m.samples.at(-1).checkpoint.snapshot.resources.cacheStats}));
  const longRun=d.rounds>=(extended?.rounds??0)?d:extended;
  const checkpoints=longRun.soak.map(s=>({round:Number(s.label.split('-')[1]),heap:s.jsHeapBytes,textureBytes:s.engineAllocatedBytes.textureSize,bufferBytes:s.engineAllocatedBytes.bufferSize,nodes:s.nodes,cacheEntries:s.snapshot.resources.uniqueCachedPrintTextures,cacheBytes:s.snapshot.resources.cacheStats.estimatedBytes,refs:s.snapshot.resources.cacheStats.totalRefCount,provider:s.provider,voices:s.snapshot.audio.activeVoiceCount}));
  summary[target]={status:d.status,soakSource:longRun===d?`${target}.json`:`${target}-extended.json`,environment:d.environment,modes,soak:checkpoints,lifecycle:d.lifecycle?.map(l=>l.action)};
}
fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary,null,2));
