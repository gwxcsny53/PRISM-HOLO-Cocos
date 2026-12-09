// Run after building OpeningHostDemo for both Web targets. No production API changes.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { WORKSPACE, OUT_DIR, sleep, assert, startStaticServer, launchChromeAndConnect,
  waitForHostDemoReady, waitUntilSpreadReady, waitUntilCompleted, performRealTearDrag,
  waitUntilPackIdle } from './browser-helper.mjs';

const target = process.argv[2] || 'desktop';
const rounds = Number(process.argv[3] || (target === 'desktop' ? 50 : 0));
const soakOnly = process.argv[4] === 'soak-only';
assert(['desktop', 'mobile'].includes(target) && Number.isInteger(rounds) && rounds >= 0, 'arguments');
const out = path.join(WORKSPACE, 'docs/performance/data');
fs.mkdirSync(out, { recursive: true });
const result = { target, rounds, soakOnly, startedAt: new Date().toISOString(),
  sourceHead: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: WORKSPACE, encoding: 'utf8' }).trim(),
  sourceHashes: Object.fromEntries(['assets/scripts/core/card/CardTextureCache.ts','assets/scripts/demo/OpeningHostDemoController.ts'].map(file=>[file,createHash('sha256').update(fs.readFileSync(path.join(WORKSPACE,file))).digest('hex')])),
  modes: [], soak: [], lifecycle: [], errors: null };
const outputName = soakOnly ? `${target}-extended` : target;
const save = () => fs.writeFileSync(path.join(out, `${outputName}.json`), JSON.stringify(result, null, 2) + '\n');
const server = await startStaticServer(path.join(WORKSPACE, `build/web-${target}-host`), 8895);
const { chrome, client } = await launchChromeAndConnect(9355, path.join(OUT_DIR, `${target}-${Date.now()}`),
  target === 'desktop' ? 1320 : 390, target === 'desktop' ? 1120 : 844, target === 'desktop' ? 1 : 2, target === 'mobile');
const H = 'window.__PRISM_HOST_DEMO__';
async function snap() { return client.eval(`${H}.getOpeningSnapshot()`); }
async function checkpoint(label, collect = false) {
  if (collect) await client.send('HeapProfiler.collectGarbage');
  return client.eval(`(() => {
    const comp = cc.director.getScene().getComponentsInChildren('PrismPackOpeningComponent').find(c => c.isValid && c.getState() !== 'disposed');
    const s = ${H}.getOpeningSnapshot();
    const d = cc.director.root.device;
    let nodes = 0; const walk = n => { nodes++; n.children.forEach(walk); }; walk(cc.director.getScene());
    return { label: ${JSON.stringify(label)}, snapshot: s, raw: comp?.demoGetRawState(),
      provider: comp?.assetProvider?.getTelemetry?.() ?? null,
      host: ${H}.getHostSnapshot(), nodes,
      engineAllocatedBytes: { ...d.memoryStatus },
      jsHeapBytes: performance.memory?.usedJSHeapSize ?? null };
  })()`);
}
async function measure(label, ms = 1500) {
  return client.eval(`new Promise(resolve => {
    const c = cc.director.getScene().getComponentsInChildren('PrismPackOpeningComponent').find(c => c.getState() !== 'disposed');
    const frames = []; let prev; let start;
    function tick(t) {
      if (start === undefined) start = t;
      if (prev !== undefined) frames.push({ frameMs: t-prev, cpuUpdateMs: c.cpuUpdateMs, drawCalls: cc.director.root.device.numDrawCalls });
      prev=t;
      if (t-start >= ${ms}) resolve({ label: ${JSON.stringify(label)}, frames }); else requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  })`);
}
async function init(mode) {
  const r = await client.eval(`${H}.reinstantiateWithOptions({ variant: ${JSON.stringify(mode === 'default' ? 'default' : mode === 'custom' ? 'verdant-artwork' : 'minimal')}, useHostInput: true })`);
  assert(r.ok, `initialize ${mode}: ${JSON.stringify(r)}`);
  await sleep(150);
}
function request(i, alternate = false) {
  const decks = [
    ['mochi','voxel','blaze','helios','astral'],
    ['mochi','mochi','mochi','mochi','mochi'],
    ['mochi','voxel','blaze','helios','astral'],
  ];
  const ids = decks[alternate ? i % decks.length : 0];
  return { packId: `s51-${i}`, themeId: alternate ? ['CBL-01','CRM-02','VLT-03','EMR-04','OBS-05','RSE-06'][i%6] : 'VLT-03',
    isGodPack: alternate && i%3===2, cards: ids.map((cardId,j)=>({cardId, variant: ['none','reverse','prism'][alternate ? (i+j)%3 : j%3]})) };
}
async function start(i, alternate = false) {
  const r = await client.eval(`${H}.playCustomRequest(${JSON.stringify(request(i,alternate))})`);
  assert(r.ok, `play ${i}: ${JSON.stringify(r)}`);
  await waitUntilPackIdle(client);
}
async function complete(realDrag) {
  await performRealTearDrag(client, target === 'mobile');
  await client.eval(`${H}.revealAllOpening()`);
  const s = await waitUntilCompleted(client);
  assert(s.settledCount === 5 && s.revealedCount === 5, 'five settled cards');
  assert(!s.audio.droppedVoiceCount && !s.presentation.audioRouterErrors, 'audio no drop/errors');
  return s;
}
async function close() {
  await client.eval(`${H}.closeOpening()`); await sleep(120);
  const s = await snap();
  assert(s.state==='ready' && !s.overlayActive && !s.inputBound && s.ownedPointerCaptures===0 && s.audio.activeVoiceCount===0, 'close restores modal/input/audio');
}
try {
  await client.send('Performance.enable');
  await client.send('Page.navigate', { url:'http://127.0.0.1:8895/' });
  await waitForHostDemoReady(client);
  result.environment = await client.eval(`(() => {
    const gl = document.querySelector('canvas').getContext('webgl2') || document.querySelector('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return { userAgent:navigator.userAgent, viewport:[innerWidth,innerHeight,devicePixelRatio],
      renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null, vendor:ext?gl.getParameter(ext.UNMASKED_VENDOR_WEBGL):null,
      hardwareConcurrency:navigator.hardwareConcurrency, deviceMemory:navigator.deviceMemory,
      canvas:[gl?.drawingBufferWidth,gl?.drawingBufferHeight], visibility:document.visibilityState };
  })()`);
  for (const mode of (soakOnly ? [] : ['default','custom','minimal'])) {
    await init(mode);
    const modeData = { mode, samples: [] }; result.modes.push(modeData);
    for (let rep=0;rep<3;rep++) {
      const t = Date.now(); await start(rep);
      const sealed = await measure('sealed');
      const activePromise = measure('tear-eject-spread', 3200);
      await performRealTearDrag(client,target==='mobile');
      const active = await activePromise;
      await client.eval(`${H}.revealAllOpening()`); await waitUntilCompleted(client);
      const settled = await measure('completed');
      const c = await checkpoint(`${mode}-${rep}`,true);
      modeData.samples.push({ rep, elapsedMs:Date.now()-t, sealed, active, settled, checkpoint:c });
      if (rep===0) await client.screenshot(`${target}-${mode}.png`);
      await close(); save();
    }
    console.log(`${target} ${mode}: 3 complete flows`);
  }
  if (rounds) {
    await init('default');
    for(let i=0;i<rounds;i++) {
      await start(i,true); await complete(false); await close();
      const c = await checkpoint(`round-${i+1}`,true);
      assert(c.snapshot.resources.scopeRefCount===1,'one shared cache scope');
      for(const b of Object.values(c.snapshot.resources.cacheStats.byBucket)) assert(b.entryCount<=b.maxEntries,'cache within soft limit');
      assert(c.host.hostInputEnabled && c.host.localStorageLength===0,'host input/storage restored');
      result.soak.push(c);save();console.log(`SOAK ${i+1}/${rounds} heap=${c.jsHeapBytes} textures=${c.snapshot.resources.uniqueCachedPrintTextures} nodes=${c.nodes}`);
    }
  }
  await init('default');
  for (const action of ['pause-resume','cancel','disable-enable','dispose-playing','dispose-completed']) {
    await start(100);
    const before = await checkpoint(`${action}-before`,true);
    if(action==='pause-resume') {
      await client.eval(`${H}.setOpeningPaused(true)`); const paused=await snap();
      await sleep(250); const after=await snap();
      assert(paused.paused && after.stageState===paused.stageState && ! (await client.eval(`${H}.getHostInputCounters().hostInputEnabled`)), 'pause retains input lease');
      await client.eval(`${H}.setOpeningPaused(false)`); await complete(false); await close();
    } else if(action==='cancel') { await client.eval(`${H}.cancelOpening('s51-lifecycle')`); }
    else if(action==='disable-enable') { const r=await client.eval(`${H}.testDisableEnableLifecycle()`);assert(r.cancelledOnDisable && r.stateAfterEnable==='ready','disable cancels'); }
    else {
      if(action==='dispose-completed') await complete(false);
      const c=await client.eval(`(() => {const c=cc.director.getScene().getComponentsInChildren('PrismPackOpeningComponent').find(c=>c.getState()!=='disposed');c.dispose();return c.getDiagnosticSnapshot()})()`);
      assert(c.state==='disposed' && !c.overlayActive && !c.inputBound && c.audio.activeVoiceCount===0,'dispose clears owned resources');
      await init('default');
    }
    await sleep(150);
    const after=await checkpoint(`${action}-after`,true);
    assert(after.host.hostInputEnabled && !after.snapshot.inputBound,'lifecycle returns host input');
    result.lifecycle.push({action,before,after});save();
  }
  result.errors={console:client.consoleErrors,exceptions:client.pageExceptions,http:client.httpFailures.filter(f=>!f.url.includes('favicon.ico'))};
  assert(!result.errors.console.length&&!result.errors.exceptions.length&&!result.errors.http.length,'no browser errors');
  result.finishedAt=new Date().toISOString();result.status='PASS';save();console.log('VERIFY_S51_OK');
} catch(e) {result.status='FAIL';result.failure=String(e.stack||e);save();throw e;}
finally {client.close();chrome.kill();server.close();}
