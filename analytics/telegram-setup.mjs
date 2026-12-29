#!/usr/bin/env node
/* ============================================================
   Подключение Telegram-бота к аналитике «Кирпича».

   Как пользоваться:
   1. В Telegram откройте @BotFather → /newbot → придумайте имя и username,
      заканчивающийся на bot. BotFather пришлёт токен вида 123456789:AA...
   2. Запустите:
        node analytics/telegram-setup.mjs --token 123456789:AA...
      Скрипт попросит отправить боту /start, сам найдёт ваш chat_id,
      пришлёт проверочное сообщение, пропишет настройки в analytics-config.js
      и пересоберёт Кирпич.exe (если не указан --skip-build).
   3. Всё: события с других компьютеров будут приходить в чат с ботом.

   Опции: --token <токен>  --chat-id <id>  --skip-build  --wait <секунд>
   Токен — это ключ к вашему боту. Не публикуйте его; при утечке перевыпустите
   через BotFather (/revoke).
   ============================================================ */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const configPath = join(ROOT, 'analytics-config.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
const HELP = `Кирпич · подключение Telegram-бота

  node analytics/telegram-setup.mjs --token <токен от @BotFather> [опции]

  --token <токен>    токен бота (или переменная окружения TELEGRAM_BOT_TOKEN)
  --chat-id <id>     сразу указать chat_id (иначе скрипт найдёт его сам)
  --wait <секунд>    сколько ждать сообщение /start от вас (по умолчанию 180)
  --skip-build       не пересобирать Кирпич.exe

  Как получить токен: в Telegram напишите @BotFather команду /newbot,
  выберите имя и username, заканчивающийся на bot — BotFather пришлёт токен.
  Затем запустите этот скрипт, а когда он попросит — отправьте вашему новому
  боту сообщение /start.`;

if (args.help) { console.log(HELP); process.exit(0); }

const token = String(args.token || process.env.TELEGRAM_BOT_TOKEN || '').trim();
if (!token) {
  console.error('Не указан токен бота.\n\n' + HELP);
  process.exit(1);
}
if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) {
  console.error('Токен не похож на токен Telegram-бота (ожидается вида 123456789:AA...).');
  process.exit(1);
}
const skipBuild = args['skip-build'] === 'true' || args['skip-build'] === true;
const waitSec = Math.max(5, Number(args.wait || 180));

function readConfig() {
  const src = readFileSync(configPath, 'utf8');
  const a = src.indexOf('{');
  const b = src.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('Повреждён analytics-config.js');
  return JSON.parse(src.slice(a, b + 1));
}

function writeTelegramConfig(cfg, botToken, chatId) {
  const out = {
    enabled: true,
    transport: 'telegram',
    telegramBotToken: botToken,
    telegramChatId: String(chatId),
    telegramEvents: Array.isArray(cfg.telegramEvents) && cfg.telegramEvents.length ? cfg.telegramEvents : ['app_open', 'game_over', 'session_end'],
    // Эти поля не используются в режиме telegram; оставлены для локального дашборда/хостинга.
    endpoint: cfg.endpoint || 'http://127.0.0.1:8787/collect',
    ingestKey: cfg.ingestKey || '',
    gameVersion: cfg.gameVersion || '1.0',
    flushIntervalMs: cfg.flushIntervalMs || 5000,
    batchSize: cfg.batchSize || 5,
    maxQueue: cfg.maxQueue || 400,
    allowAutomation: false
  };
  const text = [
    '// Настройки аналитики игры «Кирпич, который научился летать».',
    '// Файл обновлён командой `node analytics/telegram-setup.mjs`.',
    '// transport: "telegram" — события уходят сообщениями в ваш чат с ботом.',
    '// transport: "webhook"  — события уходят POST-запросом на endpoint (свой сервер/хостинг).',
    '// ВНИМАНИЕ: токен бота и ключ приёма вшиты в игру. Не передавайте исходники и exe',
    '// незнакомым людям; при утечке перевыпустите токен у @BotFather командой /revoke.',
    'window.KIRPICH_ANALYTICS_CONFIG = ' + JSON.stringify(out, null, 2) + ';',
    ''
  ].join('\n');
  writeFileSync(configPath, text, 'utf8');
}

async function tg(method, payload) {
  const url = 'https://api.telegram.org/bot' + token + '/' + method;
  let res;
  try {
    res = await fetch(url, {
      method: payload ? 'POST' : 'GET',
      headers: payload ? { 'Content-Type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined
    });
  } catch (e) {
    throw new Error('Нет связи с api.telegram.org: ' + ((e && e.message) || e));
  }
  let json = null;
  try { json = await res.json(); } catch (e) { /* не JSON */ }
  if (!res.ok || !json || !json.ok) {
    const desc = (json && json.description) || ('HTTP ' + res.status);
    if (res.status === 401 || /Unauthorized/i.test(desc)) throw new Error('Telegram не принял токен. Проверьте, что токен скопирован полностью и не отозван.');
    if (res.status === 409) throw new Error('Конфликт getUpdates: этот бот уже опрашивается другим процессом. Подождите минуту и повторите.');
    throw new Error('Telegram ' + method + ': ' + desc);
  }
  return json.result;
}

function buildExe() {
  return new Promise((resolveBuild, reject) => {
    console.log('\nПересобираю Кирпич.exe с настройками Telegram...');
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'desktop', 'build.ps1')], {
      cwd: ROOT, stdio: 'inherit', windowsHide: true
    });
    p.on('error', (e) => reject(new Error('Не удалось запустить сборку: ' + e.message)));
    p.on('exit', (code) => code === 0 ? resolveBuild() : reject(new Error('Сборка Кирпич.exe завершилась с кодом ' + code)));
  });
}

try {
  const me = await tg('getMe');
  console.log('Бот найден: ' + (me.first_name || '') + ' (@' + me.username + ')');

  let chatId = args['chat-id'] ? String(args['chat-id']) : '';
  let chatTitle = '';
  if (!chatId) {
    console.log('\nОткройте Telegram, найдите @' + me.username + ' и отправьте боту сообщение /start.');
    console.log('Жду сообщение до ' + waitSec + ' секунд...');
    const deadline = Date.now() + waitSec * 1000;
    let found = null;
    while (Date.now() < deadline) {
      const updates = await tg('getUpdates', { timeout: 0, allowed_updates: ['message', 'edited_message', 'channel_post'] });
      for (const u of updates) {
        const m = u.message || u.edited_message || u.channel_post;
        if (m && m.chat && m.chat.id !== undefined) found = m.chat;
      }
      if (found) break;
      await sleep(2000);
    }
    if (!found) throw new Error('Сообщение боту так и не пришло. Проверьте, что вы написали именно @' + me.username + ', и запустите команду снова.');
    chatId = String(found.id);
    chatTitle = found.title || [found.first_name, found.last_name].filter(Boolean).join(' ') || found.username || '';
    console.log('Нашёл чат: ' + chatTitle + ' (chat_id ' + chatId + ')');
  }

  await tg('sendMessage', {
    chat_id: chatId,
    text: '🧱 Кирпич на связи!\n\nСюда будут приходить запуски и результаты игры с других компьютеров: устройство и часовой пояс игрока, счёт, звание, причина падения и время полёта.\n\nЭто проверочное сообщение. Можно играть.'
  });
  console.log('Проверочное сообщение отправлено — загляните в Telegram.');

  const cfg = readConfig();
  writeTelegramConfig(cfg, token, chatId);
  console.log('Настройки Telegram записаны в analytics-config.js.');

  if (!skipBuild) {
    await buildExe();
    const exeName = String.fromCharCode(0x041A, 0x0438, 0x0440, 0x043F, 0x0438, 0x0447) + '.exe';
    console.log('\nГотово! Свежий exe: ' + join(ROOT, 'dist', exeName));
    console.log('Отправьте его другу — события начнут приходить в Telegram, как только он запустит игру.');
  } else {
    console.log('\nГотово (без пересборки exe). Не забудьте собрать: powershell -ExecutionPolicy Bypass -File desktop\\build.ps1');
  }
} catch (e) {
  console.error('\n[ОШИБКА] ' + ((e && e.message) || e));
  process.exit(1);
}
