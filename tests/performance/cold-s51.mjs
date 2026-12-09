// Diagnostic A/B only: observe first-interaction stalls with/without internal audio.
// This does not change production defaults and is separate from baseline measurements.
import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE, OUT_DIR, sleep, startStaticServer, launchChromeAndConnect, waitForHostDemoReady,
  waitUntilPackIdle, performRealTearDrag } from './browser-helper.mjs';
const server=await startStaticServer(path.join(WORKSPACE,'build/web-desktop-host'),8895);
const report=[];
try{
  for(const audioEnabled of [true,false]) {
    const {chrome,client}=await launchChromeAndConnect(9355,path.join(OUT_DIR,`cold-${audioEnabled}-${Date.now()}`),1320,1120,1,false);
    try{
      await client.send('Page.addScriptToEvaluateOnNewDocument',{source:`
        window.__slowGl=[];
        for(const Type of [WebGLRenderingContext,WebGL2RenderingContext]){
          for(const name of ['compileShader','linkProgram','drawElements','drawArrays','bufferSubData','texImage2D']){
            const original=Type.prototype[name];if(!original)continue;
            Type.prototype[name]=function(...args){const t=performance.now();const r=original.apply(this,args);const ms=performance.now()-t;if(ms>5)window.__slowGl.push({name,ms,t});return r;};
          }
        }
      `});
      await client.send('Page.navigate',{url:'http://127.0.0.1:8895/'});await waitForHostDemoReady(client);
      await client.eval(`window.__PRISM_HOST_DEMO__.reinstantiateWithOptions({presentation:{audio:{enabled:${audioEnabled}}}})`);
      await client.eval(`window.__PRISM_HOST_DEMO__.playCustomRequest({packId:'cold',cards:['mochi','voxel','blaze','helios','astral'].map(cardId=>({cardId}))})`);
      await waitUntilPackIdle(client);await sleep(1500);
      await client.eval(`(() => {
        const c=cc.director.getScene().getComponentsInChildren('PrismPackOpeningComponent')[0];
        window.__cold={unlocks:[],frames:[],running:true};
        const unlock=c.audio.unlock.bind(c.audio);
        c.audio.unlock=()=>{const t=performance.now();unlock();window.__cold.unlocks.push(performance.now()-t);};
        let prev;function tick(t){if(prev!==undefined)window.__cold.frames.push(t-prev);prev=t;if(window.__cold.running)requestAnimationFrame(tick);}requestAnimationFrame(tick);
      })()`);
      await performRealTearDrag(client);await sleep(250);
      report.push({audioEnabled,...await client.eval(`(() => {window.__cold.running=false;return {...window.__cold,slowGl:window.__slowGl,raw:cc.director.getScene().getComponentsInChildren('PrismPackOpeningComponent')[0].demoGetRawState().stats}})()`),errors:client.consoleErrors});
    }finally{client.close();chrome.kill();await sleep(500);}
  }
}finally{server.close();fs.writeFileSync(path.join(WORKSPACE,'docs/performance/data/cold-probe.json'),JSON.stringify(report,null,2)+'\n');}
console.log(report.map(r=>({audioEnabled:r.audioEnabled,maxFrameMs:Math.max(...r.frames),maxUnlockMs:r.unlocks.length?Math.max(...r.unlocks):null,maxCpuMs:r.raw.maxCpuUpdateMs,slowGl:r.slowGl})));
