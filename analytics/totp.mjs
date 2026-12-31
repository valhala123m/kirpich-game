import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function normalizeBase32(secret) {
  const s = String(secret || '').toUpperCase().replace(/[\s=-]+/g, '');
  if (s.length < 16 || !/^[A-Z2-7]+$/.test(s)) {
    throw new Error('Некорректный base32-секрет TOTP (нужно не меньше 16 символов A–Z и 2–7)');
  }
  return s;
}

export function generateTotpSecret(bytes = 20) {
  const raw = randomBytes(bytes);
  let buffer = 0;
  let bits = 0;
  let out = '';
  for (const byte of raw) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(buffer >>> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += BASE32[(buffer << (5 - bits)) & 31];
  return out;
}

function decodeBase32(secret) {
  const s = normalizeBase32(secret);
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of s) {
    const value = BASE32.indexOf(ch);
    if (value < 0) throw new Error('Некорректный base32-секрет TOTP');
    buffer = (buffer << 5) | value;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >>> bits) & 255);
      buffer &= (1 << bits) - 1;
    }
  }
  return Buffer.from(bytes);
}

export function totpForCounter(secret, counter, digits = 6) {
  const key = decodeBase32(secret);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', key).update(buf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % (10 ** digits)).padStart(digits, '0');
}

export function totpCode(secret, { time = Date.now(), stepSeconds = 30, digits = 6 } = {}) {
  const counter = Math.floor(time / 1000 / stepSeconds);
  return { code: totpForCounter(secret, counter, digits), counter };
}

export function verifyTotp(secret, code, { time = Date.now(), stepSeconds = 30, digits = 6, window = 1 } = {}) {
  let normalized;
  try { normalized = normalizeBase32(secret); } catch { return { ok: false, counter: null }; }
  const token = String(code == null ? '' : code).replace(/\s+/g, '');
  if (!new RegExp('^\\d{' + digits + '}$').test(token)) return { ok: false, counter: null };
  const baseCounter = Math.floor(time / 1000 / stepSeconds);
  const expected = Buffer.from(token);
  for (let delta = -window; delta <= window; delta++) {
    const counter = baseCounter + delta;
    if (counter < 0) continue;
    const candidate = Buffer.from(totpForCounter(normalized, counter, digits));
    if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
      return { ok: true, counter };
    }
  }
  return { ok: false, counter: null };
}

export function otpauthUri({ secret, account = 'admin', issuer = 'Kirpich', digits = 6, period = 30 }) {
  const s = normalizeBase32(secret);
  const label = encodeURIComponent(issuer) + ':' + encodeURIComponent(account);
  const params = new URLSearchParams({
    secret: s,
    issuer,
    algorithm: 'SHA1',
    digits: String(digits),
    period: String(period)
  });
  return 'otpauth://totp/' + label + '?' + params.toString();
}
