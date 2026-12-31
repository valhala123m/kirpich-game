// Проверка браузерной версии на сайте: маршрут /play/ в analytics/server.mjs
// и реальная загрузка игры в headless Chrome с локального сервера.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launch } from './cdp.mjs';

const PORT = 18791, PUBLIC_PORT = 18792;
const BASE = `http://127.0.0.1:${PORT}`;
const temp = mkdtempSync(join(tmpdir(), 'kirpich-web-test-'));
mkdirSync(join(temp, 'data'), { recursive: true });
let failures = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
};
const server = spawn(process.execPath, [
  'analytics/server.mjs',
  '--port', String(PORT), '--public-port', String(PUBLIC_PORT),
  '--data', join(temp, 'data'), '--key', 'test-ingest-key', '--admin-key', 'test-admin-key'
], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d.toString(); });
server.stderr.on('data', (d) => { serverLog += d.toString(); });

const stopServer = async () => {
  try { server.kill(); } catch { /* ignore */ }
  await sleep(350);
  try { rmSync(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); } catch { /* temp */ }
};

let browser;
try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch { /* запускается */ }
    await sleep(100);
  }

  // --- Маршруты и заголовки ---
  const page = await fetch(BASE + '/play/');
  const pageText = await page.text();
  check('/play/ отдаёт HTML игры', page.status === 200 && (page.headers.get('content-type') || '').includes('text/html') && pageText.includes('Мастерская') && pageText.includes('src="game.js?v=1.7.1"') && (page.headers.get('cache-control') || '').includes('no-cache'), { status: page.status, type: page.headers.get('content-type'), cache: page.headers.get('cache-control') });
  const ph = page.headers, pcsp = ph.get('content-security-policy') || '';
  check('/play/ отдаёт CSP, HSTS, XFO, Referrer/Permissions Policy и COOP/CORP', pcsp.includes("default-src 'self'") && pcsp.includes("frame-ancestors 'none'") && pcsp.includes("object-src 'none'") && /max-age=\d+/.test(ph.get('strict-transport-security') || '') && ph.get('x-frame-options') === 'DENY' && ph.get('x-content-type-options') === 'nosniff' && ph.get('referrer-policy') === 'no-referrer' && /geolocation=\(\)/.test(ph.get('permissions-policy') || '') && ph.get('cross-origin-opener-policy') === 'same-origin' && ph.get('cross-origin-resource-policy') === 'same-origin', { csp: pcsp.slice(0, 120), hsts: ph.get('strict-transport-security'), xfo: ph.get('x-frame-options'), coop: ph.get('cross-origin-opener-policy'), corp: ph.get('cross-origin-resource-policy') });
  const redirect = await fetch(BASE + '/play', { redirect: 'manual' });
  check('/play перенаправляет на /play/', redirect.status === 301 && redirect.headers.get('location') === '/play/', { status: redirect.status, location: redirect.headers.get('location') });
  const assets = [
    ['style.css', 'text/css', '.skin-card'],
    ['game.js', 'javascript', 'paintBrick'],
    ['analytics.js', 'javascript', 'KirpichAnalytics'],
    ['analytics-config.js', 'javascript', 'KIRPICH_ANALYTICS_CONFIG']
  ];
  let assetsOk = true;
  const assetSummary = {};
  for (const [file, typePart, marker] of assets) {
    const r = await fetch(`${BASE}/play/${file}`);
    const body = await r.text();
    assetSummary[file] = { status: r.status, bytes: body.length, cache: r.headers.get('cache-control') };
    if (!(r.status === 200 && (r.headers.get('content-type') || '').includes(typePart) && body.includes(marker) && r.headers.get('x-content-type-options') === 'nosniff')) assetsOk = false;
  }
  check('все ассеты игры отдаются с верными типами и заголовками', assetsOk, assetSummary);

  // --- Безопасность: чужие файлы и обход каталога недоступны ---
  let blocked = true;
  for (const probe of ['/play/server.mjs', '/play/../server.mjs', '/play/%2e%2e%2fserver.mjs', '/play/deploy/server/kirpich.env', '/play/dashboard.html', '/play/game/../../server.mjs', '/server.mjs', '/dashboard.html']) {
    const r = await fetch(BASE + probe);
    if (r.status !== 404) { blocked = false; console.log('  unexpectedly available:', probe, r.status); }
  }
  check('серверные файлы недоступны через /play/ (только белый список)', blocked);
  const root = await fetch(BASE + '/');
  const rootHtml = await root.text();
  check('админ-панель на / осталась на месте', root.status === 200 && rootHtml.includes('kirpich') && rootHtml !== pageText, { rootBytes: rootHtml.length });
  const statsNoAuth = await fetch(BASE + '/api/stats');
  check('/api/stats без пароля по-прежнему отвечает 401', statsNoAuth.status === 401, statsNoAuth.status);
  const noPost = await fetch(BASE + '/play/', { method: 'POST' });
  check('POST на /play/ запрещён', noPost.status === 405, noPost.status);

  // --- Настоящая загрузка игры в браузере ---
  browser = await launch({ width: 1280, height: 960, dpr: 1, port: 9344 });
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*kirpich.zakenl2valakas.xyz*', '*ipwho.is*'] });
  await browser.goto(BASE + '/play/');
  await sleep(500);
  let s = await browser.eval('window.__brickGame.snapshot()');
  const loc = await browser.eval('location.href');
  check('игра открывается по /play/ в настоящем браузере', s.state === 'menu' && s.activeSkin === 'classic' && s.ui.startVisible && s.best === 0 && s.achievements.length === 0 && loc === BASE + '/play/', { loc, state: s.state });
  const loaded = await browser.eval(`(() => ({ style: getComputedStyle(document.querySelector('.title-main')).fontFamily, overlay: getComputedStyle(document.getElementById('screenStart')).justifyContent, canvas: [document.getElementById('game').width, document.getElementById('game').height], analytics: !!(window.KirpichAnalytics), analyticsHeadlessOff: window.KirpichAnalytics ? window.KirpichAnalytics.enabled : null }))()`);
  check('стили, холст и модуль аналитики загрузились', loaded.style.includes('Arial') && loaded.overlay === 'space-between' && loaded.canvas[0] > 400 && loaded.analytics && loaded.analyticsHeadlessOff === false, loaded);
  await browser.eval('window.__brickGame.setDebugSeed(7); true');
  await browser.eval(`(() => {
    window.__auto = setInterval(() => {
      const g = window.__brickGame; const s = g.snapshot(); if (s.state !== 'playing') return;
      let o = null; for (const c of s.obstacles) { if (c.x + c.w > s.player.x - 26) { o = c; break; } }
      const target = o ? o.laneY : 330; const off = o && o.type === 'pigeon' ? 28 : 16;
      if (s.player.y > target + off && s.player.vy > -110) g.flap();
    }, 8); return true;
  })()`);
  await browser.eval("document.getElementById('btnStart').click(); true");
  const t0 = Date.now();
  let reached = null;
  while (Date.now() - t0 < 12000) {
    s = await browser.eval('window.__brickGame.snapshot()');
    if (s.state !== 'playing') break;
    if (s.score >= 2) { reached = s; break; }
    await sleep(60);
  }
  check('на сайте автоигрок проходит дома и набирает очки', !!reached && reached.state === 'playing' && reached.score >= 2, reached ? { score: reached.score } : { state: s.state, score: s.score });
  mkdirSync('tests/shots', { recursive: true });
  await browser.shot('tests/shots/web-local-play.png');
  const w = await browser.eval('window.__brickGame.snapshot().ui.wardrobeVisible');
  check('мастерская доступна и на сайте', w === false && (await browser.eval("document.getElementById('btnWardrobe').textContent.includes('Мастерская')")) === true);
  await browser.eval('window.__auto && clearInterval(window.__auto); true');
  check('в консоли браузера нет ошибок', browser.errors.length === 0, browser.errors);

  console.log(failures === 0 ? '\nWEB GAME CHECKS PASSED' : `\n${failures} WEB CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('WEB GAME TEST ABORTED:', e);
  console.error('server log tail:', serverLog.slice(-1500));
  if (browser) console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
  await stopServer();
}
