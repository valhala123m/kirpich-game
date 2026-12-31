// Сквозная проверка аналитики: браузер → analytics.js → analytics/server.mjs → дашборд.
// Запуск: node tests/analytics.mjs   (нужны Node.js 22+, Chrome и права на запуск Chrome)
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, sleep, GAME_URL } from './cdp.mjs';

const PORT = 8799;
const PUBLIC_PORT = 8800;
const PAGE_PORT = 8801;
const PAGE_BASE = `http://127.0.0.1:${PAGE_PORT}`;
const BASE = `http://127.0.0.1:${PORT}`;
const COLLECT = `http://127.0.0.1:${PORT}/collect`;
const KEY = 'k-test-' + randomBytes(8).toString('hex');
const tempRoot = mkdtempSync(join(tmpdir(), 'kirpich-analytics-test-'));
const archiveDir = join(tempRoot, 'archive');
const pageFile = join(process.cwd(), 'tests', `.tmp-analytics-${randomBytes(4).toString('hex')}.html`);
const tgPageFile = join(process.cwd(), 'tests', `.tmp-analytics-tg-${randomBytes(4).toString('hex')}.html`);
const shotsDir = join(process.cwd(), 'tests', 'shots');
mkdirSync(shotsDir, { recursive: true });

let failures = 0;
let pageServer = null;
function check(name, cond, extra) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''}`);
  if (!cond) failures++;
}
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitUntil(fn, timeout, label) {
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < timeout) {
    try { const v = await fn(); if (v) return v; } catch (e) { lastErr = e; }
    await sleepMs(150);
  }
  throw new Error('timeout: ' + label + (lastErr ? ' (' + lastErr.message + ')' : ''));
}

function startServer(logName) {
  return spawn(process.execPath, ['analytics/server.mjs', '--port', String(PORT), '--public-port', String(PUBLIC_PORT), '--data', archiveDir, '--key', KEY], {
    cwd: process.cwd(), stdio: 'ignore', windowsHide: true
  });
}

const stats = async () => (await fetch(BASE + '/api/stats', { cache: 'no-store' })).json();
const health = async () => (await fetch(BASE + '/api/health', { cache: 'no-store' })).json();
const postRaw = (url, body, headers) => fetch(url, { method: 'POST', headers: headers || { 'Content-Type': 'text/plain;charset=UTF-8' }, body });

let server = startServer('main');
let browser = null;
try {
  // 1. Сервер поднялся: дашборд на одном порту, приём — на обоих.
  await waitUntil(async () => (await health()).ok, 12000, 'server start');
  check('сервер запущен, дашборд отвечает', (await fetch(BASE + '/')).ok);
  const healthObj = await health();
  check('/api/health отдаёт только ok без телеметрии', healthObj.ok === true && Object.keys(healthObj).length === 1, healthObj);
  const privacyPage = await fetch(BASE + '/privacy/');
  const privacyHtml = await privacyPage.text();
  const accessibilityPage = await fetch(BASE + '/accessibility/');
  const accessibilityHtml = await accessibilityPage.text();
  check('публичные страницы политики и доступности отдаются с CSP без скриптов', privacyPage.status === 200 && accessibilityPage.status === 200 && /default-src 'none'/.test(privacyPage.headers.get('content-security-policy') || '') && /frame-ancestors 'none'/.test(privacyPage.headers.get('content-security-policy') || '') && privacyHtml.includes('Политика обработки данных') && accessibilityHtml.includes('Доступность игры') && !/<script/i.test(privacyHtml + accessibilityHtml), { p: privacyPage.status, a: accessibilityPage.status, csp: privacyPage.headers.get('content-security-policy') });
  const privacyRedirect = await fetch(BASE + '/privacy', { redirect: 'manual' });
  check('/privacy без слэша перенаправляется на /privacy/', privacyRedirect.status === 301 && privacyRedirect.headers.get('location') === '/privacy/');

  // 2. Защита приёма: без ключа / с чужим ключом / не тот метод.
  const noKey = await postRaw(COLLECT, JSON.stringify({ app: 'kirpich', events: [] }));
  check('POST /collect без ключа отклоняется (403)', noKey.status === 403);
  const badKey = await postRaw(COLLECT + '?k=wrong', JSON.stringify({ app: 'kirpich', events: [] }));
  check('POST /collect с неверным ключом отклоняется (403)', badKey.status === 403);
  const garbage = await postRaw(COLLECT + '?k=' + KEY, 'not json');
  check('POST /collect с мусором отклоняется (400)', garbage.status === 400);
  const unknownApp = await postRaw(COLLECT + '?k=' + KEY, JSON.stringify({ app: 'other', events: [] }));
  check('POST /collect с чужим приложением отклоняется (400)', unknownApp.status === 400);
  const preflight = await fetch(COLLECT, { method: 'OPTIONS', headers: { Origin: 'https://kirpich.local', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  check('CORS preflight разрешён только для доверенного origin (WebView2)', preflight.status === 204 && preflight.headers.get('access-control-allow-origin') === 'https://kirpich.local' && /POST/.test(preflight.headers.get('access-control-allow-methods') || '') && preflight.headers.get('access-control-allow-private-network') === null, { acao: preflight.headers.get('access-control-allow-origin'), pna: preflight.headers.get('access-control-allow-private-network') });
  const preflightEvil = await fetch(COLLECT, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
  check('CORS не разрешает чужие origin', preflightEvil.headers.get('access-control-allow-origin') === null);
  check('после отклонённых запросов архив пуст', (await stats()).counts.events === 0);

  // 3. Публичный порт (его открывает туннель) умеет только /collect — дашборд и выгрузки недоступны.
  const pubDash = await fetch(`http://127.0.0.1:${PUBLIC_PORT}/`);
  const pubStats = await fetch(`http://127.0.0.1:${PUBLIC_PORT}/api/stats`);
  const pubExport = await fetch(`http://127.0.0.1:${PUBLIC_PORT}/api/export.csv`);
  check('публичный порт не отдаёт дашборд, API и выгрузки', pubDash.status === 404 && pubStats.status === 404 && pubExport.status === 404, { dash: pubDash.status, stats: pubStats.status, csv: pubExport.status });
  const pubNoKey = await postRaw(`http://127.0.0.1:${PUBLIC_PORT}/collect`, JSON.stringify({ app: 'kirpich', events: [] }));
  check('публичный порт тоже требует ключ', pubNoKey.status === 403);

  // 4. Тестовая страница с настоящим analytics.js.
  const analyticsUrl = PAGE_BASE + '/analytics.js';
  const cfg = {
    enabled: true, endpoint: COLLECT, ingestKey: KEY, gameVersion: '1.0-test',
    flushIntervalMs: 300, batchSize: 5, maxQueue: 400, allowAutomation: true
  };
  writeFileSync(pageFile, [
    '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>analytics test</title></head><body>',
    '<script>window.KIRPICH_ANALYTICS_CONFIG = ' + JSON.stringify(cfg) + ';</script>',
    '<script>try { localStorage.setItem("brick-flight-analytics-on-v1", "1"); } catch (e) {}</script>',
    '<script src="' + analyticsUrl + '"></script>',
    '<script>window.__testReady = true;</script>',
    '</body></html>'
  ].join('\n'), 'utf8');

  browser = await launch({ width: 1440, height: 1100, dpr: 1, port: 9341 });
  pageServer = http.createServer((req, res) => {
    try {
      if (req.url === '/analytics.js') {
        const js = readFileSync(join(process.cwd(), 'analytics.js'));
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(js);
        return;
      }
      const file = req.url && req.url.includes('telegram') ? tgPageFile : pageFile;
      const body = readFileSync(file);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch (e) { res.writeHead(404); res.end('not found'); }
  });
  await new Promise((resolve, reject) => { pageServer.once('error', reject); pageServer.listen(PAGE_PORT, '127.0.0.1', resolve); });
  await browser.goto(PAGE_BASE + '/analytics.html', 'window.__testReady === true');
  await sleepMs(200);

  const info = await browser.eval(`(() => { const A = window.KirpichAnalytics; return { exists: !!A, enabled: A.enabled, pref: A.preference, install: A.installId, session: A.sessionId, queue: A.queueLength, cookies: document.cookie }; })()`);
  check('analytics.js загрузился и включён в тестовом браузере', info.exists && info.enabled && info.pref === true, info);
  check('после opt-in собственные cookie созданы', info.cookies.includes('kirpich_player_id=') && info.cookies.includes('kirpich_first_seen='), info.cookies);
  check('анонимный install_id имеет формат p-…', /^p-[a-f0-9]{16}$/.test(info.install), info.install);
  check('id сеанса имеет формат s-…', /^s-[a-f0-9]{12}$/.test(info.session), info.session);

  // Автоматический app_open должен уйти сам, без вызова flush.
  const auto = await waitUntil(async () => {
    const s = await stats();
    return s.events.some((e) => e.name === 'app_open') ? s : null;
  }, 10000, 'automatic app_open delivery');
  const open = auto.events.find((e) => e.name === 'app_open');
  check('app_open отправился автоматически', auto.counts.events === 1 && open.install === info.install && open.session === info.session);
  check('app_open содержит только минимизированный профиль: ОС, браузер, язык', open.props.os === 'Windows 10/11' && /Chrome/.test(open.props.browser) && open.props.shell === 'браузер' && !!open.props.language && open.props.newInstall === true, { os: open.props.os, browser: open.props.browser, lang: open.props.language });
  check('в профиле нет IP, геолокации, fingerprint, экрана, GPU и cookie', !('net' in open.props) && !('computerName' in open.props) && !('userName' in open.props) && !('ip' in open.props) && open.props.screen === undefined && open.props.cores === undefined && open.props.timezone === undefined && open.props.gpu === undefined && open.props.cookies === undefined && open.props.userAgent === undefined, Object.keys(open.props));
  check('сервер больше не прикладывает сеть и IP к событию', !('net' in open), open.net);

  // 5. Имитируем реальную партию: старты, пауза, продолжение, два падения, звук.
  const tracked = await browser.eval(`(async () => {
    const A = window.KirpichAnalytics;
    A.track('game_start', { attempt: 1, best: 0, restart: false });
    A.track('pause', { score: 1, elapsedMs: 800, auto: false, attempt: 1 });
    A.track('resume', { score: 1, elapsedMs: 800, attempt: 1 });
    A.track('game_over', { score: 3, cause: 'building', rank: 'Кирпич-стажёр', newRecord: true, best: 3, attempt: 1, flaps: 7, firstFlapMs: 250, pauses: 1, durationMs: 2100, speed: 182, crackLevel: 0 });
    A.track('game_start', { attempt: 2, best: 3, restart: true });
    A.track('game_over', { score: 0, cause: 'ground', rank: 'Кирпич-новичок', newRecord: false, best: 3, attempt: 2, flaps: 0, firstFlapMs: -1, pauses: 0, durationMs: 900, speed: 172, crackLevel: 0 });
    A.track('mute', { muted: true });
    await A.flush();
    return { queue: A.queueLength, stats: A.stats };
  })()`);
  check('события поставлены в очередь и отправлены', tracked.queue === 0 && tracked.stats.sentEvents >= 7, tracked);

  const first = await waitUntil(async () => {
    const s = await stats();
    const names = s.events.map((e) => e.name);
    return names.includes('mute') && s.counts.events >= 8 ? s : null;
  }, 15000, 'events delivered to archive');
  const byName = (s, name) => s.events.filter((e) => e.name === name);
  check('в архив дошли все 8 событий партии', first.counts.events === 8, first.events.map((e) => e.name));
  const gos = byName(first, 'game_over');
  check('game_over: счёт, причина, звание и длительность сохранены', gos.length === 2 && gos.some((g) => g.props.score === 3 && g.props.cause === 'building' && g.props.rank === 'Кирпич-стажёр' && g.props.newRecord === true && g.props.flaps === 7 && g.props.durationMs === 2100) && gos.some((g) => g.props.score === 0 && g.props.cause === 'ground' && g.props.newRecord === false), gos.map((g) => g.props));
  check('все события одного запуска имеют один session и install', first.events.every((e) => e.install === info.install && e.session === info.session));
  check('ни одно событие не содержит сеть/IP', first.events.every((e) => !('net' in e)));

  // 6. Повторная доставка того же события не задваивает запись.
  const dupId = 'e-manual-' + randomBytes(6).toString('hex');
  const envelope = { app: 'kirpich', v: 1, game: '1.0-test', install: 'p-aaaaaaaaaaaaaaaa', sentAt: Date.now(), net: { ip: '198.51.100.77', city: 'TestCity' }, events: [{ id: dupId, name: 'game_over', ts: Date.now(), session: 's-manual000001', props: { score: 7, cause: 'pigeon', rank: 'Летучий кирпич', newRecord: false, best: 7, attempt: 1, flaps: 14, firstFlapMs: 200, pauses: 0, durationMs: 4200, speed: 194, crackLevel: 0, userAgent: 'OldAgent/1.0', screen: '1280×720', timezone: 'Europe/Kyiv', gpu: { renderer: 'TestGPU' }, net: { ip: '198.51.100.77', city: 'TestCity' } } }] };
  for (let i = 0; i < 2; i++) {
    const r = await postRaw(`http://127.0.0.1:${PUBLIC_PORT}/collect?k=${encodeURIComponent(KEY)}`, JSON.stringify(envelope));
    if (!r.ok) throw new Error('manual publish failed HTTP ' + r.status);
    await sleepMs(250);
  }
  const withDup = await waitUntil(async () => {
    const s = await stats();
    return s.events.some((e) => e.id === dupId) ? s : null;
  }, 10000, 'manual event delivered');
  await sleepMs(300);
  const afterDup = await stats();
  check('дубль события сохраняется один раз', afterDup.events.filter((e) => e.id === dupId).length === 1 && afterDup.counts.events === 9 && afterDup.counts.duplicates >= 1, { events: afterDup.counts.events, duplicates: afterDup.counts.duplicates });
  check('второй игрок появился в архиве отдельно', withDup.events.filter((e) => e.install === 'p-aaaaaaaaaaaaaaaa').length === 1);
  const storedLegacy = afterDup.events.find((e) => e.id === dupId);
  check('сервер выбрасывает IP/гео/fingerprint из запросов старых клиентов', storedLegacy && !('net' in storedLegacy) && ['userAgent', 'screen', 'timezone', 'gpu', 'net'].every((k) => storedLegacy.props[k] === undefined), storedLegacy && Object.keys(storedLegacy.props || {}));

  // 7. Переключатель «отключить статистику» действительно останавливает отправку.
  const offInfo = await browser.eval(`(() => { const A = window.KirpichAnalytics; A.setEnabled(false); A.track('game_over', { score: 999, cause: 'debug' }); A.track('app_open', { sentinel: 'while-off' }); return { pref: A.preference, enabled: A.enabled, queue: A.queueLength, stored: localStorage.getItem('brick-flight-analytics-off-v1'), on: localStorage.getItem('brick-flight-analytics-on-v1'), cookies: document.cookie }; })()`);
  check('отключение: события не ставятся в очередь, opt-in снят', offInfo.pref === false && offInfo.enabled === false && offInfo.queue === 0 && offInfo.stored === '1' && offInfo.on === null, offInfo);
  check('отключение очищает собственные cookie аналитики', !offInfo.cookies.includes('kirpich_player_id') && !offInfo.cookies.includes('kirpich_first_seen'), offInfo.cookies);
  await sleepMs(1200);
  const afterOff = await stats();
  check('отключение: на сервер ничего не ушло', afterOff.counts.events === 9 && !afterOff.events.some((e) => e.props && (e.props.score === 999 || e.props.sentinel === 'while-off')), afterOff.counts);

  const onInfo = await browser.eval(`(async () => { const A = window.KirpichAnalytics; A.setEnabled(true); A.track('analytics_enabled', {}); await A.flush(); return { pref: A.preference, enabled: A.enabled, off: localStorage.getItem('brick-flight-analytics-off-v1'), on: localStorage.getItem('brick-flight-analytics-on-v1'), queue: A.queueLength }; })()`);
  check('включение обратно снимает запрет и сохраняет opt-in', onInfo.pref === true && onInfo.enabled === true && onInfo.off === null && onInfo.on === '1', onInfo);
  const afterOn = await waitUntil(async () => {
    const s = await stats();
    return s.events.some((e) => e.name === 'analytics_enabled') ? s : null;
  }, 10000, 'analytics_enabled delivered');
  check('после включения события снова приходят', afterOn.counts.events === 10, afterOn.counts);

  // 8. Архив на диске.
  const archiveLines = readFileSync(join(archiveDir, 'events.jsonl'), 'utf8').trim().split('\n');
  check('events.jsonl хранит все события', archiveLines.length === 10 && archiveLines.every((l) => { try { JSON.parse(l); return true; } catch { return false; } }), archiveLines.length);

  // 9. Выгрузки для Excel и JSON.
  const csvRes = await fetch(BASE + '/api/export.csv');
  const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
  const csvHasBom = csvBytes[0] === 0xEF && csvBytes[1] === 0xBB && csvBytes[2] === 0xBF;
  const csv = new TextDecoder('utf-8').decode(csvBytes);
  const csvLines = csv.trim().split(/\r?\n/);
  check('CSV отдаётся как файл', csvRes.ok && /attachment; filename="kirpich-events\.csv"/.test(csvRes.headers.get('content-disposition') || ''), csvRes.headers.get('content-disposition'));
  check('CSV: BOM, заголовок и 10 строк данных', csvHasBom && csvLines.length === 11 && csvLines[0].includes('time_iso;time_ms;player;session;event;score;best;cause') && csvLines[0].includes('os;browser;shell;language;locale;device_kind') && csvLines[0].includes('first_seen_at;game_version;props_json'), { lines: csvLines.length, hasBom: csvHasBom, header: csvLines[0] });
  check('CSV: русский текст и данные не потерялись', csv.includes('Кирпич-стажёр') && csv.includes(';game_over;3;') && csv.includes('p-aaaaaaaaaaaaaaaa') && csv.includes('p-'));
  check('CSV не содержит IP, гео и legacy-колонок', !csv.includes('ip_masked') && !csv.includes('ip_public') && !csv.includes('198.51.100.77') && !csv.includes('TestCity') && !csv.includes('OldAgent/1.0'));
  const jsonRes = await fetch(BASE + '/api/export.json');
  const exported = await jsonRes.json();
  check('JSON-выгрузка содержит 10 событий', jsonRes.ok && Array.isArray(exported.events) && exported.events.length === 10, exported.events && exported.events.length);

  // 10. Дашборд в настоящем браузере.
  await browser.goto(BASE + '/', "document.getElementById('status') && document.getElementById('status').dataset.state === 'live'");
  await browser.waitFor("document.querySelectorAll('#kpis .kpi').length === 8 && document.querySelectorAll('#attemptsWrap tbody tr').length === 3 && document.querySelectorAll('#playersWrap tbody tr').length === 2", 8000);
  const ui = await browser.eval(`(() => { const t = document.body.innerText; const first = document.querySelector('#playersWrap tbody tr'); const ft = first ? first.innerText : ''; return { status: document.getElementById('status').dataset.state, kpis: Array.from(document.querySelectorAll('.kpi')).map((k) => k.innerText.replace(/\\s+/g, ' ').trim()), players: document.querySelectorAll('#playersWrap tbody tr').length, attempts: document.querySelectorAll('#attemptsWrap tbody tr').length, eventRows: document.querySelectorAll('#eventsWrap tbody tr').length, emptyHidden: document.getElementById('emptyCallout').classList.contains('is-hidden'), hasRank: t.includes('Кирпич-стажёр'), hasCause: t.includes('Дом') && t.includes('Голубь') && t.includes('Упал на землю'), hasDevice: ft.includes('Windows') && ft.includes('Chrome') && !!first && first.querySelectorAll('svg.ico').length >= 2 && first.querySelectorAll('.icon-chip').length >= 2, hasNet: /\\b\\d{1,3}(\\.\\d{1,3}){3}\\b/.test(ft), hasLegacyHeaders: t.includes('Сеть и местоположение') || t.includes('Сеть и IP') || t.includes('Cookie игры'), hasBtn: !!first && !!first.querySelector('[data-player]'), errBannerHidden: document.getElementById('errorBanner').classList.contains('is-hidden') }; })()`);
  check('дашборд: статус live и 8 KPI-карточек', ui.status === 'live' && ui.kpis.length === 8 && ui.errBannerHidden, ui.kpis);
  check('дашборд: два игрока и три попытки', ui.players === 2 && ui.attempts === 3, { players: ui.players, attempts: ui.attempts });
  check('дашборд: показаны устройство, язык, причины падений и звание; сети/IP и старых колонок нет', ui.hasDevice && !ui.hasNet && !ui.hasLegacyHeaders && ui.hasCause && ui.hasRank && ui.hasBtn && ui.emptyHidden, { device: ui.hasDevice, net: ui.hasNet, legacy: ui.hasLegacyHeaders, causes: ui.hasCause, rank: ui.hasRank, btn: ui.hasBtn });
  check('дашборд: все 10 событий в журнале', ui.eventRows === 10, ui.eventRows);
  await browser.shot(join(shotsDir, 'analytics-dashboard.png'));
  check('дашборд: нет ошибок JavaScript', browser.errors.length === 0, browser.errors);

  // 11. Настоящая страница игры в headless-браузере не должна отправлять события в реальную тему.
  await browser.goto(GAME_URL);
  await sleepMs(400);
  const realPage = await browser.eval(`(() => { const A = window.KirpichAnalytics; return { exists: !!A, enabled: A.enabled, pref: A.preference, queue: A.queueLength, label: document.getElementById('privacyText').textContent, btn: document.getElementById('btnAnalytics').textContent }; })()`);
  check('в игре статистика по умолчанию выключена (opt-in), очередь пуста', realPage.exists && realPage.enabled === false && realPage.pref === false && realPage.queue === 0, realPage);
  check('в меню честная подпись «выключена» и кнопка «включить»', realPage.label.includes('выключена') && realPage.btn === 'включить', realPage);
  const toggledOn = await browser.eval(`(() => { document.getElementById('btnAnalytics').click(); const A = window.KirpichAnalytics; return { pref: A.preference, enabled: A.enabled, state: window.__brickGame.state, label: document.getElementById('privacyText').textContent, btn: document.getElementById('btnAnalytics').textContent }; })()`);
  check('кнопка «включить» даёт явное согласие и не запускает игру', toggledOn.pref === true && toggledOn.state === 'menu' && toggledOn.label.includes('Статистика включена') && toggledOn.btn === 'отключить', toggledOn);
  const toggledOff = await browser.eval(`(() => { document.getElementById('btnAnalytics').click(); const A = window.KirpichAnalytics; return { pref: A.preference, enabled: A.enabled, state: window.__brickGame.state, label: document.getElementById('privacyText').textContent, btn: document.getElementById('btnAnalytics').textContent }; })()`);
  check('кнопка «отключить» возвращает статистику в выключенное состояние', toggledOff.pref === false && toggledOff.enabled === false && toggledOff.state === 'menu' && toggledOff.label.includes('выключена') && toggledOff.btn === 'включить', toggledOff);
  await sleepMs(500);
  check('страница игры ничего не добавила в архив', (await stats()).counts.events === 10);

  // 12. Telegram-транспорт: подменяем fetch заглушкой и проверяем адрес, chat_id и текст сообщений.
  const tgCfg = { enabled: true, transport: 'telegram', telegramBotToken: '123456789:AA_test_token_for_browser_check', telegramChatId: '-100777', gameVersion: '1.0-test', flushIntervalMs: 300, batchSize: 5, maxQueue: 400, allowAutomation: true };
  writeFileSync(tgPageFile, [
    '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>analytics telegram test</title></head><body>',
    '<script>',
    'window.__sent = [];',
    'try { localStorage.clear(); } catch (e) {}',
    'try { localStorage.setItem("brick-flight-analytics-on-v1", "1"); } catch (e) {}',
    'window.fetch = function (url, init) {',
    '  if (String(url).indexOf("ipwho.is") >= 0) return Promise.resolve(new Response(JSON.stringify({ ip: "203.0.113.45", success: true, type: "IPv4", country: "Тестовая Страна", country_code: "TS", region: "Тестовая область", city: "Тестовый Город", connection: { asn: 12345, isp: "Test Provider", org: "Test Org" } }), { status: 200, headers: { "Content-Type": "application/json" } }));',
    '  var body = init && init.body;',
    '  window.__sent.push({ url: String(url), method: init && init.method, body: body instanceof URLSearchParams ? body.toString() : String(body) });',
    '  return Promise.resolve(new Response(JSON.stringify({ ok: true, result: { message_id: window.__sent.length } }), { status: 200, headers: { "Content-Type": "application/json" } }));',
    '};',
    'window.KIRPICH_ANALYTICS_CONFIG = ' + JSON.stringify(tgCfg) + ';',
    '</script>',
    '<script src="' + analyticsUrl + '"></script>',
    '<script>window.__tgReady = true;</script>',
    '</body></html>'
  ].join('\n'), 'utf8');
  await browser.goto(PAGE_BASE + '/telegram.html', 'window.__tgReady === true');
  await sleepMs(550);
  const tg = await browser.eval(`(async () => {
    const A = window.KirpichAnalytics;
    A.track('game_start', { attempt: 1, best: 0, restart: false });
    A.track('game_over', { score: 12, cause: 'pigeon', rank: 'Кирпич-ас', newRecord: true, best: 12, attempt: 1, flaps: 18, firstFlapMs: 310, pauses: 1, durationMs: 5100, speed: 210, crackLevel: 2 });
    A.track('session_end', { attempts: 1, best: 12, sessionMaxScore: 12, playMs: 9000, state: 'gameover' });
    await A.flush();
    return { transport: A.transport, configured: A.configured, queue: A.queueLength, sent: window.__sent.map((x) => ({ url: x.url, method: x.method, chat: new URLSearchParams(x.body).get('chat_id'), text: new URLSearchParams(x.body).get('text') })) };
  })()`);
  check('Telegram: запросы идут на api.telegram.org/bot<токен>/sendMessage с нужным chat_id', tg.transport === 'telegram' && tg.configured === true && tg.queue === 0 && tg.sent.length === 2 && tg.sent.every((s) => s.url === 'https://api.telegram.org/bot123456789:AA_test_token_for_browser_check/sendMessage' && s.method === 'POST' && s.chat === '-100777'), { transport: tg.transport, sent: tg.sent.length, queue: tg.queue });
  const tgText = tg.sent.map((s) => s.text || '').join('\n---\n');
  check('Telegram: запуск игры больше не содержит IP, геолокацию, провайдера и экран', tgText.includes('🚀 ЗАПУСК ИГРЫ') && !tgText.includes('IP-адрес') && !tgText.includes('203.0.113.45') && !tgText.includes('Test Provider') && !tgText.includes('Экран') && !tgText.includes('ядер'), tg.sent[0] && tg.sent[0].text);
  check('Telegram: в профиле остались ОС, браузер и язык', tgText.includes('Windows 10/11') && tgText.includes('Chrome') && tgText.includes('🌐 ') && /(?:^|\n)🌐 .+\S/.test(tgText), tg.sent[0] && tg.sent[0].text);
  check('Telegram: финал попытки содержит счёт, звание, причину, время и рекорд', tgText.includes('12 очк.') && tgText.includes('Кирпич-ас') && tgText.includes('голубь') && tgText.includes('НОВЫЙ РЕКОРД') && tgText.includes('5.1 с') && tgText.includes('взмахов: 18'), tgText);
  check('Telegram: приходят только выбранные события (финал и конец сеанса), без шумных пауз и стартов', tgText.includes('Закрыл игру') && tgText.includes('лучший счёт: 12') && !tgText.includes('Начал попытку') && !tgText.includes('Пауза'));

  // 13. Сервер переживает перезапуск: события читаются из events.jsonl.
  server.kill();
  await sleepMs(900);
  server = startServer('restart');
  const afterRestart = await waitUntil(async () => { const r = await fetch(BASE + '/api/stats'); if (!r.ok) return null; const s = await r.json(); return s.counts.events === 10 ? s : null; }, 10000, 'server restart load archive');
  check('после перезапуска сервера все 10 событий на месте', afterRestart.counts.events === 10);
} catch (e) {
  console.error('TEST ABORTED:', e && e.stack ? e.stack : e);
  failures++;
} finally {
  if (browser) { try { await browser.close(); } catch { /* ignore */ } }
  if (pageServer) { try { pageServer.close(); } catch { /* ignore */ } }
  try { server.kill(); } catch { /* ignore */ }
  await sleepMs(300);
  try { rmSync(pageFile, { force: true }); } catch { /* ignore */ }
  try { rmSync(tgPageFile, { force: true }); } catch { /* ignore */ }
  try { rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); } catch { /* ignore */ }
}

if (failures) {
  console.log(`\n${failures} CHECK(S) FAILED`);
  process.exit(1);
}
console.log('\nALL ANALYTICS CHECKS PASSED');
