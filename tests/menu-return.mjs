// Версия 1.6.1: из экрана поражения и из паузы можно вернуться в главное меню.
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

mkdirSync('tests/shots', { recursive: true });
const browser = await launch({ width: 1280, height: 960, dpr: 1, port: 9350 });
const snap = () => browser.eval('window.__brickGame.snapshot()');
let failures = 0;
function check(name, cond, extra) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
}
const centerOf = (sel) => browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const clickEl = async (sel) => {
  const p = await centerOf(sel);
  if (!p) throw new Error('no element ' + sel);
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
};
const visible = (sel) => browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('.is-hidden'); })()`);
const waitState = async (wanted, timeout = 7000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await snap();
    if (typeof wanted === 'function' ? wanted(s) : wanted.includes(s.state)) return s;
    await sleep(50);
  }
  throw new Error('wait timeout, state=' + (await snap()).state);
};

try {
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*kirpich.zakenl2valakas.xyz*', '*ipwho.is*'] });
  await browser.goto();
  await sleep(600);
  let s = await snap();
  check('стартовая версия 1.7.0: кнопки «В меню» скрыты вместе с экранами', s.state === 'menu' && s.ui.startVisible && !(await visible('#btnMenu')) && !(await visible('#btnPauseMenu')) && (await browser.eval("document.querySelector('.build-line').textContent.includes('1.7.0')")) === true);

  // 1. Экран поражения: кнопка «В меню» и Escape.
  await browser.eval('window.__brickGame.setDebugSeed(7); window.__brickGame.start(); true');
  await sleep(180);
  await browser.eval("window.__brickGame.forceDie('ground'); true");
  s = await waitState(['gameover']);
  await sleep(520);
  s = await snap();
  check('после падения видны обе кнопки: «Ещё раз!» и «В меню»', s.state === 'gameover' && s.ui.overVisible && (await visible('#btnRetry')) && (await visible('#btnMenu')) && !(await visible('#btnPauseMenu')), { state: s.state, over: s.ui.overVisible });
  await browser.shot('tests/shots/menu-return-gameover.png');
  const coinsBefore = s.coins;
  const bestBefore = s.best;
  await browser.key('Escape', 'Escape');
  await sleep(480);
  s = await snap();
  check('Escape на экране поражения возвращает в главное меню', s.state === 'menu' && s.ui.startVisible && !s.ui.overVisible && s.score === 0 && s.obstacles.length === 0 && s.player.deadEyes === false, { state: s.state, score: s.score, obstacles: s.obstacles.length });
  check('после возврата сохранены рекорд и кирпичики', s.best === bestBefore && s.coins === coinsBefore && s.coins >= 5 && s.ui.menuCoins === String(s.coins), { best: s.best, coins: s.coins, menuCoins: s.ui.menuCoins });
  await browser.shot('tests/shots/menu-return-menu.png');

  // 2. Из меню после возврата открывается мастерская с актуальным кошельком.
  await clickEl('#btnWardrobe');
  await sleep(450);
  s = await snap();
  check('из меню после возврата открывается мастерская, кошелёк актуален', s.ui.wardrobeOpen && s.ui.coinBalance === String(s.coins) && s.ui.wardrobeVisible);
  await browser.key('Escape', 'Escape');
  await sleep(380);
  s = await snap();
  check('Escape закрывает мастерскую и оставляет меню', s.ui.wardrobeOpen === false && s.ui.startVisible && s.state === 'menu');

  // 3. Пауза: кнопка «В меню» прекращает полёт и возвращает меню без начисления награды.
  await clickEl('#btnStart');
  await sleep(300);
  s = await snap();
  if (s.state !== 'playing') throw new Error('play did not start');
  await clickEl('#btnPause');
  await sleep(380);
  s = await snap();
  check('на паузе видна кнопка «В меню»', s.state === 'paused' && s.ui.pauseVisible && (await visible('#btnPauseMenu')) && (await visible('#btnResume')));
  const coinsPaused = s.coins;
  await clickEl('#btnPauseMenu');
  await sleep(480);
  s = await snap();
  check('«В меню» из паузы возвращает меню и отменяет незавершённый полёт', s.state === 'menu' && s.ui.startVisible && !s.ui.pauseVisible && !s.ui.pauseBtnVisible && s.score === 0 && s.obstacles.length === 0 && s.coins === coinsPaused, { state: s.state, coins: s.coins, score: s.score, obstacles: s.obstacles.length });
  await browser.shot('tests/shots/menu-return-pause-to-menu.png');

  // 4. Обычный путь «Ещё раз!» и кнопка паузы не сломались.
  await clickEl('#btnStart');
  await sleep(240);
  await clickEl('#btnPause');
  await sleep(240);
  s = await snap();
  await clickEl('#btnResume');
  await sleep(240);
  s = await snap();
  check('«Продолжить» по-прежнему возвращает в полёт', s.state === 'playing' && !s.ui.pauseVisible && s.obstacles.length > 0, { state: s.state });
  await browser.eval("window.__brickGame.forceDie('ground'); true");
  s = await waitState(['gameover']);
  await sleep(500);
  await clickEl('#btnMenu');
  await sleep(480);
  s = await snap();
  check('кнопка «В меню» с экрана поражения возвращает меню по клику; дневной бонус не дублируется', s.state === 'menu' && s.ui.startVisible && !s.ui.overVisible && s.coins === coinsPaused, { state: s.state, coins: s.coins });
  check('после возврата в меню снова можно начать полёт', (await (async () => { await clickEl('#btnStart'); await sleep(260); const cur = await snap(); return cur.state === 'playing'; })()) === true);
  check('нет ошибок JS', browser.errors.length === 0, browser.errors);
  console.log(failures === 0 ? '\nMENU RETURN CHECKS PASSED' : `\n${failures} MENU RETURN CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('MENU RETURN TEST ABORTED:', e);
  console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  await browser.close();
}
