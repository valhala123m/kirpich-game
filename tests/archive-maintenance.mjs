import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const TOOL = join(ROOT, 'tools', 'analytics-archive-maintenance.mjs');
const dir = mkdtempSync(join(tmpdir(), 'kirpich-archive-'));
const file = join(dir, 'events.jsonl');
let failures = 0;

function check(name, ok, detail) {
  if (ok) console.log('PASS ', name, detail === undefined ? '' : JSON.stringify(detail));
  else { failures++; console.log('FAIL ', name, detail === undefined ? '' : JSON.stringify(detail)); }
}
function run(args) {
  const r = spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* ошибка ниже */ }
  return { code: r.status, json, stderr: r.stderr || '', spawnError: r.error ? r.error.message : '' };
}

try {
  const now = Date.parse('2026-12-31T12:00:00Z');
  const day = 24 * 3600 * 1000;
  const old = {
    id: 'e-old', name: 'app_open', ts: now - 10 * day, install: 'p-oldplayer0001',
    session: 's-oldsession01', game: '1.6.1', schema: 5, receivedAt: now - 10 * day,
    net: { ip: '203.0.113.10', country: 'XX', city: 'Тестовск' },
    props: {
      os: 'Windows 10/11', browser: 'Chrome', shell: 'браузер', language: 'ru-RU',
      locale: 'ru-RU', reducedMotion: false, mobile: false, deviceKind: 'desktop',
      newInstall: true, firstSeenAt: '2026-12-20T00:00:00.000Z', installSource: 'direct',
      net: { ip: '203.0.113.10', city: 'Тестовск', latitude: 1.25, longitude: 2.5 },
      gpu: { vendor: 'TestGPU', renderer: 'TestRenderer' },
      webgpu: { vendor: 'TestWebGPU' },
      clientHints: { platformVersion: '15.0.0' },
      battery: { levelPercent: 50 },
      connection: { effectiveType: '4g' },
      cookies: { names: ['kirpich_player_id'] },
      timezone: 'Europe/Kyiv', screen: '1920×1080', userAgent: 'TestAgent/1.0',
      cores: 8, memoryGb: 16, platform: 'Win32', arch: 'x86', languages: ['ru-RU'],
      extraTopLevel: 'неизвестное поле'
    },
    unknownTopLevel: { hidden: '203.0.113.10' }
  };
  const fresh = {
    id: 'e-fresh', name: 'game_over', ts: now - day, install: 'p-oldplayer0001',
    session: 's-oldsession01', game: '1.7.1', schema: 5, receivedAt: now - day,
    props: { score: 12, cause: 'building', flaps: 9, durationMs: 5200 }
  };
  const minimalProfile = {
    id: 'e-open', name: 'app_open', ts: now - 2 * day, install: 'p-newplayer0002',
    session: 's-newsession02', game: '1.7.1', schema: 5, receivedAt: now - 2 * day,
    props: {
      os: 'Android', browser: 'Chrome', shell: 'браузер', language: 'ru-RU',
      locale: 'ru-RU', reducedMotion: false, mobile: true, deviceKind: 'mobile',
      newInstall: false, firstSeenAt: '2026-12-28T00:00:00.000Z', installSource: 'web'
    }
  };
  const expired = {
    id: 'e-expired', name: 'game_start', ts: now - 120 * day, install: 'p-expired0003',
    session: 's-expired0003', game: '1.5', schema: 2, receivedAt: now - 120 * day,
    props: { attempt: 1, restart: false, screen: '800×600' }
  };
  writeFileSync(file, [old, fresh, minimalProfile, expired].map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
  const before = readFileSync(file, 'utf8');

  const dry = run(['--file', file, '--now', new Date(now).toISOString(), '--retention-days', '90']);
  check('dry-run: код 0 и отчёт', dry.code === 0 && dry.json && dry.json.dryRun === true, { code: dry.code, stderr: dry.stderr.slice(0, 200), spawnError: dry.spawnError });
  check('dry-run: 4 события до, 3 после', dry.json && dry.json.eventsBefore === 4 && dry.json.eventsAfter === 3 && dry.json.expiredRemoved === 1, dry.json);
  check('dry-run: файл не изменён', readFileSync(file, 'utf8') === before);
  check('dry-run: старые поля перечислены, значения не печатаются', dry.json &&
    dry.json.eventsScrubbed === 1 &&
    dry.json.removedTopLevelFields.net === 1 &&
    dry.json.removedProfileFields.net === 1 &&
    dry.json.removedProfileFields.gpu === 1 &&
    dry.json.removedProfileFields.clientHints === 1 &&
    !JSON.stringify(dry.json).includes('203.0.113.10') && !JSON.stringify(dry.json).includes('TestGPU'));

  const applied = run(['--file', file, '--now', new Date(now).toISOString(), '--retention-days', '90', '--apply']);
  const lines = readFileSync(file, 'utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l));
  check('apply: код 0 и 3 записи', applied.code === 0 && lines.length === 3 && applied.json && applied.json.dryRun === false, { code: applied.code, lines: lines.length, stderr: applied.stderr.slice(0, 200), spawnError: applied.spawnError });
  check('apply: просроченное событие удалено', !lines.some((e) => e.id === 'e-expired'));
  const oldAfter = lines.find((e) => e.id === 'e-old');
  check('apply: net и fingerprint-поля удалены', oldAfter && !('net' in oldAfter) && !('gpu' in oldAfter.props) &&
    !('webgpu' in oldAfter.props) && !('clientHints' in oldAfter.props) && !('timezone' in oldAfter.props) &&
    !('screen' in oldAfter.props) && !('userAgent' in oldAfter.props) && !('unknownTopLevel' in oldAfter) &&
    !JSON.stringify(oldAfter).includes('203.0.113.10') && !JSON.stringify(oldAfter).includes('Тестовск'));
  const keep = oldAfter && ['os', 'browser', 'shell', 'language', 'locale', 'reducedMotion',
    'mobile', 'deviceKind', 'newInstall', 'firstSeenAt', 'installSource'].every((k) => oldAfter.props[k] !== undefined);
  check('apply: минимальный профиль сохранён', keep, oldAfter && oldAfter.props);
  check('apply: новые события не пострадали', lines.find((e) => e.id === 'e-fresh').props.score === 12 &&
    lines.find((e) => e.id === 'e-open').props.deviceKind === 'mobile');

  const afterFirst = readFileSync(file, 'utf8');
  const again = run(['--file', file, '--now', new Date(now).toISOString(), '--retention-days', '90', '--apply']);
  check('повторный запуск идемпотентен', again.code === 0 && readFileSync(file, 'utf8') === afterFirst &&
    again.json.eventsScrubbed === 0 && again.json.expiredRemoved === 0, again.json);

  const badFile = join(dir, 'bad.jsonl');
  writeFileSync(badFile, '{"id":"ok","ts":1}\n{битая строка\n', 'utf8');
  const badBefore = readFileSync(badFile, 'utf8');
  const bad = run(['--file', badFile, '--apply']);
  check('битый JSON: ошибка и файл не тронут', bad.code !== 0 && readFileSync(badFile, 'utf8') === badBefore, { code: bad.code, stderr: bad.stderr.slice(0, 160), spawnError: bad.spawnError });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures === 0 ? '\nARCHIVE MAINTENANCE PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exitCode = failures === 0 ? 0 : 1;
