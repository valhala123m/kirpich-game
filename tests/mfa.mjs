// TOTP MFA для админки: API, отказ от Bearer с паролем, replay-защита и вход в браузере.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateTotpSecret, totpCode, totpForCounter } from '../analytics/totp.mjs';
import { launch, sleep } from './cdp.mjs';

const ADMIN = 'kp-mfa-secret-123';
const KEY = 'k-mfa-ingest';
const API_TOKEN = 'api-mfa-token-abc';
const SECRET = generateTotpSecret(20);
let failures = 0;
function check(name, ok, extra) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!ok) failures++;
}
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    await sleepMs(150);
  }
  throw new Error('timeout: ' + label);
}
function startServer(port, publicPort, dataDir, extraEnv = {}) {
  return spawn(process.execPath, ['analytics/server.mjs', '--port', String(port), '--public-port', String(publicPort), '--data', dataDir, '--key', KEY, '--admin-key', ADMIN], {
    cwd: process.cwd(),
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, ...extraEnv }
  });
}
async function waitHealth(base) {
  await waitFor(async () => (await fetch(base + '/api/health')).ok, 12000, 'server health');
}

const root = mkdtempSync(join(tmpdir(), 'kirpich-mfa-'));
const data1 = join(root, 'data1');
const data2 = join(root, 'data2');
const P1 = 8821, PP1 = 8822, P2 = 8823, PP2 = 8824;
const BASE1 = `http://127.0.0.1:${P1}`;
const BASE2 = `http://127.0.0.1:${P2}`;
let server1 = null, server2 = null, browser = null;

try {
  check('RFC 6238 test vector для TOTP', totpForCounter('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1, 8) === '94287082');

  // ---------- API-фаза ----------
  server1 = startServer(P1, PP1, data1, { ADMIN_TOTP_SECRET: SECRET, ADMIN_API_TOKEN: API_TOKEN });
  await waitHealth(BASE1);
  const session = await (await fetch(BASE1 + '/api/session')).json();
  check('/api/session сообщает о включённом TOTP', session.authRequired === true && session.totpRequired === true && session.authenticated === false, session);

  const bearerAdmin = await fetch(BASE1 + '/api/stats', { headers: { Authorization: 'Bearer ' + ADMIN } });
  check('при включённом MFA Bearer с ADMIN_KEY больше не пускает', bearerAdmin.status === 401);
  const bearerApi = await fetch(BASE1 + '/api/stats', { headers: { Authorization: 'Bearer ' + API_TOKEN } });
  check('отдельный ADMIN_API_TOKEN пускает скрипты', bearerApi.status === 200);

  const noCode = await fetch(BASE1 + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ADMIN, remember: false }) });
  check('вход без кода TOTP отклоняется', noCode.status === 401 && !noCode.headers.get('set-cookie') && !(await noCode.json()).ok, noCode.status);
  const wrongCode = await fetch(BASE1 + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ADMIN, code: '000000', remember: false }) });
  check('неверный код TOTP отклоняется', wrongCode.status === 401 && !wrongCode.headers.get('set-cookie'));

  let fresh = null;
  let login = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    fresh = totpCode(SECRET);
    login = await fetch(BASE1 + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ADMIN, code: fresh.code, remember: true }) });
    if (login.status === 200) break;
    await sleepMs(400); // могли попасть на границу 30-секундного окна
  }
  const setCookie = login.headers.get('set-cookie') || '';
  check('вход с паролем и верным TOTP успешен', login.status === 200 && /kirpich_session=/.test(setCookie) && (await login.json()).totpRequired === true, { status: login.status });
  const cookiePair = setCookie.split(';')[0];
  const stats = await fetch(BASE1 + '/api/stats', { headers: { Cookie: cookiePair } });
  check('сессия после TOTP открывает /api/stats', stats.status === 200);

  const replay = await fetch(BASE1 + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ADMIN, code: fresh.code, remember: false }) });
  check('повтор уже использованного кода TOTP отклоняется', replay.status === 401 && !replay.headers.get('set-cookie'));

  const nextCounter = fresh.counter + 1;
  const nextCode = totpForCounter(SECRET, nextCounter);
  const loginNext = await fetch(BASE1 + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: ADMIN, code: nextCode, remember: false }) });
  check('следующий временной шаг TOTP принимается', loginNext.status === 200, { status: loginNext.status, nextCounter });
  const savedStep = JSON.parse(readFileSync(join(data1, 'totp-last-step.json'), 'utf8'));
  check('использованный шаг TOTP сохраняется на диск', savedStep.counter === nextCounter, savedStep);

  // ---------- Браузерная фаза на отдельном сервере ----------
  server2 = startServer(P2, PP2, data2, { ADMIN_TOTP_SECRET: SECRET });
  await waitHealth(BASE2);
  browser = await launch({ width: 1280, height: 1000, dpr: 1, port: 9353 });
  await browser.goto(BASE2 + '/', "document.getElementById('loginGate') && !document.getElementById('loginGate').classList.contains('is-hidden')");
  await browser.waitFor("!document.getElementById('totpRow').classList.contains('is-hidden') && document.getElementById('loginTotp').required", 5000);
  let ui = await browser.eval("({ gate: !document.getElementById('loginGate').classList.contains('is-hidden'), totpVisible: !document.getElementById('totpRow').classList.contains('is-hidden'), totpRequired: document.getElementById('loginTotp').required, remember: document.getElementById('loginRemember').checked })");
  check('браузер: при включённом TOTP поле кода показано и обязательно', ui.gate && ui.totpVisible && ui.totpRequired && ui.remember === false, ui);

  async function submitBrowserLogin() {
    const { code } = totpCode(SECRET);
    await browser.eval(`(() => {
      const pw = document.getElementById('loginKey');
      const totp = document.getElementById('loginTotp');
      pw.value = ${JSON.stringify(ADMIN)};
      totp.value = ${JSON.stringify(code)};
      document.getElementById('loginForm').requestSubmit();
      return true;
    })()`);
    for (let i = 0; i < 20; i++) {
      await sleepMs(250);
      const s = await browser.eval("({ logged: document.getElementById('loginGate').classList.contains('is-hidden'), kpis: document.querySelectorAll('#kpis .kpi').length })");
      if (s.logged && s.kpis === 8) return true;
    }
    return false;
  }
  let logged = await submitBrowserLogin();
  if (!logged) logged = await submitBrowserLogin();
  check('браузер: вход с паролем и TOTP открывает дашборд', logged);
  check('браузер: нет ошибок JavaScript', browser.errors.length === 0, browser.errors);

  console.log(failures === 0 ? '\nMFA CHECKS PASSED' : `\n${failures} MFA CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('MFA TEST ABORTED:', e);
  console.error('page errors:', JSON.stringify(browser && browser.errors));
  process.exitCode = 2;
} finally {
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  try { if (server1) server1.kill(); } catch { /* ignore */ }
  try { if (server2) server2.kill(); } catch { /* ignore */ }
  await sleepMs(200);
  try { rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
}
