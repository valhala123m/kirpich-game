// Проверка боевого сайта: https://kirpich.zakenl2valakas.xyz/play/
// Сверяет файлы с локальными, проверяет защиту админки и реально играет в браузере.
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const ORIGIN = 'https://kirpich.zakenl2valakas.xyz';
const PAGE = ORIGIN + '/play/';
let failures = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
};
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

let browser;
try {
  // --- 1. HTTP: файлы совпадают с локальной сборкой, лишнее закрыто ---
  const files = ['index.html', 'style.css', 'game.js', 'analytics.js', 'analytics-config.js'];
  let filesOk = true;
  const fileSummary = {};
  for (const file of files) {
    const r = await fetch(`${ORIGIN}/play/${file}`);
    const remote = Buffer.from(await r.arrayBuffer());
    const local = readFileSync(file);
    const same = sha(remote) === sha(local);
    fileSummary[file] = { status: r.status, bytes: remote.length, same };
    if (!(r.status === 200 && same)) filesOk = false;
  }
  check('на сайте лежат ровно те же 5 файлов игры, что и локально (sha256)', filesOk, fileSummary);
  const livePage = await fetch(PAGE);
  const pageText = await livePage.text();
  check('HTML на /play/ содержит экраны игры, диалог данных и ARIA Tabs', pageText.includes('id="screenWardrobe"') && pageText.includes('id="screenAwards"') && pageText.includes('id="skinGrid"') && pageText.includes('id="btnPrivacy"') && pageText.includes('id="tabSkins"') && pageText.includes('aria-controls="skinGrid"'));
  const lh = livePage.headers, lcsp = lh.get('content-security-policy') || '';
  check('боевой /play/ отдаёт CSP, HSTS, XFO, Permissions Policy и COOP/CORP', lcsp.includes("default-src 'self'") && lcsp.includes("frame-ancestors 'none'") && /max-age=\d+/.test(lh.get('strict-transport-security') || '') && lh.get('x-frame-options') === 'DENY' && lh.get('x-content-type-options') === 'nosniff' && lh.get('referrer-policy') === 'no-referrer' && /geolocation=\(\)/.test(lh.get('permissions-policy') || '') && lh.get('cross-origin-opener-policy') === 'same-origin' && lh.get('cross-origin-resource-policy') === 'same-origin', { csp: lcsp.slice(0, 120), hsts: lh.get('strict-transport-security'), xfo: lh.get('x-frame-options'), coop: lh.get('cross-origin-opener-policy'), corp: lh.get('cross-origin-resource-policy') });

  const blockedPaths = ['/play/server.mjs', '/play/index.js', '/play/%2e%2e%2fserver.mjs', '/play/%2e%2e/%2e%2e/etc/passwd', '/play/package.json', '/play/deploy/server/kirpich.env', '/server.mjs', '/analytics-config.js'];
  let blockedOk = true;
  const blockedStatuses = {};
  for (const p of blockedPaths) {
    const r = await fetch(ORIGIN + p);
    blockedStatuses[p] = r.status;
    if (r.status !== 404) blockedOk = false;
  }
  check('за пределами белого списка всё закрыто (404)', blockedOk, blockedStatuses);
  const admin = await fetch(ORIGIN + '/');
  const adminHtml = await admin.text();
  const stats = await fetch(ORIGIN + '/api/stats');
  check('админ-панель на / жива (без обещаний IP), а /api/stats без входа отвечает 401', admin.status === 200 && adminHtml.includes('password') && adminHtml.includes('Политика данных') && !adminHtml.includes('увидеть, кто запускал приложение, их IP') && stats.status === 401, { adminStatus: admin.status, adminBytes: adminHtml.length, stats: stats.status });
  const health = await (await fetch(ORIGIN + '/api/health')).json();
  check('сервис аналитики здоров, /api/health не отдаёт телеметрию', health.ok === true && Object.keys(health).length === 1, health);
  const privacy = await fetch(ORIGIN + '/privacy/');
  const privacyText = await privacy.text();
  const accessibility = await fetch(ORIGIN + '/accessibility/');
  const accessibilityText = await accessibility.text();
  check('боевые страницы политики и доступности открыты и объясняют ограничения', privacy.status === 200 && accessibility.status === 200 &&
    privacyText.includes('Политика обработки данных') && privacyText.includes('90 дней') &&
    accessibilityText.includes('не является полностью доступной для незрячих') &&
    /default-src 'none'/.test(privacy.headers.get('content-security-policy') || ''), { privacy: privacy.status, accessibility: accessibility.status });

  // --- 2. Браузер: игра по HTTPS, гардероб и полёт ---
  browser = await launch({ width: 1280, height: 960, dpr: 1, port: 9345 });
  // На время теста отключаем аналитику до запуска скриптов страницы: тестовый запуск не попадёт в статистику.
  await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('brick-flight-analytics-off-v1', '1'); } catch (e) {}" });
  await browser.goto(PAGE);
  await sleep(700);
  let s = await browser.eval('window.__brickGame.snapshot()');
  const meta = await browser.eval(`(() => ({ href: location.href, title: document.title, protocol: location.protocol, analyticsOff: window.KirpichAnalytics ? window.KirpichAnalytics.preference === false && window.KirpichAnalytics.enabled === false : null, secure: window.isSecureContext, storage: (() => { try { localStorage.setItem('__t','1'); localStorage.removeItem('__t'); return true; } catch (e) { return false; } })() }))()`);
  const buildLine = await browser.eval("document.querySelector('.build-line') ? document.querySelector('.build-line').textContent : ''");
  check('игра открывается в браузере по HTTPS на /play/ (сборка 1.7.2)', s.state === 'menu' && meta.href === PAGE && meta.protocol === 'https:' && meta.secure === true && buildLine.includes('1.7.2'), { ...meta, buildLine });
  check('на сайте чистый старт: классика, 1/9 обликов, 0 кирпичиков, 0/10 достижений', s.activeSkin === 'classic' && s.unlockedSkins.length === 1 && s.ui.skinCount === '1/9' && s.ui.menuCoins === '0' && s.ui.awardsCount === '0/10' && meta.storage && meta.analyticsOff, { skin: s.activeSkin, skinCount: s.ui.skinCount, coins: s.ui.menuCoins, awards: s.ui.awardsCount });
  mkdirSync('screenshots', { recursive: true });
  await browser.shot('screenshots/site-play-menu.png');
  await browser.eval("document.getElementById('btnPrivacy').click(); true");
  await sleep(320);
  const privacyUi = await browser.eval("({ open: !document.getElementById('screenPrivacy').classList.contains('is-hidden'), active: document.activeElement && document.activeElement.id, links: Array.from(document.querySelectorAll('#screenPrivacy a')).map((a) => a.href) })");
  check('на боевом сайте открывается диалог «о данных» с фокусом и ссылками', privacyUi.open && privacyUi.active === 'btnPrivacyClose' && privacyUi.links.includes(ORIGIN + '/privacy/') && privacyUi.links.includes(ORIGIN + '/accessibility/'), privacyUi);
  await browser.key('Escape', 'Escape');
  await sleep(350);

  await browser.eval("document.getElementById('btnWardrobe').click(); true");
  await sleep(500);
  s = await browser.eval('window.__brickGame.snapshot()');
  const cards = await browser.eval("document.querySelectorAll('#skinGrid .skin-card').length + ':' + document.querySelectorAll('#skinGrid .skin-card.is-locked').length");
  check('мастерская на сайте открывается: 9 обликов (3 товарных) в каталоге, 8 закрыты', s.ui.wardrobeOpen === true && cards === '9:8' && s.ui.shopTab === 'skins', { cards, hint: s.ui.wardrobeHint });
  check('на сайте после первого клика играет фоновая музыка', s.audio.context === 'running' && s.audio.musicReady === true && s.audio.lastMusicState === 'menu' && s.audio.musicLevel === 0.82 && s.audio.barsScheduled >= 1 && s.audio.notesScheduled >= 20, s.audio);
  await browser.shot('screenshots/site-play-wardrobe.png');
  await browser.key('Escape', 'Escape');
  await sleep(350);
  s = await browser.eval('window.__brickGame.snapshot()');
  check('Escape возвращает в меню', s.ui.wardrobeOpen === false && s.ui.startVisible === true && s.state === 'menu');

  // Автоигрок: проверяем, что кнопка старта и физика работают на боевом сайте.
  await browser.eval(`(() => {
    const g = window.__brickGame; g.setDebugSeed(7);
    window.__auto = setInterval(() => {
      const s = g.snapshot(); if (s.state !== 'playing') return;
      let o = null; for (const c of s.obstacles) { if (c.x + c.w > s.player.x - 26) { o = c; break; } }
      const target = o ? o.laneY : 330; const off = o && o.type === 'pigeon' ? 28 : 16;
      if (s.player.y > target + off && s.player.vy > -110) g.flap();
    }, 8);
    return true;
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
  check('на боевом сайте автоигрок набирает минимум 2 очка', !!reached && reached.state === 'playing' && reached.score >= 2, reached ? { score: reached.score, speed: reached.speed } : { state: s.state, score: s.score });
  if (reached) {
    // Снимок делаем вскоре после второго очка, пока идёт полёт.
    await browser.shot('screenshots/site-play.png');
  }
  await browser.eval('window.__auto && clearInterval(window.__auto); true');
  check('в консоли страницы сайта нет ошибок', browser.errors.length === 0, browser.errors);

  console.log(failures === 0 ? '\nLIVE SITE CHECKS PASSED' : `\n${failures} LIVE CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('LIVE SITE TEST ABORTED:', e);
  if (browser) console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
}
