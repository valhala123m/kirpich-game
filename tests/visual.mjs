// Делает скриншоты ключевых экранов и печатает сводку состояния.
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const out = 'tests/shots';
mkdirSync(out, { recursive: true });
const browser = await launch({ width: 1280, height: 960, dpr: 1 });
try {
  await browser.goto();
  await sleep(700);
  await browser.shot(`${out}/01-menu.png`);
  console.log('menu snapshot:', JSON.stringify(await browser.eval('window.__brickGame.snapshot()')));

  // Начинаем игру и играем автоигроком до нескольких очков.
  // Простой автоигрок: держим кирпич около центра следующего безопасного коридора.
  // Взлетаем заранее (за 63 px до цели), чтобы полный взмах укладывался в коридор.
  await browser.eval(`(() => {
    window.__brickGame.setDebugSeed(7);
    window.__brickGame.start();
    window.__auto = setInterval(() => {
      const g = window.__brickGame; const s = g.snapshot();
      if (s.state === 'playing') {
        let o = s.obstacles.find(o => o.x + o.w > s.player.x - 26);
        const target = o ? o.laneY : 330;
        const off = o && o.type === 'pigeon' ? 28 : 16;
        if (s.player.y > target + off && s.player.vy > -110) g.flap();
      }
      if (s.state === 'gameover') window.__auto && clearInterval(window.__auto);
    }, 8);
  })()`);
  await sleep(1700);
  await browser.shot(`${out}/02-play-start.png`);
  await sleep(2600);
  await browser.shot(`${out}/03-play-progress.png`);
  const mid = await browser.eval('window.__brickGame.snapshot()');
  console.log('mid snapshot:', JSON.stringify({ state: mid.state, score: mid.score, speed: mid.speed, obstacles: mid.obstacles.map(o => ({ x: Math.round(o.x), type: o.type, gap: Math.round(o.gap), top: Math.round(o.gapTop), bottom: Math.round(o.gapBottom), laneY: Math.round(o.laneY) })) }));
} finally {
  console.log('page errors:', JSON.stringify(browser.errors));
  await browser.close();
}
