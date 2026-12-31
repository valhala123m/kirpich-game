#!/usr/bin/env node
/*
 * Настройка TOTP для админки «Кирпича».
 * Секрет показывается только при setup — сохраните его в менеджере паролей
 * и добавьте в приложение-аутентификатор (ручной ввод ключа или QR из URI).
 */
import { readFileSync } from 'node:fs';
import { normalizeBase32, generateTotpSecret, otpauthUri, totpCode } from '../analytics/totp.mjs';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { out[a.slice(2)] = next; i++; }
    else out[a.slice(2)] = true;
  }
  return out;
}

function usage() {
  console.log(`TOTP для админки «Кирпича»

  node tools/totp.mjs setup [--account admin] [--issuer Kirpich]
      Сгенерировать секрет и otpauth:// URI. Секрет показывается один раз.

  node tools/totp.mjs code --secret <BASE32>
  node tools/totp.mjs code --env-file <файл>
      Показать текущий 6-значный код. В файле ищется строка ADMIN_TOTP_SECRET=...

  Секрет хранится только в /etc/kirpich-analytics/kirpich.env (ADMIN_TOTP_SECRET),
  а не в git. Для автоматизации скриптов можно задать отдельный ADMIN_API_TOKEN.`);
}

function secretFromEnvFile(path) {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const m = /^\s*(?:export\s+)?ADMIN_TOTP_SECRET\s*=\s*(.+?)\s*$/.exec(line);
    if (m) return m[1].replace(/^['"]|['"]$/g, '');
  }
  throw new Error('ADMIN_TOTP_SECRET не найден в файле');
}

const args = parseArgs(process.argv.slice(2));
if (args.help || process.argv.length < 3) { usage(); process.exit(process.argv.length < 3 ? 2 : 0); }

try {
  if (process.argv[2] === 'setup') {
    const secret = generateTotpSecret();
    const uri = otpauthUri({ secret, account: args.account || 'admin', issuer: args.issuer || 'Kirpich' });
    console.log('TOTP-секрет (добавьте в приложение-аутентификатор вручную):');
    console.log(secret);
    console.log('');
    console.log('otpauth:// URI:');
    console.log(uri);
    process.exit(0);
  }
  if (process.argv[2] === 'code') {
    let secret = args.secret;
    if (!secret && args['env-file']) secret = secretFromEnvFile(String(args['env-file']));
    if (!secret) throw new Error('нужен --secret или --env-file');
    normalizeBase32(secret);
    const { code } = totpCode(secret);
    console.log(code);
    process.exit(0);
  }
  usage();
  process.exit(2);
} catch (e) {
  console.error(String(e.message || e));
  process.exit(1);
}
