#!/usr/bin/env node
/* ============================================================
   Приёмник и дашборд аналитики игры «Кирпич, который научился летать».

   Как работает:
   1. Игра отправляет события POST-запросом на /collect (см. analytics-config.js).
   2. Этот скрипт принимает их, складывает в analytics/data/events.jsonl
      и показывает дашборд на http://127.0.0.1:8787.
   3. Чтобы принимать события с других компьютеров через интернет, запустите
      `node analytics/start.mjs`: он поднимет туннель Cloudflare на отдельный
      публичный порт (только /collect), пропишет адрес в конфиг и пересоберёт exe.
   4. Публичная браузерная версия игры отдаётся на /play/ из папки game
      (по умолчанию analytics/game рядом со скриптом, локально — корень проекта).

   Запуск вручную:
     node analytics/server.mjs
     node analytics/server.mjs --port 8787 --public-port 8788 --data <папка> --key <ключ>
   Зависимостей нет, нужен только Node.js 22+.
   ============================================================ */
import http from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyTotp, normalizeBase32 } from './totp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { out.help = true; continue; }
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { out[key] = next; i++; } else out[key] = 'true';
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(`Кирпич · приёмник аналитики

  node analytics/server.mjs [опции]

  --port <число>         порт дашборда и локального приёма (по умолчанию 8787)
  --public-port <число>  отдельный порт только для /collect, его открывает туннель (по умолчанию port+1)
  --host <адрес>         адрес прослушивания (по умолчанию 127.0.0.1)
  --data <папка>         где хранить events.jsonl (по умолчанию analytics/data)
  --game-dir <папка>     откуда отдавать браузерную игру по адресу /play/
                         (по умолчанию analytics/game рядом со скриптом, иначе корень проекта)
  --key <строка>         секрет для POST /collect?k=... (по умолчанию из analytics-config.js)
  --admin-key <строка>   пароль администратора для дашборда и выгрузок (или ADMIN_KEY)

  Дашборд: http://127.0.0.1:<port>
  Переменные окружения PORT, PUBLIC_PORT, HOST, DATA_DIR, INGEST_KEY, ADMIN_KEY
  используются для продакшена; аргументы командной строки важнее окружения.`);
  process.exit(0);
}

function loadGameConfig() {
  const p = join(ROOT, 'analytics-config.js');
  if (!existsSync(p)) return {};
  try {
    const src = readFileSync(p, 'utf8');
    const a = src.indexOf('{');
    const b = src.lastIndexOf('}');
    if (a < 0 || b <= a) return {};
    return JSON.parse(src.slice(a, b + 1));
  } catch (e) {
    console.warn('[!] Не удалось прочитать analytics-config.js: ' + e.message);
    return {};
  }
}

const gameCfg = loadGameConfig();
const port = Number(args.port || process.env.PORT || 8787);
const publicPort = Number(args['public-port'] || args.publicPort || process.env.PUBLIC_PORT || (port + 1));
const host = String(args.host || process.env.HOST || '127.0.0.1');
const dataDir = resolve(args.data || process.env.DATA_DIR || join(HERE, 'data'));
const eventsFile = join(dataDir, 'events.jsonl');
const dashboardFile = join(HERE, 'dashboard.html');
const iconsFile = join(HERE, 'icons.js');
const packagedGameDir = join(HERE, 'game');
const gameDir = resolve(args['game-dir'] || process.env.GAME_DIR || (existsSync(join(packagedGameDir, 'index.html')) ? packagedGameDir : ROOT));
const ingestKey = args.key !== undefined ? String(args.key) : String(process.env.INGEST_KEY || gameCfg.ingestKey || '');
const adminKey = args['admin-key'] !== undefined ? String(args['admin-key']) : String(process.env.ADMIN_KEY || '');
const apiToken = String(process.env.ADMIN_API_TOKEN || '');
const totpSecretRaw = String(process.env.ADMIN_TOTP_SECRET || '').trim();
let totpSecret = '';
if (totpSecretRaw) {
  try { totpSecret = normalizeBase32(totpSecretRaw); }
  catch (e) {
    console.error('Некорректный ADMIN_TOTP_SECRET: ' + e.message);
    process.exit(1);
  }
}
if (!ingestKey) {
  console.error('Не задан ключ приёма (--key или ingestKey в analytics-config.js).');
  process.exit(1);
}
if (publicPort === port) {
  console.error('Порт дашборда и публичный порт должны различаться.');
  process.exit(1);
}
mkdirSync(dataDir, { recursive: true });
const totpStateFile = join(dataDir, 'totp-last-step.json');
let lastTotpStep = 0;
(function loadTotpState() {
  if (!totpStateFile || !existsSync(totpStateFile)) return;
  try {
    const data = JSON.parse(readFileSync(totpStateFile, 'utf8'));
    if (data && Number.isInteger(data.counter) && data.counter > 0) lastTotpStep = data.counter;
  } catch (e) { /* повреждённое состояние: начинаем с нуля */ }
})();

/* ---------- Хранилище событий ---------- */
const events = new Map();
let duplicates = 0;
let skipped = 0;
let lastEventAt = 0;
let lastRequestAt = 0;
const startedAt = Date.now();

(function loadArchive() {
  if (!existsSync(eventsFile)) return;
  const lines = readFileSync(eventsFile, 'utf8').split('\n');
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const ev = JSON.parse(line);
      if (ev && typeof ev.id === 'string' && !events.has(ev.id)) {
        events.set(ev.id, ev);
        if (Number(ev.ts) > lastEventAt) lastEventAt = Number(ev.ts);
      }
    } catch (e) { /* битую строку пропускаем */ }
  }
})();

const SAFE_ID = /^[A-Za-z0-9_-]{4,80}$/;
const EVENT_NAME = /^[a-z][a-z0-9_]{1,40}$/;

// Старые клиенты (до 1.7.0) ещё могут присылать эти поля. Сервер обязан
// отбрасывать их на входе, чтобы IP/гео/fingerprint не попадали в архив даже
// при работе устаревшей копии игры.
const LEGACY_PII_FIELDS = new Set([
  'net', 'arch', 'platform', 'languages', 'timezone', 'timezoneOffsetMin',
  'screen', 'screenAvailable', 'pixelRatio', 'window', 'cores', 'memoryGb',
  'touch', 'online', 'userAgent', 'orientation', 'colorDepth', 'pixelDepth',
  'pointerCoarse', 'hover', 'gpu', 'connection', 'cookieEnabled', 'doNotTrack',
  'webdriver', 'cookies', 'webgpu', 'clientHints', 'battery', 'model',
  'osVersion', 'archHint', 'bitness', 'effectiveType', 'userAgentData',
  'platformVersion', 'fullVersionList', 'brands', 'maxTextureSize',
  'shadingLanguage', 'webgl', 'dimensions'
]);

function sanitizeProps(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  try {
    const raw = JSON.stringify(p);
    if (raw.length > 20000) return { _truncated: true };
    const clean = JSON.parse(raw);
    for (const key of LEGACY_PII_FIELDS) delete clean[key];
    return clean;
  } catch (e) { return {}; }
}

function shortId(install) {
  const s = String(install || '').replace(/^p-/, '');
  return '#' + s.slice(0, 8);
}

function describeEvent(name, props) {
  switch (name) {
    case 'app_open':
      return [props.os, props.browser, props.shell, props.language, props.locale, props.deviceKind].filter(Boolean).join(' · ') +
        (props.newInstall ? ' · НОВЫЙ ИГРОК' : '');
    case 'game_start':
      return `попытка №${props.attempt ?? '?'}${props.restart ? ' (restart)' : ''}`;
    case 'game_over':
      return `очки=${props.score ?? '?'}, причина=${props.cause ?? '?'}, взмахов=${props.flaps ?? '?'}, время=${props.durationMs != null ? (props.durationMs / 1000).toFixed(1) + ' с' : '?'}${props.newRecord ? ', НОВЫЙ РЕКОРД' : ''}`;
    case 'session_end':
      return `попыток=${props.attempts ?? 0}, лучший=${props.best ?? 0}, в игре=${props.playMs != null ? Math.round(props.playMs / 1000) + ' с' : '?'}`;
    default:
      // Не пишем значения неизвестных props в журнал: там может оказаться
      // что угодно, включая персональные данные от старого/чужого клиента.
      return Object.keys(props || {}).slice(0, 5).join(', ');
  }
}

/** Разбирает конверт {app:'kirpich', install, events:[...]} и сохраняет новые события. */
function ingestEnvelope(env) {
  if (!env || env.app !== 'kirpich' || !Array.isArray(env.events)) { skipped++; return { added: 0, duplicates: 0 }; }
  const install = SAFE_ID.test(String(env.install || '')) ? String(env.install) : 'unknown';
  const now = Date.now();
  let added = 0, dup = 0;

  for (const raw of env.events) {
    if (!raw || typeof raw !== 'object') { skipped++; continue; }
    if (typeof raw.id !== 'string' || !SAFE_ID.test(raw.id) || typeof raw.name !== 'string' || !EVENT_NAME.test(raw.name)) { skipped++; continue; }
    if (events.has(raw.id)) { duplicates++; dup++; continue; }
    let ts = Number(raw.ts);
    if (!Number.isFinite(ts) || ts < 946684800000 || ts > now + 24 * 3600 * 1000) ts = now;
    const record = {
      id: raw.id,
      name: raw.name,
      ts: Math.round(ts),
      install,
      session: typeof raw.session === 'string' && SAFE_ID.test(raw.session) ? raw.session : 'unknown',
      props: sanitizeProps(raw.props),
      game: typeof env.game === 'string' ? env.game.slice(0, 20) : '',
      schema: Number(env.v) || 0,
      receivedAt: now
    };
    events.set(record.id, record);
    appendFileSync(eventsFile, JSON.stringify(record) + '\n', 'utf8');
    added++;
    lastEventAt = Math.max(lastEventAt, now);
    if (record.name !== 'resume') console.log(`[${new Date().toLocaleTimeString('ru-RU')}] ${shortId(install)} ${record.name}: ${describeEvent(record.name, record.props)}`);
  }
  return { added, duplicates: dup };
}

/* ---------- HTTP ---------- */
// CORS нужен только для двух наших origin: сайта и WebView2-обёртки.
// Раньше здесь были '*' и Access-Control-Allow-Private-Network — убрано в 1.7.0.
const ALLOWED_ORIGINS = new Set([
  'https://kirpich.zakenl2valakas.xyz',
  'https://kirpich.local'
]);
function corsHeaders(req) {
  const origin = String((req && req.headers && req.headers.origin) || '');
  const h = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
  // Локальные http-страницы используются только тестами и локальной разработкой.
  const loopback = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
  if (ALLOWED_ORIGINS.has(origin) || loopback) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

// Заголовки безопасности. CSP игры допускает только собственные скрипты и стили;
// connect-src — свой сайт (и он же для WebView2-обёртки). Админ-дашборд пока
// использует встроенные script/style, поэтому для него 'unsafe-inline' разрешён
// только в его собственной CSP (вынесено в отдельную константу).
const GAME_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://kirpich.zakenl2valakas.xyz; font-src 'self'; media-src 'self'; worker-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const ADMIN_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; font-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const BASE_SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin'
};
function securityHeaders(csp) {
  return Object.assign({}, BASE_SECURITY_HEADERS, csp ? { 'Content-Security-Policy': csp } : {});
}

// Простой лимит на приёмник: не более 120 POST и 600 событий в минуту с IP.
// In-memory: защищает от случайного/скриптового флуда; для серьёзного трафика
// дополнительно нужен WAF/лимиты Cloudflare.
const COLLECT_LIMITS = new Map();
const COLLECT_WINDOW_MS = 60 * 1000;
const COLLECT_MAX_REQUESTS = 120;
const COLLECT_MAX_EVENTS = 600;
function collectQuota(req) {
  const ip = clientIp(req) || 'unknown';
  const now = Date.now();
  let rec = COLLECT_LIMITS.get(ip);
  if (!rec || now - rec.start > COLLECT_WINDOW_MS) {
    rec = { start: now, requests: 0, events: 0 };
    COLLECT_LIMITS.set(ip, rec);
    if (COLLECT_LIMITS.size > 5000) {
      for (const [k, v] of COLLECT_LIMITS) if (now - v.start > COLLECT_WINDOW_MS) COLLECT_LIMITS.delete(k);
    }
  }
  return rec;
}

function sendJson(res, code, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...securityHeaders("default-src 'none'; frame-ancestors 'none'"),
    'Content-Length': Buffer.byteLength(body)
  }, extraHeaders || {}));
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolveBody, reject) => {
    let size = 0, tooLarge = false;
    const chunks = [];
    req.on('data', (c) => {
      if (tooLarge) return;
      size += c.length;
      if (size > limit) { tooLarge = true; chunks.length = 0; return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) { const e = new Error('too large'); e.code = 'TOO_LARGE'; reject(e); return; }
      resolveBody(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

async function handleCollect(req, res, url) {
  lastRequestAt = Date.now();
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    res.end();
    return;
  }
  if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method not allowed' }, cors); return; }
  const quota = collectQuota(req);
  if (quota.requests >= COLLECT_MAX_REQUESTS) {
    sendJson(res, 429, { ok: false, error: 'rate_limited' }, Object.assign({ 'Retry-After': '60' }, cors));
    return;
  }
  quota.requests++;
  const given = String(url.searchParams.get('k') || '');
  if (given !== ingestKey) {
    // Не подсказываем, что именно не так.
    sendJson(res, 403, { ok: false, error: 'forbidden' }, cors);
    return;
  }
  let text;
  try { text = await readBody(req, 256 * 1024); }
  catch (e) {
    if (e && e.code === 'TOO_LARGE') { sendJson(res, 413, { ok: false, error: 'payload too large' }, cors); return; }
    sendJson(res, 400, { ok: false, error: 'bad request' }, cors);
    return;
  }
  let env;
  try { env = JSON.parse(text); }
  catch (e) { sendJson(res, 400, { ok: false, error: 'invalid json' }, cors); return; }
  if (!env || env.app !== 'kirpich' || !Array.isArray(env.events)) {
    sendJson(res, 400, { ok: false, error: 'unknown envelope' }, cors);
    return;
  }
  if (env.events.length > 50) { sendJson(res, 400, { ok: false, error: 'too many events in batch' }, cors); return; }
  if (quota.events + env.events.length > COLLECT_MAX_EVENTS) {
    sendJson(res, 429, { ok: false, error: 'rate_limited' }, Object.assign({ 'Retry-After': '60' }, cors));
    return;
  }
  quota.events += env.events.length;
  const result = ingestEnvelope(env);
  sendJson(res, 200, { ok: true, added: result.added, duplicates: result.duplicates }, cors);
}

/* Публичный обработчик: только приём событий. Дашборд и выгрузки сюда не попадают. */
const publicServer = http.createServer((req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/collect') { handleCollect(req, res, url).catch(() => { try { sendJson(res, 500, { ok: false }, corsHeaders(req)); } catch (e) { /* ignore */ } }); return; }
    sendJson(res, 404, { ok: false, error: 'not found' });
  } catch (e) {
    try { sendJson(res, 500, { ok: false }); } catch (err) { /* ignore */ }
  }
});

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s = typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Защита от интерпретации формул в Excel для строк, пришедших от клиента.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[";\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function buildCsv() {
  const cols = ['time_iso', 'time_ms', 'player', 'session', 'event', 'score', 'best', 'cause', 'rank', 'new_record', 'flaps', 'duration_ms', 'first_flap_ms', 'pauses', 'attempt', 'os', 'browser', 'shell', 'language', 'locale', 'device_kind', 'reduced_motion', 'mobile', 'new_install', 'install_source', 'first_seen_at', 'game_version', 'props_json'];
  const lines = [cols.join(';')];
  const sorted = Array.from(events.values()).sort((a, b) => a.ts - b.ts);
  for (const ev of sorted) {
    const p = ev.props || {};
    const pick = (k) => (p[k] === undefined || p[k] === null ? '' : p[k]);
    lines.push([
      new Date(ev.ts).toISOString(), ev.ts, ev.install, ev.session, ev.name,
      pick('score'), pick('best'), pick('cause'), pick('rank'), pick('newRecord'), pick('flaps'), pick('durationMs'), pick('firstFlapMs'), pick('pauses'), pick('attempt'),
      pick('os'), pick('browser'), pick('shell'), pick('language'), pick('locale'),
      pick('deviceKind'), pick('reducedMotion'), pick('mobile'), pick('newInstall'), pick('installSource'), pick('firstSeenAt'),
      ev.game || '', p
    ].map(csvCell).join(';'));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/* ---------- Доступ к дашборду (если задан ADMIN_KEY) ---------- */
const SESSION_COOKIE = 'kirpich_session';
const SESSION_TTL_SEC = 30 * 24 * 3600; // «Запомнить меня» — 30 дней

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  if (x.length !== y.length) return false;
  try { return timingSafeEqual(x, y); } catch (e) { return false; }
}

// Сессия 1.7.0: exp.sid.HMAC(exp:sid). Случайный sid не даёт двум сессиям
// совпадать, а список отозванных токенов переживает рестарт сервера.
function signSession(expSec, sid) {
  return createHmac('sha256', adminKey).update('kirpich-session-v2:' + expSec + ':' + sid).digest('hex');
}

function makeSessionToken(ttlSec) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sid = randomBytes(16).toString('hex');
  return exp.toString(36) + '.' + sid + '.' + signSession(exp, sid);
}

const revokedSessions = new Map(); // токен → время окончания действия (для вышедших из панели)
const revokedSessionsFile = join(dataDir, 'revoked-sessions.json');
(function loadRevokedSessions() {
  if (!existsSync(revokedSessionsFile)) return;
  try {
    const arr = JSON.parse(readFileSync(revokedSessionsFile, 'utf8'));
    if (!Array.isArray(arr)) return;
    const now = Date.now();
    for (const token of arr) {
      if (typeof token !== 'string') continue;
      const exp = parseInt(token.split('.')[0], 36);
      if (Number.isFinite(exp) && exp * 1000 > now) revokedSessions.set(token, exp * 1000);
    }
  } catch (e) { /* повреждённый список просто игнорируем */ }
})();

function persistRevokedSessions() {
  try { writeFileSync(revokedSessionsFile, JSON.stringify(Array.from(revokedSessions.keys())), 'utf8'); }
  catch (e) { console.warn('[!] Не удалось сохранить список отозванных сессий: ' + e.message); }
}

function revokeSessionToken(token) {
  if (!token) return;
  const exp = parseInt(token.split('.')[0], 36);
  if (!Number.isFinite(exp)) return;
  revokedSessions.set(token, exp * 1000);
  if (revokedSessions.size > 1000) {
    const now = Date.now();
    for (const [t, e] of revokedSessions) { if (e <= now) revokedSessions.delete(t); }
  }
  persistRevokedSessions();
}

function verifySessionToken(token) {
  if (!token || !adminKey) return false;
  if (revokedSessions.has(token)) return false;
  const parts = String(token).split('.');
  if (parts.length !== 3) return false;
  const [expPart, sid, sig] = parts;
  const exp = parseInt(expPart, 36);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000) || !/^[a-f0-9]{32}$/.test(sid)) return false;
  return safeEqual(sig, signSession(exp, sid));
}

function getCookie(req, name) {
  const raw = String(req.headers['cookie'] || '');
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { return part.slice(i + 1).trim(); }
    }
  }
  return '';
}

function isHttpsRequest(req) {
  return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' || !!req.headers['cf-ray'] || !!req.headers['cf-visitor'];
}

function sessionCookieHeader(req, value, maxAgeSec) {
  const parts = [SESSION_COOKIE + '=' + value, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (maxAgeSec !== null && maxAgeSec !== undefined) parts.push('Max-Age=' + maxAgeSec);
  if (isHttpsRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function isAdmin(req) {
  if (!adminKey) return true;
  if (verifySessionToken(getCookie(req, SESSION_COOKIE))) return true;
  const m = /^Bearer\s+(.+)$/i.exec(String(req.headers['authorization'] || ''));
  if (!m) return false;
  const token = m[1].trim();
  if (apiToken && safeEqual(token, apiToken)) return true;
  // Пока TOTP не включён, Bearer с ADMIN_KEY работает как раньше. После
  // включения MFA пароль администратора больше не принимается как API-токен:
  // для скриптов нужен отдельный ADMIN_API_TOKEN или сессия после TOTP.
  if (!totpSecret && safeEqual(token, adminKey)) return true;
  return false;
}

/* Простая защита от перебора пароля: 10 ошибок с одного IP → пауза 5 минут. */
const loginFailures = new Map();
function clientIp(req) {
  return String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown').split(',')[0].trim();
}
function loginBlockedFor(req) {
  const rec = loginFailures.get(clientIp(req));
  if (!rec || !rec.lockedUntil) return 0;
  if (rec.lockedUntil <= Date.now()) { loginFailures.delete(clientIp(req)); return 0; }
  return Math.ceil((rec.lockedUntil - Date.now()) / 1000);
}
function noteLoginFailure(req) {
  const ip = clientIp(req);
  const rec = loginFailures.get(ip) || { count: 0, lockedUntil: 0 };
  rec.count++;
  if (rec.count >= 10) { rec.lockedUntil = Date.now() + 5 * 60 * 1000; rec.count = 0; }
  loginFailures.set(ip, rec);
}

async function handleLogin(req, res) {
  let data;
  try { data = JSON.parse(await readBody(req, 8 * 1024)); }
  catch (e) { sendJson(res, 400, { ok: false, error: 'bad_request' }); return; }
  if (!adminKey) { sendJson(res, 200, { ok: true, authRequired: false }); return; }
  const wait = loginBlockedFor(req);
  if (wait > 0) { sendJson(res, 429, { ok: false, error: 'too_many_attempts', retryAfterSec: wait }); return; }
  const password = String((data && data.password) || '');
  const passwordOk = safeEqual(password, adminKey);
  let totpStep = null;
  let totpOk = !totpSecret;
  if (totpSecret) {
    const check = verifyTotp(totpSecret, data && data.code);
    // Повторно уже использованный код не принимаем (защита от replay).
    if (check.ok && check.counter > lastTotpStep) {
      totpOk = true;
      totpStep = check.counter;
    }
  }
  if (!passwordOk || !totpOk) {
    noteLoginFailure(req);
    sendJson(res, 401, { ok: false, error: 'invalid_credentials', totpRequired: !!totpSecret });
    return;
  }
  loginFailures.delete(clientIp(req));
  if (totpStep !== null) {
    lastTotpStep = totpStep;
    try { writeFileSync(totpStateFile, JSON.stringify({ counter: lastTotpStep }), { encoding: 'utf8', mode: 0o600 }); }
    catch (e) { console.warn('[!] Не удалось сохранить состояние TOTP: ' + e.message); }
  }
  const remember = !!(data && data.remember === true);
  const ttl = remember ? SESSION_TTL_SEC : 12 * 3600;
  const token = makeSessionToken(ttl);
  res.setHeader('Set-Cookie', sessionCookieHeader(req, token, remember ? ttl : null));
  sendJson(res, 200, { ok: true, remember, totpRequired: !!totpSecret });
}

// Публичная браузерная игра на /play/. Отдаём только перечисленные ниже файлы —
// никаких исходников сервера, конфигов, архива событий или обходов каталогов.
const GAME_FILES = {
  '': ['index.html', 'text/html; charset=utf-8'],
  'index.html': ['index.html', 'text/html; charset=utf-8'],
  'style.css': ['style.css', 'text/css; charset=utf-8'],
  'game.js': ['game.js', 'application/javascript; charset=utf-8'],
  'analytics.js': ['analytics.js', 'application/javascript; charset=utf-8'],
  'analytics-config.js': ['analytics-config.js', 'application/javascript; charset=utf-8']
};

// Публичные страницы политики и доступности. HTML самодостаточен: только
// встроенные стили, без скриптов; поэтому CSP разрешает только style-src.
const LEGAL_PAGES = {
  '/privacy/': 'privacy.html',
  '/accessibility/': 'accessibility.html'
};
const LEGAL_REDIRECTS = { '/privacy': '/privacy/', '/accessibility': '/accessibility/' };
const LEGAL_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const legalDir = existsSync(join(HERE, 'legal')) ? join(HERE, 'legal') : join(ROOT, 'legal');

function handleLegalPage(req, res, path) {
  if (Object.prototype.hasOwnProperty.call(LEGAL_REDIRECTS, path)) {
    res.writeHead(301, { ...securityHeaders(null), 'Location': LEGAL_REDIRECTS[path], 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : 'Страница переехала.');
    return true;
  }
  if (!Object.prototype.hasOwnProperty.call(LEGAL_PAGES, path)) return false;
  let data;
  try { data = readFileSync(join(legalDir, LEGAL_PAGES[path])); }
  catch (e) {
    res.writeHead(404, { ...securityHeaders(null), 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Страница пока не опубликована.');
    return true;
  }
  res.writeHead(200, {
    ...securityHeaders(LEGAL_CSP),
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': data.length,
    'Cache-Control': 'no-cache'
  });
  res.end(req.method === 'HEAD' ? undefined : data);
  return true;
}

function handleGameAsset(req, res, path) {
  if (path === '/play') {
    res.writeHead(301, {
      ...securityHeaders(null),
      'Location': '/play/',
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8'
    });
    res.end(req.method === 'HEAD' ? undefined : 'Игра переехала на /play/');
    return true;
  }
  if (path !== '/play/' && !path.startsWith('/play/')) return false;
  const rel = path === '/play/' ? '' : path.slice('/play/'.length);
  if (!Object.prototype.hasOwnProperty.call(GAME_FILES, rel)) return false;
  const entry = GAME_FILES[rel];
  let data;
  try {
    data = readFileSync(join(gameDir, entry[0]));
  } catch (e) {
    res.writeHead(404, {
      ...securityHeaders(null),
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end('Браузерная версия игры ещё не выложена на сервер.');
    return true;
  }
  const isHtml = rel === '' || rel === 'index.html';
  res.writeHead(200, {
    ...securityHeaders(isHtml ? GAME_CSP : null),
    'Content-Type': entry[1],
    'Content-Length': data.length,
    'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=300'
  });
  res.end(req.method === 'HEAD' ? undefined : data);
  return true;
}

const adminServer = http.createServer((req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const path = url.pathname;

    if (path === '/collect') { handleCollect(req, res, url).catch(() => { try { sendJson(res, 500, { ok: false }, corsHeaders(req)); } catch (e) { /* ignore */ } }); return; }

    if (path === '/api/login' && req.method === 'POST') {
      handleLogin(req, res).catch(() => { try { sendJson(res, 500, { ok: false, error: 'internal_error' }); } catch (e) { /* ignore */ } });
      return;
    }

    if (path === '/api/logout' && req.method === 'POST') {
      revokeSessionToken(getCookie(req, SESSION_COOKIE));
      res.setHeader('Set-Cookie', sessionCookieHeader(req, '', 0));
      sendJson(res, 200, { ok: true });
      return;
    }

    if (path === '/api/session') {
      sendJson(res, 200, { authenticated: isAdmin(req), authRequired: !!adminKey, totpRequired: !!totpSecret });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') { sendJson(res, 405, { error: 'method not allowed' }); return; }

    if (handleGameAsset(req, res, path)) return;
    if (handleLegalPage(req, res, path)) return;

    const needsAdmin = path === '/api/stats' || path === '/api/export.json' || path === '/api/export.csv';
    if (needsAdmin && !isAdmin(req)) {
      sendJson(res, 401, { error: 'unauthorized' }, { 'WWW-Authenticate': 'Bearer realm="kirpich-analytics"' });
      return;
    }

    if (path === '/' || path === '/index.html') {
      let html;
      try { html = readFileSync(dashboardFile, 'utf8'); }
      catch (e) { sendJson(res, 500, { error: 'Не найден analytics/dashboard.html: ' + e.message }); return; }
      res.writeHead(200, {
        ...securityHeaders(ADMIN_CSP),
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }

    if (path === '/api/health') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (path === '/icons.js') {
      let js;
      try { js = readFileSync(iconsFile, 'utf8'); }
      catch (e) { sendJson(res, 404, { error: 'icons.js not found' }); return; }
      res.writeHead(200, {
        ...securityHeaders(null),
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=3600'
      });
      res.end(req.method === 'HEAD' ? undefined : js);
      return;
    }

    if (path === '/api/stats') {
      const list = Array.from(events.values()).sort((a, b) => a.ts - b.ts);
      sendJson(res, 200, {
        generatedAt: Date.now(),
        source: { archive: 'analytics/data/events.jsonl', mode: 'свой приёмник', authRequired: !!adminKey },
        collector: { lastEventAt: lastEventAt || null, lastRequestAt: lastRequestAt || null, uptimeSec: Math.round((Date.now() - startedAt) / 1000), publicPort },
        counts: { events: list.length, duplicates, skipped },
        events: list
      });
      return;
    }

    if (path === '/api/export.json') {
      const list = Array.from(events.values()).sort((a, b) => a.ts - b.ts);
      const body = JSON.stringify({ exportedAt: new Date().toISOString(), events: list }, null, 2);
      res.writeHead(200, {
        ...securityHeaders(null),
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="kirpich-events.json"',
        'Cache-Control': 'no-store'
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }

    if (path === '/api/export.csv') {
      const body = buildCsv();
      res.writeHead(200, {
        ...securityHeaders(null),
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="kirpich-events.csv"',
        'Cache-Control': 'no-store'
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }

    sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    console.error('[!] Ошибка обработки запроса:', e);
    try { sendJson(res, 500, { error: 'internal error' }); } catch (err) { /* ignore */ }
  }
});

function onServerError(e, label) {
  if (e && e.code === 'EADDRINUSE') console.error(`${label}: порт уже занят. Запустите с другим портом, например: node analytics/server.mjs --port ${port + 2}`);
  else console.error(`[!] ${label}:`, e.message || e);
  process.exit(1);
}
publicServer.on('error', (e) => onServerError(e, 'Публичный порт приёма'));
adminServer.on('error', (e) => onServerError(e, 'Порт дашборда'));

let readyCount = 0;
function onReady() {
  readyCount++;
  if (readyCount < 2) return;
  console.log('╔════════════════════════════════════════════════════════════');
  console.log('║  Кирпич · приёмник аналитики запущен');
  console.log(`║  Дашборд:        http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`);
  console.log(`║  Приём событий:  http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}/collect (локально)`);
  console.log(`║  Порт для туннеля: ${publicPort} (только /collect, без дашборда)`);
  console.log(`║  Игра в браузере: http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}/play/ (папка ${gameDir})`);
  console.log(`║  Архив:          ${eventsFile}`);
  console.log(`║  В архиве:       ${events.size} событий`);
  console.log(`║  Вход в дашборд: ${adminKey ? 'по паролю администратора (ADMIN_KEY)' : 'без пароля (локальный режим)'}`);
  console.log(`║  TOTP (2FA):     ${totpSecret ? 'включён (ADMIN_TOTP_SECRET)' : 'выключен (ADMIN_TOTP_SECRET не задан)'}`);
  console.log('║  Остановить:     Ctrl+C');
  console.log('╚════════════════════════════════════════════════════════════');
}
adminServer.listen(port, host, onReady);
publicServer.listen(publicPort, host, onReady);

function shutdown() {
  try { adminServer.close(); } catch (e) { /* ignore */ }
  try { publicServer.close(); } catch (e) { /* ignore */ }
  setTimeout(() => process.exit(0), 150).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
