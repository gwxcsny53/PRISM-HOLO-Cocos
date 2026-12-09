import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WORKSPACE = fileURLToPath(new URL('../../', import.meta.url));
const BUILD_HOST_DESKTOP = `${WORKSPACE}/build/web-desktop-host`;
const BUILD_HOST_MOBILE = `${WORKSPACE}/build/web-mobile-host`;
const BUILD_OPEN_DESKTOP = `${WORKSPACE}/build/web-desktop`;
const BUILD_CARD_DESKTOP = `${WORKSPACE}/build/web-desktop-card`;
const OUT_DIR = `${WORKSPACE}/local/reference/s5.1`;
const CHROME_PATH = process.env.PRISM_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.ccon': 'application/octet-stream',
  '.cconb': 'application/octet-stream',
};

fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (cond, msg) => {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
};

function startStaticServer(rootDir, port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.resolve(rootDir, rel);
      if (!fullPath.startsWith(path.resolve(rootDir) + path.sep)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      fs.readFile(fullPath, (err, buf) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        res.end(buf);
      });
    });
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageExceptions = [];
    this.httpFailures = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const type = msg.params?.type;
        const text = (msg.params?.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        if (type === 'error') this.consoleErrors.push(text);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.pageExceptions.push(JSON.stringify(msg.params.exceptionDetails));
      } else if (msg.method === 'Network.responseReceived') {
        const r = msg.params?.response;
        if (r && r.status >= 400) {
          this.httpFailures.push({ url: r.url, status: r.status });
        }
      } else if (msg.method === 'Network.loadingFailed') {
        this.httpFailures.push({ url: msg.params?.requestId || 'unknown', status: 0, errorText: msg.params?.errorText });
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(`JS Exception: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result ? res.result.value : undefined;
  }
  async mouseClick(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(30);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  }
  async mouseDrag(x0, y0, x1, y1, steps = 14) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0, button: 'none', buttons: 0 });
    await sleep(20);
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await this.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: x0 + (x1 - x0) * t,
        y: y0 + (y1 - y0) * t,
        button: 'left',
        buttons: 1,
      });
      await sleep(22);
    }
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });
  }
  async touchDrag(x0, y0, x1, y1, steps = 14) {
    await this.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await this.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, id: 1 }],
      });
      await sleep(22);
    }
    await this.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  async pressKey(key, code, keyCode) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
    await sleep(30);
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  }
  async screenshot(fileName) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT_DIR, fileName), Buffer.from(data, 'base64'));
  }
  close() {
    this.ws.close();
  }
}

function classifyNetworkFailures(failures) {
  const nonFavicon = [];
  const favicon = [];
  for (const f of failures) {
    if (String(f.url).includes('favicon.ico')) favicon.push(f);
    else nonFavicon.push(f);
  }
  return { nonFavicon, favicon };
}

async function launchChromeAndConnect(cdpPort, userDataDir, w, h, dpr, mobile) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const chrome = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      '--disable-gpu-sandbox',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      `--window-size=${w},${h}`,
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const pages = await res.json();
      const page = pages.find((p) => p.type === 'page');
      if (page) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {}
    await sleep(150);
  }
  if (!wsUrl) throw new Error('CDP connection timeout');

  const client = new CdpClient(wsUrl);
  await client.send('Page.enable');
  await client.send('Runtime.enable');
  await client.send('Network.enable');
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: w,
    height: h,
    deviceScaleFactor: dpr,
    mobile,
  });
  return { chrome, client };
}

async function waitForHostDemoReady(client) {
  for (let i = 0; i < 120; i++) {
    const ok = await client.eval(`Boolean(
      window.__PRISM_HOST_DEMO__ &&
      window.__PRISM_HOST_DEMO__.getOpeningSnapshot()?.state === 'ready'
    )`);
    if (ok) return;
    await sleep(150);
  }
  throw new Error('Timed out waiting for __PRISM_HOST_DEMO__');
}

async function waitUntilSpreadReady(client) {
  for (let i = 0; i < 90; i++) {
    const st = await client.eval('window.__PRISM_HOST_DEMO__.getOpeningSnapshot()');
    if (st && st.spreadReady && st.stageState === 'spread') return st;
    await sleep(80);
  }
  throw new Error('Timed out waiting for spreadReady');
}

async function waitUntilCompleted(client) {
  for (let i = 0; i < 90; i++) {
    const st = await client.eval('window.__PRISM_HOST_DEMO__.getOpeningSnapshot()');
    if (st && st.state === 'completed' && st.unrevealedCount === 0) return st;
    await sleep(80);
  }
  throw new Error('Timed out waiting for state === completed');
}

async function waitUntilPackIdle(client) {
  for (let i = 0; i < 40; i++) {
    const st = await client.eval('window.__PRISM_HOST_DEMO__.getOpeningSnapshot()');
    if (st && st.stageState === 'idle' && st.packStageState === 'idle') return st;
    await sleep(60);
  }
  return client.eval('window.__PRISM_HOST_DEMO__.getOpeningSnapshot()');
}

async function performRealTearDrag(client, isTouch = false) {
  const snap = await waitUntilPackIdle(client);
  const vp = snap.viewport;
  const cx = vp.rectLeft + vp.rectWidth * 0.5;
  const cy = vp.rectTop + vp.rectHeight * 0.5;
  const yTear = cy - vp.packHeightCss * 0.36;
  const xStart = cx - vp.packWidthCss * 0.42;
  const xEnd = cx + vp.packWidthCss * 0.52;
  if (isTouch) {
    await client.touchDrag(xStart, yTear, xEnd, yTear, 16);
  } else {
    await client.mouseDrag(xStart, yTear, xEnd, yTear, 16);
  }
  return waitUntilSpreadReady(client);
}


export { WORKSPACE, OUT_DIR, CHROME_PATH, sleep, assert, startStaticServer, launchChromeAndConnect, waitForHostDemoReady, waitUntilSpreadReady, waitUntilCompleted, performRealTearDrag, waitUntilPackIdle };
