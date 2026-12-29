// Рисует иконку приложения в Chromium и упаковывает PNG-размеры в .ico.
import { readFileSync, writeFileSync } from 'node:fs';
import { launch, sleep } from '../tests/cdp.mjs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const sizes = [16, 24, 32, 48, 64, 128, 256];
const browser = await launch({ width: 256, height: 256, dpr: 1, port: 9340 });
const pages = {};
try {
  await browser.send('Page.navigate', { url: pathToFileURL(join(process.cwd(), 'desktop', 'icon.html')).href });
  await sleep(900);
  for (const size of sizes) {
    await browser.metrics(size, size, 1, false);
    await sleep(120);
    const r = await browser.send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, omitBackground: true,
      clip: { x: 0, y: 0, width: size, height: size, scale: 1 }
    });
    pages[size] = Buffer.from(r.data, 'base64');
    if (size === 256) writeFileSync('desktop/icon-256.png', pages[size]);
  }
} finally {
  await browser.close();
}

// Формат ICO: заголовок + записи каталога + PNG-данные (Vista+).
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
const entries = [];
let offset = 6 + sizes.length * 16;
for (const size of sizes) {
  const e = Buffer.alloc(16);
  e.writeUInt8(size >= 256 ? 0 : size, 0);
  e.writeUInt8(size >= 256 ? 0 : size, 1);
  e.writeUInt8(0, 2); e.writeUInt8(0, 3);
  e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
  e.writeUInt32LE(pages[size].length, 8);
  e.writeUInt32LE(offset, 12);
  entries.push(e);
  offset += pages[size].length;
}
const ico = Buffer.concat([header, ...entries, ...sizes.map((s) => pages[s])]);
writeFileSync('desktop/app.ico', ico);
console.log('desktop/app.ico written:', ico.length, 'bytes; sizes:', sizes.join(', '));
