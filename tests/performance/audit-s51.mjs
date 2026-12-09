import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE, OUT_DIR, sleep, assert, startStaticServer, launchChromeAndConnect, waitForHostDemoReady } from './browser-helper.mjs';

const server = await startStaticServer(path.join(WORKSPACE,'build/web-desktop-host'),8895);
const {chrome,client} = await launchChromeAndConnect(9355,path.join(OUT_DIR,`audit-${Date.now()}`),1320,1120,1,false);
const report={ inventories:[], rebuilds:[], ownedProvider:null };
const H='window.__PRISM_HOST_DEMO__';
async function metrics() {
  await client.send('HeapProfiler.collectGarbage');
  const {metrics}=await client.send('Performance.getMetrics');
  return Object.fromEntries(metrics.filter(m=>['Nodes','Documents','JSEventListeners','JSHeapUsedSize'].includes(m.name)).map(m=>[m.name,m.value]));
}
async function inventory() {
  return client.eval(`(() => {
    const h=cc.director.getScene().getComponentsInChildren('OpeningHostDemoController')[0], c=h.opening;
    const renderers=c.overlayRoot.getComponentsInChildren('cc.MeshRenderer');
    const meshes=new Set(renderers.map(r=>r.mesh).filter(Boolean));
    const materials=new Set(renderers.flatMap(r=>r.sharedMaterials).filter(Boolean));
    const textures=[],seen=new Set();
    function walk(v,p,depth) {
      if(!v||typeof v!=='object'||seen.has(v)||ArrayBuffer.isView(v)||depth>7)return;
      seen.add(v);
      if(v instanceof cc.Texture2D){textures.push({path:p,width:v.width,height:v.height,format:v.getPixelFormat(),mipLevels:v.mipmaps.length,refCount:v.refCount,valid:v.isValid});return;}
      if(v instanceof cc.Node||v instanceof cc.Component||v instanceof cc.Asset)return;
      if(v instanceof Map){for(const [k,x] of v)walk(x,p+'.'+k,depth+1);return;}
      for(const [k,x]of Object.entries(v))walk(x,p+'.'+k,depth+1);
    }
    for(const key of ['packView','spreadView','ribbonView','particleView','stageFeedbackView','pullBannerView'])walk(c[key],key,0);
    return {snapshot:c.getDiagnosticSnapshot(),engineAllocatedBytes:{...cc.director.root.device.memoryStatus},rendererCount:renderers.length,meshCount:meshes.size,materialCount:materials.size,textures,
      provider:h.customAssetProvider.getTelemetry(), hostTextures:Object.entries(h.customAssetProvider.hostTextures).map(([key,t])=>({key,width:t.width,height:t.height,refCount:t.refCount,valid:t.isValid}))};
  })()`);
}
try {
  await client.send('Performance.enable');
  await client.send('Page.navigate',{url:'http://127.0.0.1:8895/'}); await waitForHostDemoReady(client);
  await client.eval(`(() => {
    const proto=cc.Texture2D.prototype, image=Object.getOwnPropertyDescriptor(proto,'image'), destroy=proto.destroy;
    const records=[],map=new WeakMap();window.__s51TextureRecords=records;
    Object.defineProperty(proto,'image',{...image,set(value){
      let r=map.get(this);if(!r){r={ref:new WeakRef(this),stack:new Error().stack,destroyCalls:0};records.push(r);map.set(this,r);}
      image.set.call(this,value);r.width=this.width;r.height=this.height;
    }});
    proto.destroy=function(){const r=map.get(this);if(r)r.destroyCalls++;return destroy.call(this);};
  })()`);
  for(const mode of ['default','verdant-artwork','minimal']){
    assert((await client.eval(`${H}.reinstantiateWithOptions({variant:${JSON.stringify(mode)}})`)).ok,'init');
    assert((await client.eval(`${H}.playCustomRequest({packId:'inventory',cards:['mochi','voxel','blaze','helios','astral'].map(cardId=>({cardId}))})`)).ok,'play');
    await sleep(800);
    report.inventories.push({mode,...await inventory()});
    await client.eval(`${H}.closeOpening()`);
  }
  await client.eval(`${H}.reinstantiateWithOptions({variant:'default'})`); await sleep(200);
  for(let i=0;i<5;i++){
    const before=await inventory();
    const disposed=await client.eval(`(async () => {
      const h=cc.director.getScene().getComponentsInChildren('OpeningHostDemoController')[0];
      const spread=h.opening.spreadView;
      const owned=Object.values(h.opening.packView).filter(v=>v instanceof cc.Texture2D && !Object.values(h.customAssetProvider.hostTextures).includes(v));
      h.disposeCurrentOpening();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return {cache:spread.getResourceSummary().cacheStats,cacheTextureDisposals:window.__s51TextureRecords.filter(r=>r.stack.includes('acquireFromBucket')).map(r=>({width:r.width,height:r.height,destroyCalls:r.destroyCalls})),engineAllocatedBytes:{...cc.director.root.device.memoryStatus},generatedPackTextures:owned.map(t=>({valid:t.isValid})),hostTextures:Object.values(h.customAssetProvider.hostTextures).map(t=>({valid:t.isValid,refCount:t.refCount}))};
    })()`);
    await sleep(150);
    assert(disposed.cache.scopeRefCount===0&&disposed.cache.uniqueTextures===0,'final scope releases all print cache buckets');
    assert(disposed.hostTextures.every(t=>t.valid),'host textures preserved');
    assert(disposed.generatedPackTextures.every(t=>!t.valid),'owned pack textures destroyed');
    assert(disposed.cacheTextureDisposals.length>0&&disposed.cacheTextureDisposals.every(t=>t.destroyCalls===1),'every generated cached texture explicitly destroyed exactly once');
    const emptyMetrics=await metrics();
    await client.eval(`${H}.reinstantiateOpening()`); await sleep(200);
    const after=await inventory();
    assert(after.meshCount===before.meshCount&&after.materialCount===before.materialCount,'mesh/material counts stable across rebuild');
    assert(JSON.stringify(after.hostTextures)===JSON.stringify(before.hostTextures),'host texture refs unchanged');
    report.rebuilds.push({round:i+1,beforeCounts:{meshes:before.meshCount,materials:before.materialCount},disposed,emptyMetrics,readyEngineAllocatedBytes:after.engineAllocatedBytes,readyMetrics:await metrics()});
  }
  const emptyTextureBytes=report.rebuilds.map(r=>r.disposed.engineAllocatedBytes.textureSize);
  assert(Math.max(...emptyTextureBytes)-Math.min(...emptyTextureBytes)<1048576,'no repeated 13.2 MiB texture-allocation growth on disposal/rebuild');
  report.ownedProvider=await client.eval(`(async () => {
    const h=cc.director.getScene().getComponentsInChildren('OpeningHostDemoController')[0];
    const n=cc.instantiate(h.openingPrefab);n.parent=h.node;
    const c=n.getComponent('PrismPackOpeningComponent');await c.initialize();
    await c.play({packId:'owned-provider',cards:['mochi','voxel','blaze','helios','astral'].map(cardId=>({cardId}))});
    const p=c.assetProvider;
    const assets=[...p.borrowedEffects.values(),...p.borrowedTextures.values()];
    const before=assets.map(a=>({uuid:a.uuid,refCount:a.refCount,valid:a.isValid}));
    c.dispose();n.destroy();
    return {before,after:assets.map(a=>({uuid:a.uuid,refCount:a.refCount,valid:a.isValid})),providerAfter:p.getTelemetry(),host:${H}.getHostSnapshot()};
  })()`);
  assert(report.ownedProvider.after.every((a,i)=>a.refCount===report.ownedProvider.before[i].refCount-1),'all borrowed assets decRef exactly once');
  assert(report.ownedProvider.providerAfter.borrowedEffectCount===0&&report.ownedProvider.providerAfter.borrowedTextureCount===0&&report.ownedProvider.providerAfter.inflightCount===0,'provider emptied');
  report.errors={console:client.consoleErrors,exceptions:client.pageExceptions,http:client.httpFailures.filter(f=>!f.url.includes('favicon.ico'))};
  await client.send('HeapProfiler.collectGarbage');
  report.generatedTextureLifecycle=await client.eval(`window.__s51TextureRecords.map(r=>({width:r.width,height:r.height,destroyCalls:r.destroyCalls,collected:!r.ref.deref(),valid:r.ref.deref()?.isValid??null,stack:r.stack}))`);
  assert(!report.errors.console.length&&!report.errors.exceptions.length&&!report.errors.http.length,'no browser errors');
  report.status='PASS';console.log('AUDIT_S51_OK');
}catch(e){report.status='FAIL';report.failure=String(e.stack||e);throw e;}
finally{fs.writeFileSync(path.join(WORKSPACE,'docs/performance/data/resource-audit.json'),JSON.stringify(report,null,2)+'\n');client.close();chrome.kill();server.close();}
