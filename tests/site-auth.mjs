// Проверка входа на сайт аналитики по паролю и «Запомнить меня» (HttpOnly-cookie).
// Запуск: node tests/site-auth.mjs   (нужен Chrome; порты 8811/8812)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, sleep } from './cdp.mjs';

const PORT = 8811, PUBLIC_PORT = 8812, BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = 'kp-test-secret-123', KEY = 'k-test-ingest';
const dataDir = mkdtempSync(join(tmpdir(), 'kirpich-auth-'));
const server = spawn(process.execPath, ['analytics/server.mjs', '--port', String(PORT), '--public-port', String(PUBLIC_PORT), '--data', dataDir, '--key', KEY, '--admin-key', ADMIN], { cwd: process.cwd(), stdio: 'ignore', windowsHide: true });
let failures = 0;
const check = (name, cond, extra) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + JSON.stringify(extra)}`); if (!cond) failures++; };
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
let browser;
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch (e) { /* starting */ } await sleepMs(150); }

  // Программная проверка API и атрибутов cookie.
  const html = await (await fetch(BASE + '/')).text();
  check('HTML отдаётся публично и содержит форму входа с «Запомнить меня»', html.includes('id="loginGate"') && html.includes('id="loginRemember"'));
  check('GET /api/stats без пароля -> 401', (await fetch(BASE + '/api/stats')).status === 401);
  check('GET /api/stats с неверным Bearer -> 401', (await fetch(BASE + '/api/stats', { headers: { Authorization: 'Bearer wrong' } })).status === 401);
  check('GET /api/stats с верным Bearer -> 200 (для скриптов)', (await fetch(BASE + '/api/stats', { headers: { Authorization: 'Bearer ' + ADMIN } })).status === 200);
  check('экспорт без входа -> 401', (await fetch(BASE + '/api/export.csv')).status === 401 && (await fetch(BASE + '/api/export.json')).status === 401);

  const wrong = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'nope', remember: true }) });
  check('POST /api/login с неверным паролем -> 401 и без cookie', wrong.status === 401 && !wrong.headers.get('set-cookie'));
  const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ADMIN, remember: true }) });
  const setCookie = login.headers.get('set-cookie') || '';
  check('POST /api/login с верным паролем -> 200 и cookie', login.status === 200 && setCookie.startsWith('kirpich_session='));
  check('cookie: HttpOnly, SameSite=Lax, Max-Age=30 дней, Path=/', /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie) && /Max-Age=2592000/.test(setCookie) && /Path=\//.test(setCookie), setCookie.replace(/kirpich_session=[^;]+/, 'kirpich_session=<...>'));
  const cookiePair = setCookie.split(';')[0];
  const statsViaCookie = await fetch(BASE + '/api/stats', { headers: { Cookie: cookiePair } });
  check('GET /api/stats с одной лишь cookie -> 200 без пароля в заголовке', statsViaCookie.status === 200 && (await statsViaCookie.json()).counts.events === 0);
  const forged = cookiePair.replace(/\.[^.]+$/, '.deadbeef');
  check('подделанная подпись cookie не пускает', (await fetch(BASE + '/api/stats', { headers: { Cookie: forged } })).status === 401);
  const sessionCookieLogin = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ADMIN, remember: false }) });
  const sc2 = sessionCookieLogin.headers.get('set-cookie') || '';
  check('без «Запомнить меня» cookie сессионная (без Max-Age)', sessionCookieLogin.status === 200 && /HttpOnly/i.test(sc2) && !/Max-Age/i.test(sc2), sc2.replace(/kirpich_session=[^;]+/, 'kirpich_session=<...>'));
  const logout = await fetch(BASE + '/api/logout', { method: 'POST', headers: { Cookie: cookiePair } });
  check('POST /api/logout очищает cookie (Max-Age=0)', logout.status === 200 && /Max-Age=0/.test(logout.headers.get('set-cookie') || ''));
  check('после выхода старый токен cookie отозван сервером', (await fetch(BASE + '/api/stats', { headers: { Cookie: cookiePair } })).status === 401);

  // Событие с ключом приёма по-прежнему принимается без входа администратора.
  const env = { app: 'kirpich', v: 1, game: '1.0', install: 'p-authcheck12345678', sentAt: Date.now(), events: [{ id: 'e-authcheck-1', name: 'app_open', ts: Date.now(), session: 's-authcheck001', props: { os: 'Windows 10/11', browser: 'WebView2 · Edge 159', screen: '1920×1080', language: 'ru-RU', timezone: 'Europe/Kiev', newInstall: true, cores: 8, net: { ip: '203.0.113.45', ipType: 'IPv4', country: 'Украина', city: 'Глухов', region: 'Сумская область', isp: 'Test ISP' } } }] };
  const post = await fetch(BASE + '/collect?k=' + KEY, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8', Origin: 'https://kirpich.local' }, body: JSON.stringify(env) });
  check('POST /collect с ключом работает без входа администратора и с CORS только для своего origin', post.status === 200 && post.headers.get('access-control-allow-origin') === 'https://kirpich.local', { status: post.status, cors: post.headers.get('access-control-allow-origin') });
  check('POST /collect без ключа -> 403', (await fetch(BASE + '/collect', { method: 'POST', body: JSON.stringify(env) })).status === 403);
  const authStats = await (await fetch(BASE + '/api/stats', { headers: { Authorization: 'Bearer ' + ADMIN } })).json();
  const legacyEvent = authStats.events.find((e) => e.id === 'e-authcheck-1');
  check('старый клиент с IP/гео/экраном не проносит их в архив', legacyEvent && !('net' in legacyEvent) &&
    ['net', 'userAgent', 'screen', 'timezone', 'gpu', 'cores'].every((k) => legacyEvent.props[k] === undefined) &&
    !JSON.stringify(authStats.events).includes('203.0.113.45') && !JSON.stringify(authStats.events).includes('Глухов'),
    legacyEvent && Object.keys(legacyEvent.props || {}));

  // Браузер: вход, сохранение cookie после перезагрузки, HttpOnly, выход.
  browser = await launch({ width: 1440, height: 1000, dpr: 1, port: 9351 });
  await browser.goto(BASE + '/', "document.getElementById('status').dataset.state === 'wait' && !document.getElementById('loginGate').classList.contains('is-hidden')");
  let ui = await browser.eval(`({ gate: !document.getElementById('loginGate').classList.contains('is-hidden'), remember: document.getElementById('loginRemember').checked, cookie: document.cookie })`);
  check('браузер: экран входа, галочка «Запомнить меня» по умолчанию выключена, HttpOnly-cookie не видна из JS', ui.gate === true && ui.remember === false && !ui.cookie.includes('kirpich_session'), ui);
  await browser.eval(`(() => { document.getElementById('loginKey').value = 'wrong-pass'; document.getElementById('loginForm').requestSubmit(); return true; })()`);
  await sleepMs(700);
  ui = await browser.eval(`({ gate: !document.getElementById('loginGate').classList.contains('is-hidden'), error: document.getElementById('loginError').textContent })`);
  check('браузер: неверный пароль — остаёмся на экране входа с сообщением', ui.gate === true && ui.error.includes('Неверный пароль'), ui);
  await browser.eval(`(() => { document.getElementById('loginKey').value = ${JSON.stringify(ADMIN)}; document.getElementById('loginForm').requestSubmit(); return true; })()`);
  await browser.waitFor("document.getElementById('loginGate').classList.contains('is-hidden') && document.querySelectorAll('#playersWrap tbody tr').length === 1 && document.querySelectorAll('#kpis .kpi').length === 8 && !document.getElementById('logoutBtn').classList.contains('is-hidden')", 8000);
  ui = await browser.eval(`({ cookie: document.cookie, status: document.getElementById('statusTitle').textContent, logoutVisible: !document.getElementById('logoutBtn').classList.contains('is-hidden'), text: document.body.innerText })`);
  check('браузер: после входа открыт дашборд, видна кнопка «Выйти»', ui.status === 'Приём событий активен' && ui.logoutVisible === true, { status: ui.status, logout: ui.logoutVisible });
  check('браузер: обезличенное устройство на месте, IP/гео и старых колонок нет, cookie недоступна скриптам', ui.text.includes('Windows 10/11') && !ui.text.includes('203.0.113.45') && !ui.text.includes('Глухов') && !ui.text.includes('Сеть и местоположение') && !ui.cookie.includes('kirpich_session'));

  // Перезагрузка страницы: вход сохраняется за счёт cookie.
  await browser.goto(BASE + '/', "document.getElementById('status').dataset.state === 'live' && document.getElementById('loginGate').classList.contains('is-hidden')");
  await browser.waitFor("document.querySelectorAll('#playersWrap tbody tr').length === 1", 5000);
  check('после перезагрузки страницы вход сохранился (cookie работает)', (await browser.eval("document.getElementById('loginGate').classList.contains('is-hidden')")) === true);

  // Выход: cookie очищается, после перезагрузки снова просит пароль.
  await browser.eval(`(() => { document.getElementById('logoutBtn').click(); return true; })()`);
  await browser.waitFor("!document.getElementById('loginGate').classList.contains('is-hidden')", 5000);
  check('кнопка «Выйти» показывает экран входа', true);
  await browser.goto(BASE + '/', "document.getElementById('status').dataset.state === 'wait' && !document.getElementById('loginGate').classList.contains('is-hidden')");
  check('после выхода и перезагрузки снова требуется пароль', (await browser.eval("!document.getElementById('loginGate').classList.contains('is-hidden')")) === true);
  check('нет ошибок JS', browser.errors.length === 0, browser.errors);
} catch (e) { console.error('ABORTED', e); failures++; }
finally {
  if (browser) { try { await browser.close(); } catch (e) { /* ignore */ } }
  try { server.kill(); } catch (e) { /* ignore */ }
  await sleepMs(300);
  try { rmSync(dataDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }); } catch (e) { /* ignore */ }
}
if (failures) { console.log(failures + ' CHECK(S) FAILED'); process.exit(1); }
console.log('ALL SITE AUTH CHECKS PASSED');
