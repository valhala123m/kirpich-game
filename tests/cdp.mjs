// Мини-драйвер Chrome DevTools Protocol без внешних зависимостей.
// Используется только для тестирования игры.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export { sleep };

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
export const GAME_URL = pathToFileURL(join(process.cwd(), 'index.html')).href;

export async function launch({ width = 1280, height = 960, dpr = 1, port = 9333, mobile = false, requireGesture = false } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'brick-cdp-'));
  const proc = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    ...(requireGesture ? [] : ['--autoplay-policy=no-user-gesture-required']), '--mute-audio',
    `--window-size=${width},${height}`,
    'about:blank'
  ], { stdio: 'ignore' });

  let target = null;
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page');
      if (target) break;
    } catch { /* Chrome ещё поднимается */ }
    await sleep(100);
  }
  if (!target) throw new Error('Chrome DevTools target not found');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let nextId = 1;
  const pending = new Map();
  const events = [];
  const errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    } else if (msg.method) {
      events.push(msg);
      if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception');
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        errors.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
      }
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = nextId++;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: dpr, mobile,
    screenWidth: width, screenHeight: height
  });

  const api = {
    send, events, errors,
    async goto(url = GAME_URL, readyExpr = '!!window.__brickGame') {
      const loaded = new Promise((res) => {
        const timer = setInterval(() => {
          if (events.some((e) => e.method === 'Page.loadEventFired')) { clearInterval(timer); res(); }
        }, 30);
      });
      events.length = 0;
      await send('Page.navigate', { url });
      await loaded;
      await api.waitFor(readyExpr);
    },
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    },
    async waitFor(expression, timeout = 5000) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        if (await api.eval(expression)) return true;
        await sleep(40);
      }
      throw new Error('waitFor timeout: ' + expression);
    },
    async shot(file, clip) {
      const params = { format: 'png', fromSurface: true, captureBeyondViewport: false };
      if (clip) params.clip = { ...clip, scale: 1 };
      const r = await send('Page.captureScreenshot', params);
      writeFileSync(file, Buffer.from(r.data, 'base64'));
      return file;
    },
    async metrics(width, height, dpr = 1, mobile = false) {
      await send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: dpr, mobile,
        screenWidth: width, screenHeight: height
      });
      await sleep(150);
    },
    async key(code, key, text) {
      const down = { type: 'keyDown', code, key, windowsVirtualKeyCode: key === ' ' ? 32 : key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0 };
      if (text) down.text = text;
      await send('Input.dispatchKeyEvent', down);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key });
    },
    async close() {
      try { ws.close(); } catch { /* ignore */ }
      try { proc.kill(); } catch { /* ignore */ }
      await sleep(250);
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 120 }); } catch { /* профиль во временной папке */ }
    }
  };
  return api;
}
