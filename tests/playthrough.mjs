// Длинный прогон автоигроком: набор очков, все типы препятствий, трещины,
// экран поражения, рекорд, рестарт с клавиатуры и пауза.
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const out = 'tests/shots';
mkdirSync(out, { recursive: true });
const browser = await launch({ width: 1280, height: 960, dpr: 1 });
const log = (...a) => console.log(...a);
const snap = () => browser.eval('window.__brickGame.snapshot()');
const TARGET_SCORE = 45;
let failures = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
};

const installAutopilot = () => browser.eval(`(() => {
  if (window.__auto) clearInterval(window.__auto);
  window.__auto = setInterval(() => {
    const g = window.__brickGame; if (!g) return;
    const s = g.snapshot();
    if (s.state !== 'playing') return;
    const o = s.obstacles.find(o => o.x + o.w > s.player.x - 26);
    const target = o ? o.laneY : 330;
    const off = o && o.type === 'pigeon' ? 28 : 16;
    if (s.player.y > target + off && s.player.vy > -110) g.flap();
  }, 8);
})()`);
const stopAutopilot = () => browser.eval('window.__auto && clearInterval(window.__auto); true');

try {
  await browser.goto();
  await sleep(500);
  const menu = await snap();
  check('стартовый экран с меню', menu.state === 'menu' && menu.ui.startVisible && !menu.ui.overVisible, { version: '1.0' });

  await browser.eval('window.__brickGame.setDebugSeed(7); window.__brickGame.start(); true');
  await installAutopilot();

  const seen = new Set();
  const shots = [
    ['building', 170, 380, '04-building.png'],
    ['pigeon', 150, 400, '05-pigeon.png'],
    ['laundry', 120, 400, '06-laundry.png']
  ];
  let lastScore = -1;
  let reachedTarget = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 100000) {
    const s = await snap();
    if (s.state !== 'playing' && s.state !== 'dying') break;
    if (s.score !== lastScore) {
      lastScore = s.score;
      log(`score ${String(s.score).padStart(2)}  speed=${s.speed.toFixed(1)}  cracks=${s.crackLevel}`);
      if (s.score === 6) await browser.shot(`${out}/07-cracks.png`);
    }
    for (const [type, xmin, xmax, file] of shots) {
      if (seen.has(type)) continue;
      const o = s.obstacles.find((o) => o.type === type);
      if (o && o.x > xmin && o.x < xmax) {
        seen.add(type);
        await sleep(30);
        await browser.shot(`${out}/${file}`);
        log('  shot for', type, 'at score', s.score, 'x=', Math.round(o.x), 'gap=', Math.round(o.gap));
      }
    }
    if (s.state === 'dying' && s.dyingT > 0.25 && !seen.has('dying')) {
      seen.add('dying');
      await browser.shot(`${out}/08-dying.png`);
    }
    if (s.score >= TARGET_SCORE && s.state === 'playing') { reachedTarget = true; break; }
    await sleep(70);
  }
  if (reachedTarget) {
    log(`target score ${TARGET_SCORE} reached — отпускаем кирпич, чтобы проверить экран поражения`);
    await stopAutopilot();
    for (let i = 0; i < 120; i++) {
      const s = await snap();
      if (s.state === 'gameover') break;
      await sleep(60);
    }
  }
  await sleep(400);
  const over = await snap();
  check('набрано не меньше 40 очков', over.lastScore >= 40, { lastScore: over.lastScore, cause: over.lastCause });
  check('все три типа препятствий встретились', ['building', 'pigeon', 'laundry'].every((t) => seen.has(t)), [...seen]);
  check('трещины накапливаются с очками', over.crackLevel >= 4, { cracks: over.crackLevel });
  check('экран поражения и сохранение рекорда', over.state === 'gameover' && over.ui.overVisible && over.best === over.lastScore && over.ui.newRecord === true, { score: over.lastScore, best: over.best, rank: over.lastRank });
  await browser.shot(`${out}/09-gameover.png`);
  await stopAutopilot();

  // Рестарт с клавиатуры.
  await browser.key('Space', ' ');
  // Сразу подхватываем новый полёт автоигроком: на медленном CI между
  // перезапуском и установкой интервала кирпич успевал упасть за ~0.6 с.
  await installAutopilot();
  await sleep(150);
  const restarted = await snap();
  check('Пробел на экране поражения перезапускает игру', restarted.state === 'playing' && restarted.score === 0 && !restarted.ui.overVisible);

  // Пауза и возврат по P (с автоигроком, чтобы не упасть).
  await sleep(900);
  await browser.key('KeyP', 'p', 'p');
  await sleep(350);
  const paused = await snap();
  check('P ставит игру на паузу', paused.state === 'paused' && paused.ui.pauseVisible && !paused.ui.pauseBtnVisible);
  await browser.shot(`${out}/10-pause.png`);
  await browser.key('KeyP', 'p', 'p');
  await sleep(220);
  const resumed = await snap();
  check('повторное P возвращает в игру', resumed.state === 'playing' && !resumed.ui.pauseVisible && resumed.worldT >= paused.worldT);

  check('нет ошибок на странице', browser.errors.length === 0, browser.errors);
  console.log(failures === 0 ? '\nPLAYTHROUGH PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('TEST ABORTED:', e);
  console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  await browser.close();
}
