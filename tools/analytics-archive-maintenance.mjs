#!/usr/bin/env node
/*
 * Обслуживание архива аналитики «Кирпича»:
 *   1) удаляет из старых событий сетевые и fingerprint-поля (IP, гео, GPU,
 *      Client Hints, батарея, cookie-метаданные и т. п.);
 *   2) удаляет события старше срока хранения (по умолчанию 90 дней).
 *
 * По умолчанию работает как dry-run и только печатает отчёт. Запись — с --apply.
 * Значения полей (IP, гео, идентификаторы игроков) в отчёт не попадают.
 *
 * ВАЖНО: перед --apply остановите сервис kirpich-analytics. Сервер держит
 * события в памяти и дописывает в файл; замена файла под работающим сервисом
 * приведёт к расхождению памяти и диска.
 */

import {
  closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync,
  statSync, unlinkSync, writeFileSync
} from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_RETENTION_DAYS = 90;

// Только эти поля верхнего уровня нужны приёмнику 1.7.0+.
const SAFE_TOP_LEVEL = new Set([
  'id', 'name', 'ts', 'install', 'session', 'props', 'game', 'schema', 'receivedAt'
]);

// Поля профиля, которые собирались до 1.7.0 и больше не нужны.
// os/browser/shell/language/locale/reducedMotion/mobile/deviceKind и
// installSource/newInstall/firstSeenAt остаются: они входят в минимальный
// профиль согласия 1.7.0+.
const LEGACY_PROFILE_KEYS = new Set([
  'net', 'arch', 'platform', 'languages', 'timezone', 'timezoneOffsetMin',
  'screen', 'screenAvailable', 'pixelRatio', 'window', 'cores', 'memoryGb',
  'touch', 'online', 'userAgent', 'orientation', 'colorDepth', 'pixelDepth',
  'pointerCoarse', 'hover', 'gpu', 'connection', 'cookieEnabled', 'doNotTrack',
  'webdriver', 'cookies', 'webgpu', 'clientHints', 'battery', 'model',
  'osVersion', 'archHint', 'bitness', 'effectiveType', 'userAgentData',
  'platformVersion', 'fullVersionList', 'brands', 'maxTextureSize',
  'shadingLanguage', 'webgl', 'dimensions'
]);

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
    if (next !== undefined && !next.startsWith('--')) { out[key] = next; i++; }
    else out[key] = true;
  }
  return out;
}

function usage() {
  console.log(`Сервис архива аналитики «Кирпича»

  node tools/analytics-archive-maintenance.mjs --file <events.jsonl> [опции]

  --apply                 записать изменения (по умолчанию dry-run)
  --retention-days <N>    сколько дней хранить события (по умолчанию ${DEFAULT_RETENTION_DAYS})
  --now <ISO-дата>        момент расчёта срока хранения (для тестов)
  --file <path>           путь к events.jsonl (обязательно)

  Перед --apply остановите сервис kirpich-analytics.`);
}

function bump(map, key, by = 1) {
  map[key] = (map[key] || 0) + by;
}

function sanitizeRecord(record) {
  const removed = [];
  for (const key of Object.keys(record)) {
    if (!SAFE_TOP_LEVEL.has(key)) {
      delete record[key];
      removed.push('event.' + key);
    }
  }
  const props = record.props;
  if (props && typeof props === 'object' && !Array.isArray(props)) {
    for (const key of Object.keys(props)) {
      if (LEGACY_PROFILE_KEYS.has(key)) {
        delete props[key];
        removed.push('props.' + key);
      }
    }
  }
  return removed;
}

function prepare(file, options) {
  const source = readFileSync(file, 'utf8');
  const lines = source.split(/\r?\n/);
  const parsed = [];
  let invalid = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line);
      if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('not an object');
      parsed.push(record);
    } catch {
      invalid++;
    }
  }
  if (invalid > 0) {
    throw new Error(`в архиве ${invalid} некорректных строк; запись отменена, файл не изменён`);
  }

  const cutoff = options.now - options.retentionDays * 24 * 60 * 60 * 1000;
  const removedProps = {};
  const removedTopLevel = {};
  const output = [];
  let scrubbed = 0;
  let expired = 0;
  let invalidTs = 0;

  for (const sourceRecord of parsed) {
    const record = structuredClone(sourceRecord);
    const ts = Number(record.ts);
    if (!Number.isFinite(ts)) invalidTs++;
    else if (ts < cutoff) { expired++; continue; }
    const removed = sanitizeRecord(record);
    if (removed.length) {
      scrubbed++;
      for (const item of removed) {
        if (item.startsWith('props.')) bump(removedProps, item.slice(6));
        else bump(removedTopLevel, item.slice(6));
      }
    }
    output.push(JSON.stringify(record));
  }

  const text = output.length ? output.join('\n') + '\n' : '';
  const stats = {
    file,
    dryRun: !options.apply,
    retentionDays: options.retentionDays,
    now: new Date(options.now).toISOString(),
    eventsBefore: parsed.length,
    eventsAfter: output.length,
    expiredRemoved: expired,
    eventsScrubbed: scrubbed,
    invalidTimestamps: invalidTs,
    removedTopLevelFields: removedTopLevel,
    removedProfileFields: removedProps,
    bytesBefore: Buffer.byteLength(source, 'utf8'),
    bytesAfter: Buffer.byteLength(text, 'utf8'),
    note: options.apply ? 'файл изменён' : 'dry-run: файл не изменён; для записи добавьте --apply'
  };
  return { text, stats, options };
}

function applyAtomically(file, text, initialStat) {
  const nowStat = statSync(file);
  if (nowStat.size !== initialStat.size || nowStat.mtimeMs !== initialStat.mtimeMs) {
    throw new Error('файл изменился во время работы; запись отменена, остановите сервис и повторите');
  }
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(tmp, text, { encoding: 'utf8', mode: initialStat.mode & 0o777 });
    const fd = openSync(tmp, 'r+');
    try { fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, file);
  } catch (e) {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
    throw e;
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.file) { usage(); process.exit(args.help ? 0 : 2); }

  const file = resolve(String(args.file));
  if (!existsSync(file)) {
    console.error('Файл не найден: ' + file);
    process.exit(1);
  }
  const retentionDays = args['retention-days'] === undefined
    ? DEFAULT_RETENTION_DAYS
    : Number(args['retention-days']);
  if (!Number.isFinite(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    console.error('--retention-days должно быть числом от 1 до 3650');
    process.exit(2);
  }
  const now = args.now ? Date.parse(String(args.now)) : Date.now();
  if (!Number.isFinite(now)) {
    console.error('--now должно быть корректной датой ISO 8601');
    process.exit(2);
  }

  const initialStat = statSync(file);
  const { text, stats } = prepare(file, {
    now, retentionDays, apply: args.apply === true
  });
  if (args.apply === true) applyAtomically(file, text, initialStat);
  console.log(JSON.stringify(stats, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
