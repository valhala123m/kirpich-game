/* ============================================================
   АНАЛИТИКА «КИРПИЧ, КОТОРЫЙ НАУЧИЛСЯ ЛЕТАТЬ»

   Что делает модуль:
   - заводит анонимный install_id в localStorage (случайный, не привязан к человеку);
   - собирает минимум сведений об устройстве средствами браузера;
   - складывает события в очередь в localStorage;
   - отправляет очередь пачками:
       * transport: 'webhook'  — POST JSON на ваш URL (analytics/server.mjs или хостинг);
       * transport: 'telegram' — сообщения в ваш чат с ботом через Bot API;
   - при ошибке сети события остаются в очереди и досылаются позже.

   Модуль не зависит от game.js и не ломает игру, если сеть недоступна.
   ============================================================ */
(function () {
  'use strict';

  var DEFAULTS = {
    enabled: true,
    transport: 'webhook',       // 'webhook' — свой принимающий URL; 'telegram' — сообщения в чат бота
    endpoint: '',
    ingestKey: '',              // общий секрет для своего приёмника (добавляется как ?k=...)
    telegramBotToken: '',
    telegramChatId: '',
    telegramEvents: ['app_open', 'game_over', 'session_end'],
    gameVersion: '1.0',
    schemaVersion: 1,
    flushIntervalMs: 5000,
    batchSize: 5,
    maxQueue: 400,
    allowAutomation: false
  };
  var STORE = {
    install: 'brick-flight-install-v1',
    firstSeen: 'brick-flight-analytics-first-v1',
    queue: 'brick-flight-analytics-queue-v1',
    off: 'brick-flight-analytics-off-v1',
    on: 'brick-flight-analytics-on-v1'
  };
  var MAX_MESSAGE_BYTES = 48000; // одно сообщение = один POST, держимся с запасом

  var fileCfg = (typeof window.KIRPICH_ANALYTICS_CONFIG === 'object' && window.KIRPICH_ANALYTICS_CONFIG) || {};
  var CFG = {};
  Object.keys(DEFAULTS).forEach(function (k) { CFG[k] = fileCfg[k] !== undefined ? fileCfg[k] : DEFAULTS[k]; });

  /* ---------- Безопасное хранилище ---------- */
  function lsGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function lsSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }
  function lsRemove(key) {
    try { window.localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  /* ---------- Только собственные first-party cookie игры (kirpich_*) ---------- */
  // Игра НЕ читает и не отправляет cookie других сайтов/браузера: это запрещено
  // правилами same-origin и было бы кражей чужих сессий. Здесь только наши метки.
  var GAME_COOKIES = { player: 'kirpich_player_id', firstSeen: 'kirpich_first_seen' };
  var COOKIE_MAX_AGE_SEC = 730 * 24 * 3600; // 2 года

  function cookieGet(name) {
    try {
      var raw = (typeof document !== 'undefined' && document.cookie) ? String(document.cookie) : '';
      if (!raw) return '';
      var parts = raw.split(';');
      for (var i = 0; i < parts.length; i++) {
        var part = parts[i].replace(/^\s+/, '');
        var eq = part.indexOf('=');
        if (eq > 0 && part.slice(0, eq) === name) {
          try { return decodeURIComponent(part.slice(eq + 1)); } catch (e) { return part.slice(eq + 1); }
        }
      }
    } catch (e) { /* cookie недоступны */ }
    return '';
  }

  function cookieSet(name, value, maxAgeSec) {
    try {
      if (typeof document === 'undefined' || typeof document.cookie !== 'string') return false;
      var str = name + '=' + encodeURIComponent(String(value)) + '; Path=/; Max-Age=' + maxAgeSec + '; SameSite=Lax';
      var proto = '';
      try { proto = String(window.location.protocol || ''); } catch (e) {}
      if (proto === 'https:') str += '; Secure';
      document.cookie = str;
      return true;
    } catch (e) { return false; }
  }

  function cookieNames() {
    var names = [];
    try {
      var raw = (typeof document !== 'undefined' && document.cookie) ? String(document.cookie) : '';
      if (!raw) return names;
      var parts = raw.split(';');
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i].replace(/^\s+/, '');
        var eq = p.indexOf('=');
        if (eq > 0) names.push(p.slice(0, eq));
      }
    } catch (e) { /* ignore */ }
    return names.slice(0, 20);
  }

  /* ---------- Идентификаторы ---------- */
  function randomHex(bytes) {
    try {
      var a = new Uint8Array(bytes);
      window.crypto.getRandomValues(a);
      var s = '';
      for (var i = 0; i < a.length; i++) s += (a[i] < 16 ? '0' : '') + a[i].toString(16);
      return s;
    } catch (e) {
      var out = '';
      for (var j = 0; j < bytes * 2; j++) out += Math.floor(Math.random() * 16).toString(16);
      return out;
    }
  }

  var automation = !!(navigator.webdriver || /HeadlessChrome|HeadlessEdg/i.test(navigator.userAgent || ''));
  var transport = (CFG.transport === 'telegram' || (!CFG.endpoint && CFG.telegramBotToken && CFG.telegramChatId)) ? 'telegram' : 'webhook';
  var transportReady = transport === 'telegram' ? !!(CFG.telegramBotToken && CFG.telegramChatId) : !!CFG.endpoint;
  var available = !!(CFG.enabled && transportReady &&
    typeof window.fetch === 'function' &&
    !(automation && !CFG.allowAutomation));

  // Приватность по умолчанию: статистика выключена, пока игрок явно не включил её.
  // DNT также считается отказом.
  var dnt = navigator.doNotTrack === '1' || window.doNotTrack === '1';
  var prefEnabled = !dnt && lsGet(STORE.on) === '1' && lsGet(STORE.off) !== '1';
  var sessionStarted = false;

  var ID_RE = /^p-[a-z0-9]{8,64}$/i;
  var installId = '';
  var newInstall = false;
  var installSource = 'new';
  var lsInstall = lsGet(STORE.install);
  if (lsInstall && ID_RE.test(lsInstall)) {
    installId = lsInstall;
    installSource = 'localStorage';
  } else {
    // localStorage очищен или недоступен — узнаём вернувшегося игрока по нашей cookie.
    var ckInstall = cookieGet(GAME_COOKIES.player);
    if (ckInstall && ID_RE.test(ckInstall)) {
      installId = ckInstall;
      installSource = 'cookie';
      lsSet(STORE.install, installId);
    }
  }
  if (!installId) {
    installId = 'p-' + randomHex(8);
    newInstall = true;
    lsSet(STORE.install, installId);
  }
  var cookieWriteConfirmed = prefEnabled && cookieSet(GAME_COOKIES.player, installId, COOKIE_MAX_AGE_SEC) && cookieGet(GAME_COOKIES.player) === installId;
  var firstSeen = parseInt(lsGet(STORE.firstSeen) || '', 10);
  if (!isFinite(firstSeen) || firstSeen <= 0 || firstSeen > Date.now()) {
    var cookieFirst = parseInt(cookieGet(GAME_COOKIES.firstSeen) || '', 10);
    firstSeen = (isFinite(cookieFirst) && cookieFirst > 0 && cookieFirst <= Date.now()) ? cookieFirst : Date.now();
    lsSet(STORE.firstSeen, String(firstSeen));
  }
  var firstSeenCookieConfirmed = prefEnabled && cookieSet(GAME_COOKIES.firstSeen, String(firstSeen), COOKIE_MAX_AGE_SEC) && cookieGet(GAME_COOKIES.firstSeen) === String(firstSeen);
  var sessionId = 's-' + randomHex(6);

  /* ---------- Очередь ---------- */
  var queue = [];
  (function loadQueue() {
    try {
      var raw = JSON.parse(lsGet(STORE.queue) || '[]');
      if (Array.isArray(raw)) {
        queue = raw.filter(function (e) {
          return e && typeof e.id === 'string' && typeof e.name === 'string' && isFinite(e.ts);
        });
      }
    } catch (e) { queue = []; }
  })();
  // Очередь прошлых версий могла содержать IP/геолокацию — не отправляем её без согласия.
  if (!prefEnabled) {
    queue = [];
    try { window.localStorage.removeItem(STORE.queue); } catch (e) { /* ignore */ }
  }

  function persistQueue() {
    if (!queue.length) { lsRemove(STORE.queue); return; }
    lsSet(STORE.queue, JSON.stringify(queue));
  }

  /* ---------- Сведения об устройстве (только то, что даёт браузер) ---------- */
  function detectOS(ua) {
    if (/Windows NT 10\.0/.test(ua)) return 'Windows 10/11';
    if (/Windows NT 6\.3/.test(ua)) return 'Windows 8.1';
    if (/Windows NT 6\.2/.test(ua)) return 'Windows 8';
    if (/Windows NT 6\.1/.test(ua)) return 'Windows 7';
    if (/Windows/.test(ua)) return 'Windows';
    if (/Android/.test(ua)) return 'Android';
    if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
    if (/Mac OS X/.test(ua)) return 'macOS';
    if (/CrOS/.test(ua)) return 'ChromeOS';
    if (/Linux/.test(ua)) return 'Linux';
    return 'Не определена';
  }

  function detectArch(ua) {
    if (/arm64|aarch64/i.test(ua)) return 'ARM64';
    if (/x64|x86_64|Win64|WOW64/i.test(ua)) return 'x64';
    if (/arm/i.test(ua)) return 'ARM';
    if (/x86|i686|i386/i.test(ua)) return 'x86';
    return '';
  }

  function detectBrowser(ua, shell) {
    var m;
    if ((m = ua.match(/YaBrowser\/([\d.]+)/))) return 'Яндекс Браузер ' + m[1].split('.')[0];
    if ((m = ua.match(/OPR\/([\d.]+)/)) || (m = ua.match(/Opera\/([\d.]+)/))) return 'Opera ' + m[1].split('.')[0];
    if ((m = ua.match(/EdgA?\/([\d.]+)/))) return (shell === 'WebView2' ? 'WebView2 · Edge ' : 'Edge ') + m[1].split('.')[0];
    if ((m = ua.match(/Firefox\/([\d.]+)/))) return 'Firefox ' + m[1].split('.')[0];
    if ((m = ua.match(/Chrome\/([\d.]+)/))) return 'Chrome ' + m[1].split('.')[0];
    if ((m = ua.match(/Version\/([\d.]+).*Safari/))) return 'Safari ' + m[1].split('.')[0];
    return 'Другой браузер';
  }

  // Версия 1.7.0: минимизация профиля. Вместо «цифрового отпечатка» (экран, GPU,
  // батарея, ядра, память, Client Hints, UA, cookie-метаданные) отправляем только
  // базовые обезличенные сведения, необходимые для продуктовой статистики.
  function collectProfile() {
    var ua = navigator.userAgent || '';
    var shell = (window.chrome && window.chrome.webview) ? 'WebView2' : 'браузер';
    var locale = '';
    try { locale = Intl.DateTimeFormat().resolvedOptions().locale || ''; } catch (e) {}
    var reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    var mobile = /Mobi|Android|iPhone|iPad/i.test(ua);
    var tablet = /iPad|Tablet/i.test(ua);
    return {
      newInstall: newInstall,
      installSource: installSource,
      firstSeenAt: new Date(firstSeen).toISOString(),
      os: detectOS(ua),
      browser: detectBrowser(ua, shell),
      shell: shell,
      language: navigator.language || '',
      locale: locale,
      reducedMotion: !!reduced,
      mobile: mobile,
      deviceKind: tablet ? 'Планшет' : (mobile ? 'Смартфон' : 'Компьютер')
    };
  };

  function withTimeout(promise, ms, fallback) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = window.setTimeout(function () { if (!done) { done = true; resolve(fallback); } }, ms);
      Promise.resolve(promise).then(function (v) {
        if (!done) { done = true; window.clearTimeout(timer); resolve(v); }
      }, function () {
        if (!done) { done = true; window.clearTimeout(timer); resolve(fallback); }
      });
    });
  }

  // 1.7.0: расширенные сборщики отпечатка (Client Hints, GPU, WebGPU, батарея,
  // публичный IP/геолокация ipwho.is) удалены из передачи. Оставлен только
  // минимизированный профиль из collectProfile().

  /* ---------- Отправка ---------- */
  var encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  function byteLength(str) {
    if (encoder) return encoder.encode(str).length;
    return unescape(encodeURIComponent(str)).length;
  }

  var flushTimer = null;
  var flushing = false;
  var failures = 0;
  var sentOk = 0;
  var sentEvents = 0;

  function endpointUrl() {
    var url = String(CFG.endpoint);
    if (CFG.ingestKey) url += (url.indexOf('?') >= 0 ? '&' : '?') + 'k=' + encodeURIComponent(String(CFG.ingestKey));
    return url;
  }

  function track(name, props) {
    if (!prefEnabled || !available) return null;
    var ev = {
      id: 'e-' + randomHex(8),
      name: String(name),
      ts: Date.now(),
      session: sessionId,
      props: (props && typeof props === 'object') ? props : {}
    };
    queue.push(ev);
    if (queue.length > CFG.maxQueue) queue.splice(0, queue.length - CFG.maxQueue);
    persistQueue();
    scheduleFlush(name === 'app_open' || name === 'game_over' || name === 'session_end' ? 120 : CFG.flushIntervalMs);
    return ev.id;
  }

  function scheduleFlush(delay) {
    if (!prefEnabled || !available) return;
    if (flushTimer !== null) return;
    flushTimer = window.setTimeout(function () { flushTimer = null; flush(); }, Math.max(0, delay));
  }

  function makeChunks(list) {
    var overhead = byteLength(JSON.stringify({
      app: 'kirpich', v: CFG.schemaVersion, game: CFG.gameVersion, install: installId, sentAt: Date.now(), events: []
    })) + 8;
    var chunks = [], cur = [], size = overhead, maxEvents = Math.max(1, Math.floor(CFG.batchSize) || 5);
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      var evBytes = byteLength(JSON.stringify(ev)) + 1;
      if (cur.length && (cur.length >= maxEvents || size + evBytes > MAX_MESSAGE_BYTES)) {
        chunks.push(cur); cur = []; size = overhead;
      }
      cur.push(ev); size += evBytes;
    }
    if (cur.length) chunks.push(cur);
    return chunks;
  }

  function removeEvents(ids) {
    var set = {};
    for (var i = 0; i < ids.length; i++) set[ids[i]] = true;
    queue = queue.filter(function (e) { return !set[e.id]; });
    persistQueue();
  }

  /* ---------- Транспорт 1: POST JSON на ваш сервер ---------- */
  function sendWebhook(events, opts) {
    var body = JSON.stringify({
      app: 'kirpich', v: CFG.schemaVersion, game: CFG.gameVersion,
      install: installId, sentAt: Date.now(), events: events
    });
    var url = endpointUrl();
    if (opts && opts.beacon && navigator.sendBeacon) {
      try {
        var blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(url, blob)) return Promise.resolve(true);
      } catch (e) { /* попробуем обычным способом */ }
    }
    var init = {
      method: 'POST', mode: 'cors', cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: body
    };
    if (opts && opts.keepalive) init.keepalive = true;
    return window.fetch(url, init).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return true;
    });
  }

  /* ---------- Транспорт 2: сообщения в Telegram-бот ---------- */
  var CAUSE_RU = { ground: 'упал на землю', building: 'дом', pigeon: 'голубь', laundry: 'бельё', debug: 'отладка' };

  function fmtMsk(ts) {
    try {
      return new Date(ts).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch (e) { return new Date(ts).toLocaleString('ru-RU'); }
  }

  function describeForTelegram(ev) {
    var p = ev.props || {};
    switch (ev.name) {
      case 'app_open': {
        return '🚀 ЗАПУСК ИГРЫ' + (p.newInstall ? ' · новый игрок' : '') + '\n' +
          '💻 ' + [p.os, p.browser, p.shell].filter(Boolean).join(' · ') + '\n' +
          '🌐 ' + [p.language, p.locale].filter(Boolean).join(' · ');
      }
      case 'game_start':
        return '▶️ Начал попытку №' + p.attempt + (p.restart ? ' (после рестарта)' : '') + ' · рекорд до неё: ' + (p.best || 0);
      case 'game_over':
        return '🏁 Попытка №' + p.attempt + ': ' + p.score + ' очк.' + (p.newRecord ? ' · 🏆 НОВЫЙ РЕКОРД!' : '') + '\n' +
          '🎖 ' + p.rank + '\n' +
          '💥 ' + (CAUSE_RU[p.cause] || p.cause || '?') + ' · взмахов: ' + p.flaps + ' · в воздухе: ' + ((Number(p.durationMs) || 0) / 1000).toFixed(1) + ' с' +
          (p.pauses ? ' · пауз: ' + p.pauses : '');
      case 'pause':
        return '⏸ Пауза при счёте ' + p.score + (p.auto ? ' (сама)' : '');
      case 'resume':
        return '▶️ Продолжил полёт';
      case 'mute':
        return p.muted ? '🔇 Выключил звук' : '🔊 Включил звук';
      case 'session_end':
        return '🏠 Закрыл игру · попыток: ' + (p.attempts || 0) + ' · лучший счёт: ' + (p.best || 0) + ' · провёл в игре: ' + Math.round((Number(p.playMs) || 0) / 1000) + ' с';
      default:
        return '📎 ' + ev.name + ' ' + JSON.stringify(p);
    }
  }

  function sendTelegram(events, opts) {
    var allowed = Array.isArray(CFG.telegramEvents) && CFG.telegramEvents.length ? CFG.telegramEvents : null;
    var list = allowed ? events.filter(function (e) { return allowed.indexOf(e.name) >= 0; }) : events;
    if (!list.length) return Promise.resolve(true);
    var text = '🧱 Кирпич · игрок #' + String(installId).replace(/^p-/, '').slice(0, 8) + '\n';
    for (var i = 0; i < list.length; i++) {
      text += '\n' + '🕒 ' + fmtMsk(list[i].ts) + ' (МСК)\n' + describeForTelegram(list[i]) + '\n';
    }
    if (text.length > 3900) text = text.slice(0, 3880) + '\n… (сообщение сокращено)';
    var form = new URLSearchParams();
    form.set('chat_id', String(CFG.telegramChatId));
    form.set('text', text);
    form.set('disable_web_page_preview', 'true');
    var init = { method: 'POST', mode: 'cors', body: form };
    if (opts && opts.keepalive) init.keepalive = true;
    return window.fetch('https://api.telegram.org/bot' + String(CFG.telegramBotToken) + '/sendMessage', init).then(function (res) {
      return res.json().then(function (json) {
        if (!res.ok || !json || !json.ok) throw new Error('Telegram: ' + ((json && json.description) || ('HTTP ' + res.status)));
        return true;
      }, function () { if (!res.ok) throw new Error('Telegram HTTP ' + res.status); return true; });
    });
  }

  function sendChunk(events, opts) {
    return transport === 'telegram' ? sendTelegram(events, opts) : sendWebhook(events, opts);
  }

  function flush(opts) {
    opts = opts || {};
    if (!prefEnabled || !available) return Promise.resolve(false);
    if (flushing) return Promise.resolve(false);
    if (!queue.length) return Promise.resolve(true);
    if (flushTimer !== null) { window.clearTimeout(flushTimer); flushTimer = null; }
    if (navigator.onLine === false && !opts.beacon) { failures++; return Promise.resolve(false); }

    flushing = true;
    var snapshot = queue.slice();
    var chunks = makeChunks(snapshot);
    var idx = 0;

    function next() {
      if (idx >= chunks.length) return Promise.resolve(true);
      var chunk = chunks[idx++];
      return sendChunk(chunk, opts).then(function () {
        removeEvents(chunk.map(function (e) { return e.id; }));
        sentOk++; sentEvents += chunk.length;
        return next();
      });
    }

    return next().then(function (ok) {
      flushing = false;
      failures = 0;
      if (queue.length) scheduleFlush(CFG.flushIntervalMs);
      return ok;
    }, function () {
      flushing = false;
      failures++;
      // Экспоненциальная пауза перед повтором: 2, 4, 8… до 30 секунд.
      var backoff = Math.min(30000, 2000 * Math.pow(2, Math.min(failures - 1, 4)));
      scheduleFlush(backoff);
      return false;
    });
  }

  /* ---------- Публичный интерфейс ---------- */
  var api = {
    track: track,
    flush: function (opts) { return flush(opts || {}); },
    setEnabled: function (on) {
      prefEnabled = !!on;
      if (prefEnabled) {
        lsSet(STORE.on, '1');
        lsRemove(STORE.off);
        if (flushTimer === null && queue.length) scheduleFlush(200);
        startAnalyticsSession();
      } else {
        lsSet(STORE.off, '1');
        lsRemove(STORE.on);
        queue = [];
        persistQueue();
        if (flushTimer !== null) { window.clearTimeout(flushTimer); flushTimer = null; }
      }
      return prefEnabled;
    },
    get preference() { return prefEnabled; },
    get enabled() { return prefEnabled && available; },
    get configured() { return transportReady; },
    get installId() { return installId; },
    get sessionId() { return sessionId; },
    get queueLength() { return queue.length; },
    get stats() { return { sentMessages: sentOk, sentEvents: sentEvents, failures: failures, flushing: flushing }; },
    get transport() { return transport; },
    collectProfile: collectProfile
  };
  window.KirpichAnalytics = api;

  /* ---------- Автоматические события ---------- */
  // app_open отправляется только после явного opt-in и не сопровождается сетевым
  // lookup (IP/геолокация/провайдер) — см. collectProfile выше.
  function startAnalyticsSession() {
    if (sessionStarted || !api.enabled) return;
    sessionStarted = true;
    try {
      var profile = collectProfile();
      track('app_open', profile);
    } catch (e) { /* аналитика не должна ломать игру */ }
    if (queue.length) scheduleFlush(1500);
  }
  if (api.enabled) startAnalyticsSession();

  window.addEventListener('online', function () {
    if (!api.enabled) return;
    failures = 0;
    if (queue.length) scheduleFlush(300);
  });
  window.addEventListener('offline', function () { /* события просто копятся в очереди */ });
})();
