#!/usr/bin/env node
/* ============================================================
   Cookie Lab — учебный стенд по собственным cookie (только localhost).

   Что показывает:
   - какие cookie браузер реально отправляет серверу в заголовке Cookie;
   - что из этого видит JavaScript через document.cookie;
   - почему HttpOnly-cookie видит сервер, но не видит JS;
   - почему скрипт с одного сайта (127.0.0.1) не может прочитать cookie
     другого сайта (localhost) — браузер выбрасывает SecurityError.

   Стенд работает ТОЛЬКО со своими демо-куками lab_* и ничего не читает
   из профиля Chrome/Edge/WebView2.

   Запуск: node analytics/cookie-lab.mjs [--port 8890]
   Затем открыть: http://127.0.0.1:8890/
   Остановить: Ctrl+C
   ============================================================ */
import http from 'node:http';
import { randomBytes } from 'node:crypto';

const argv = process.argv.slice(2);
let port = 8890;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--port' && argv[i + 1]) port = Number(argv[i + 1]);
  if (argv[i] === '--help' || argv[i] === '-h') {
    console.log('Cookie Lab — учебный стенд.\n\n  node analytics/cookie-lab.mjs [--port 8890]\n  Открыть http://127.0.0.1:8890/');
    process.exit(0);
  }
}

const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const MAX_AGE = 3600;

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    let val = part.slice(i + 1).trim();
    try { val = decodeURIComponent(val); } catch (e) { /* оставляем как есть */ }
    out[name] = val;
  }
  return out;
}
function cookieHeader(name, value, maxAge, httpOnly) {
  const parts = [name + '=' + encodeURIComponent(String(value)), 'Path=/', 'SameSite=Lax', 'Max-Age=' + maxAge];
  if (httpOnly) parts.push('HttpOnly');
  return parts.join('; ');
}
function redirect(res, location, cookies) {
  const headers = { Location: location, 'Cache-Control': 'no-store' };
  if (cookies && cookies.length) headers['Set-Cookie'] = cookies;
  res.writeHead(302, headers);
  res.end();
}
function html(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

const LAB_CSS = `
  :root{--bg:#15112e;--card:#241e4c;--card2:#2c2560;--line:rgba(255,243,214,.13);--cream:#fff3d6;--muted:#b7aed6;--dim:#8a81ad;--gold:#ffd166;--good:#6ddfa4;--bad:#ff8f8f;--sky:#6fb7e8}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;color:var(--cream);font-family:"Segoe UI","Trebuchet MS",system-ui,sans-serif;font-size:15px;line-height:1.5;background:radial-gradient(1000px 500px at 10% -10%,rgba(94,74,190,.45),transparent 60%),radial-gradient(900px 450px at 95% 0%,rgba(224,122,95,.18),transparent 55%),linear-gradient(180deg,#1a1538,#100d24)}
  body.light{--bg:#f3efff;--card:#ffffff;--card2:#ffffff;--line:rgba(46,42,74,.14);--cream:#252047;--muted:#5d5680;--dim:#7d769e;--gold:#b06d00;--good:#15803d;--bad:#b91c1c;--sky:#0369a1;background:linear-gradient(180deg,#f7f4ff,#e9e3ff)}
  .wrap{width:min(1120px,100%);margin:0 auto;padding:30px 20px 50px}
  .eyebrow{display:inline-block;margin:0 0 10px;padding:6px 13px;border-radius:99px;font-size:11.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;background:rgba(36,30,74,.65);color:var(--gold);border:1px solid var(--line)}
  body.light .eyebrow{background:#fff}
  h1{margin:0;font-family:"Arial Black","Segoe UI",sans-serif;font-size:clamp(28px,4vw,44px);color:#ffe4a8;text-shadow:0 3px 0 rgba(10,8,30,.35)}
  body.light h1{color:#4c3bb5;text-shadow:none}
  .lead{margin:8px 0 20px;color:var(--muted);max-width:820px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;margin-bottom:16px}
  .card{background:linear-gradient(165deg,var(--card2),var(--card));border:1px solid var(--line);border-radius:18px;padding:18px;box-shadow:0 12px 30px rgba(7,5,22,.25);margin-bottom:16px}
  body.light .card{box-shadow:0 8px 24px rgba(40,30,100,.08)}
  h2{margin:0 0 4px;font-size:16px}
  .sub{margin:0 0 12px;color:var(--dim);font-size:12.5px}
  pre{margin:0;padding:12px 14px;border-radius:12px;background:rgba(10,8,26,.55);color:#d9d2ff;font:12.5px/1.55 Consolas,"Cascadia Mono",monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto}
  body.light pre{background:#f2efff;color:#2c2660}
  .pill{display:inline-flex;align-items:center;gap:7px;margin:4px 6px 0 0;padding:5px 10px;border-radius:99px;font-size:12px;font-weight:700;background:rgba(255,243,214,.08);border:1px solid var(--line)}
  .pill.yes{color:var(--good)}
  .pill.no{color:var(--bad)}
  .pill.secret{color:var(--gold)}
  .actions{display:flex;flex-wrap:wrap;gap:9px;margin-top:12px}
  .btn{display:inline-flex;align-items:center;gap:7px;padding:10px 14px;border-radius:11px;text-decoration:none;font-weight:800;font-size:13px;color:#29234a;background:linear-gradient(180deg,#ffd36a,#f4b344);box-shadow:0 3px 0 rgba(10,8,30,.4)}
  .btn.ghost{color:var(--cream);background:rgba(255,243,214,.08);border:1px solid var(--line);box-shadow:none}
  body.light .btn.ghost{color:#252047}
  .btn.danger{color:#3a1616;background:linear-gradient(180deg,#ffb0a0,#ff8c78)}
  .ok{color:var(--good)} .bad{color:var(--bad)} .note{color:var(--muted);font-size:13px}
  .kv{display:grid;grid-template-columns:minmax(170px,auto) 1fr;gap:6px 14px;font-size:13px;margin:12px 0 0}
  .kv dt{color:var(--dim)} .kv dd{margin:0;color:var(--cream)}
  iframe{width:100%;height:126px;border:1px solid var(--line);border-radius:12px;background:#fff;display:block;margin-top:10px}
  code{padding:2px 6px;border-radius:6px;background:rgba(10,8,26,.45);color:#ffe4a8;font-family:Consolas,monospace;font-size:12px}
  body.light code{background:#f0ebff;color:#4c3bb5;color:#4c3bb5}
  ul{margin:8px 0 0;padding-left:20px;color:var(--muted);font-size:13.5px} li{margin-bottom:5px}
`;

function page(req, res, opts) {
  const cookieHeader = String(req.headers.cookie || '');
  const cookies = parseCookies(cookieHeader);
  const lab = Object.keys(cookies).filter((n) => n.startsWith('lab_'));
  const jsVisible = lab.filter((n) => n !== 'lab_secret');
  const theme = cookies.lab_theme === 'light' ? 'light' : '';
  const hostHeader = String(req.headers.host || ('127.0.0.1:' + port));
  const mainHost = hostHeader.split(':')[0];
  const foreignHost = mainHost === 'localhost' ? '127.0.0.1' : 'localhost';
  const foreignUrl = `http://${foreignHost}:${port}/foreign`;
  const rows = lab.length ? lab.map((n) => {
    const secret = n === 'lab_secret';
    return `<dt><code>${esc(n)}</code></dt><dd>${secret ? '<span class="pill secret">HttpOnly — сервер видит, JavaScript НЕТ</span>' : '<span class="pill">видна и серверу, и JavaScript</span>'} значение: <code>${esc(cookies[n])}</code></dd>`;
  }).join('') : '<dt>—</dt><dd>В этом запросе наших cookie нет.</dd>';

  const body = `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cookie Lab · учебный стенд</title><style>${LAB_CSS}</style></head>
<body class="${theme}"><div class="wrap">
  <span class="eyebrow">Учебный стенд · только localhost</span>
  <h1>🍪 Cookie Lab</h1>
  <p class="lead">Здесь наглядно видно, какие cookie браузер отдаёт сайту, что из этого доступно JavaScript, а что нет. Стенд работает только с нашими демо-куками <code>lab_*</code> и не читает cookie других сайтов или твоего браузера.</p>

  <div class="grid">
    <section class="card">
      <h2>1. Что получил сервер</h2>
      <p class="sub">Заголовок <code>Cookie</code> из этого HTTP-запроса к <code>${esc(hostHeader)}</code>. Только его и видит сервер сайта.</p>
      <pre id="serverCookie">${cookieHeader ? esc(cookieHeader) : '(заголовок Cookie пуст)'}</pre>
      <dl class="kv">${rows}</dl>
    </section>
    <section class="card">
      <h2>2. Что видит JavaScript</h2>
      <p class="sub">Значение <code>document.cookie</code> на этой странице — только не-HttpOnly cookie нашего домена.</p>
      <pre id="jsCookie">…</pre>
      <div id="jsPills" style="margin-top:10px"></div>
      <p class="note" style="margin-top:10px">Сервер видит <code>lab_secret</code> (HttpOnly), а JavaScript — нет. Именно так работает защита сессий.</p>
    </section>
  </div>

  <section class="card">
    <h2>3. Поставь, измени и удали свои cookie</h2>
    <p class="sub">Каждая кнопка — обычный HTTP-запрос: <code>Set-Cookie</code> меняет cookie, после перезагрузки значения обновляются.</p>
    <div class="actions">
      <a class="btn" href="/action?name=toggle">🎨 Переключить тему (lab_theme)</a>
      <a class="btn" href="/action?name=visit">➕ +1 визит (lab_visits)</a>
      <a class="btn ghost" href="/action?name=clear-visible">🧹 Удалить JS-доступные cookie</a>
      <a class="btn danger" href="/action?name=reset">🧨 Сбросить стенд</a>
    </div>
    <p class="note" style="margin-top:12px">«Удалить JS-доступные» сотрёт <code>lab_theme</code> и <code>lab_visits</code>, но <code>lab_secret</code> (HttpOnly) останется — сервер продолжит его получать, хотя JavaScript его не видел и не удалил. Тему можно переключать: после «Удалить…» она сбросится на тёмную.</p>
  </section>

  <section class="card">
    <h2>4. Чужие cookie прочитать нельзя</h2>
    <p class="sub">Внутри — страница с другого адреса <code>${esc(foreignUrl)}</code> (localhost и 127.0.0.1 — разные сайты). Она ставит свою cookie <code>other_site_cookie</code>. Родительская страница попробует прочитать её через <code>iframe.contentDocument.cookie</code>.</p>
    <iframe id="foreignFrame" src="${esc(foreignUrl)}" title="Пример чужого сайта"></iframe>
    <pre id="crossOriginResult" style="margin-top:10px">Проверяем доступ…</pre>
    <p class="note" style="margin-top:10px">Браузер покажет <code class="bad">SecurityError</code>: это same-origin policy. Даже если очень хочется, скрипт одного сайта не прочитает cookie другого. Куки привязаны к домену: наш стенд на 127.0.0.1 не видит <code>localhost</code> и наоборот.</p>
  </section>

  <section class="card">
    <h2>5. Почему <code>Кирпич.exe</code> не видит cookie твоего браузера</h2>
    <ul>
      <li>Игра запускается в <b>WebView2</b> — это отдельный изолированный движок со своим профилем в <code>%LOCALAPPDATA%\\KirpichLetayushchiy\\WebView2</code>.</li>
      <li>Твой Chrome/Edge/Firefox хранит cookie в своём профиле; WebView2 туда не имеет доступа.</li>
      <li>Внутри игры JavaScript видит <code>document.cookie</code> только для <code>https://kirpich.local</code>. Там есть только наши <code>kirpich_player_id</code> и <code>kirpich_first_seen</code> — их и показывает панель.</li>
      <li>Cookie администратора сайта <code>kirpich_session</code> — <code>HttpOnly</code>: её не видит даже JavaScript самой панели.</li>
      <li>Браузер не даёт сайту прочитать cookie других доменов: это не настройка, а базовая защита.</li>
    </ul>
    <div class="actions"><a class="btn ghost" href="/">🔄 Перезагрузить стенд</a></div>
  </section>
</div>
<script>
  // ВАЖНО: здесь только чтение document.cookie НАШЕГО демо-сайта.
  // Никаких запросов к другим сайтам и никакого доступа к профилю браузера.
  const raw = document.cookie || '';
  document.getElementById('jsCookie').textContent = raw || '(пусто — JavaScript не видит ни одной cookie)';
  const list = raw ? raw.split(';').map((p) => p.trim()).filter(Boolean) : [];
  const pills = document.getElementById('jsPills');
  pills.innerHTML = list.map((p) => {
    const n = p.slice(0, p.indexOf('='));
    return '<span class="pill ' + (n === 'lab_secret' ? 'no' : 'yes') + '">' + (n === 'lab_secret' ? '❌' : '✅') + ' ' + n.replace(/[<>&]/g, '') + '</span>';
  }).join('') + (raw.indexOf('lab_secret') < 0 ? '<span class="pill no">❌ lab_secret не видна JavaScript (HttpOnly)</span>' : '');
  const frame = document.getElementById('foreignFrame');
  const out = document.getElementById('crossOriginResult');
  frame.addEventListener('load', () => {
    try {
      const stolen = frame.contentDocument.cookie;
      out.textContent = 'Неожиданно удалось прочитать: ' + stolen;
      out.className = 'bad';
    } catch (e) {
      out.textContent = '❌ Доступ заблокирован браузером: ' + e.name + ': ' + e.message + '\\n\\nРодительская страница НЕ может прочитать cookie чужого сайта: iframe с другим origin закрыт для неё. Именно поэтому «сбор кук пользователя» через игру невозможен.';
      out.className = 'bad';
    }
  });
</script>
</body></html>`;
  html(res, 200, body);
}

const FOREIGN_HTML = `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><style>
body{margin:0;padding:14px 16px;font-family:"Segoe UI",sans-serif;font-size:13px;color:#252047;background:#fff}
b{color:#4c3bb5} code{background:#f0ebff;padding:2px 6px;border-radius:6px;font-family:Consolas,monospace}
</style></head><body>
<b>Это «чужой сайт» — другой адрес (localhost вместо 127.0.0.1).</b><br>
Его собственная cookie <code>other_site_cookie=secret_of_another_site</code> видна только ему:<br>
<code id="own"></code><br>
Родительская страница на 127.0.0.1 пытается прочитать её через iframe — и получает SecurityError.
<script>document.getElementById('own').textContent = document.cookie || '(нет cookie)';</script>
</body></html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const host = String(req.headers.host || ('127.0.0.1:' + port));
  const hostName = host.split(':')[0];

  // Страница «чужого сайта» живёт на другом hostname (localhost ↔ 127.0.0.1).
  if (url.pathname === '/foreign') {
    const own = parseCookies(req.headers.cookie);
    if (!own.other_site_cookie) {
      // Сначала выдаём «чужому сайту» его собственную cookie и переадресуем,
      // чтобы на следующем запросе он сам её увидел в document.cookie.
      redirect(res, '/foreign', ['other_site_cookie=secret_of_another_site; Path=/; SameSite=Lax; Max-Age=' + MAX_AGE]);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    console.log(`[${new Date().toLocaleTimeString('ru-RU')}] ${hostName} GET /foreign  Cookie: ${req.headers.cookie || '(пусто)'}`);
    res.end(FOREIGN_HTML);
    return;
  }

  const cookies = parseCookies(req.headers.cookie);
  console.log(`[${new Date().toLocaleTimeString('ru-RU')}] ${hostName} ${req.method} ${url.pathname}${url.search}  Cookie: ${req.headers.cookie || '(пусто)'}`);

  if (url.pathname === '/action') {
    const name = url.searchParams.get('name');
    const set = [];
    if (name === 'toggle') {
      const next = cookies.lab_theme === 'light' ? 'dark' : 'light';
      set.push(cookieHeader('lab_theme', next, MAX_AGE, false));
    } else if (name === 'visit') {
      const n = (parseInt(cookies.lab_visits, 10) || 0) + 1;
      set.push(cookieHeader('lab_visits', n, MAX_AGE, false));
    } else if (name === 'clear-visible') {
      set.push(cookieHeader('lab_theme', '', 0, false));
      set.push(cookieHeader('lab_visits', '', 0, false));
    } else if (name === 'reset') {
      set.push(cookieHeader('lab_theme', '', 0, false));
      set.push(cookieHeader('lab_visits', '', 0, false));
      set.push(cookieHeader('lab_secret', '', 0, true));
    }
    redirect(res, '/', set);
    return;
  }

  if (url.pathname !== '/' && url.pathname !== '/index.html') { html(res, 404, '<!DOCTYPE html><meta charset="utf-8"><body style="font-family:sans-serif;padding:30px">404</body>'); return; }

  // Первый заход: выдаём демо-набор cookie и переадресуем, чтобы браузер прислал их обратно.
  if (!cookies.lab_secret) {
    const secret = 'demo_' + randomBytes(8).toString('hex');
    redirect(res, '/', [
      cookieHeader('lab_theme', cookies.lab_theme === 'light' ? 'light' : 'dark', MAX_AGE, false),
      cookieHeader('lab_visits', cookies.lab_visits || '0', MAX_AGE, false),
      cookieHeader('lab_secret', secret, MAX_AGE, true)
    ]);
    return;
  }
  page(req, res);
});

server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') console.error(`Порт ${port} занят. Запустите с другим портом: node analytics/cookie-lab.mjs --port ${port + 1}`);
  else console.error('Ошибка сервера:', e.message || e);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => {
  console.log('╔════════════════════════════════════════════════════════════');
  console.log('║  🍪 Cookie Lab — учебный стенд запущен');
  console.log(`║  Откройте в браузере: http://127.0.0.1:${port}/`);
  console.log('║  Стенд работает только с демо-куками lab_* на localhost.');
  console.log('║  Остановить: Ctrl+C');
  console.log('╚════════════════════════════════════════════════════════════');
});
process.on('SIGINT', () => { server.close(); process.exit(0); });
process.on('SIGTERM', () => { server.close(); process.exit(0); });
