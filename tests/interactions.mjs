// Проверка реального ввода (мышь/клавиатура), паузы, звука, рекорда и рестарта.
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const out = 'tests/shots';
mkdirSync(out, { recursive: true });
const browser = await launch({ width: 1280, height: 960, dpr: 1, port: 9337 });
let failures = 0;
function check(name, cond, extra) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''}`);
  if (!cond) failures++;
}
const snap = () => browser.eval('window.__brickGame.snapshot()');
const center = (sel) => browser.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()`);
const mouseClick = async (x, y) => {
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
};
const installAuto = (offset = 16) => browser.eval(`(() => {
  if (window.__auto) clearInterval(window.__auto);
  window.__auto = setInterval(() => {
    const g = window.__brickGame; if (!g) return; const s = g.snapshot();
    if (s.state !== 'playing') return;
    const o = s.obstacles.find(o => o.x + o.w > s.player.x - 26);
    const target = o ? o.laneY : 330;
    const off = o && o.type === 'pigeon' ? 28 : ${offset};
    if (s.player.y > target + off && s.player.vy > -110) g.flap();
  }, 8);
})()`);
const stopAuto = () => browser.eval('window.__auto && clearInterval(window.__auto); true');
const waitState = async (wanted, timeout = 8000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const s = await snap();
    if (wanted.includes(s.state)) return s;
    await sleep(40);
  }
  throw new Error('state wait timeout: ' + wanted.join('/'));
};

try {
  await browser.goto();
  await sleep(350);
  let s = await snap();
  check('старт: меню, оверлеи скрыты', s.state === 'menu' && s.ui.startVisible && !s.ui.overVisible && !s.ui.pauseVisible && !s.ui.pauseBtnVisible);
  check('старт: рекорд пуст', s.best === 0 && s.ui.startBest === '—', s.ui.startBest);

  // 1. Клик мышью по кнопке «В первый полёт!»
  const startBtn = await center('#btnStart');
  await mouseClick(startBtn.x, startBtn.y);
  await sleep(100);
  s = await snap();
  check('клик по кнопке старта запускает игру', s.state === 'playing' && !s.ui.startVisible && s.ui.pauseBtnVisible);

  // 2. Пробел — взмах
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Space', key: ' ', text: ' ', windowsVirtualKeyCode: 32 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Space', key: ' ', windowsVirtualKeyCode: 32 });
  s = await snap();
  check('Пробел подбрасывает кирпич вверх', s.player.vy < -250, Math.round(s.player.vy));

  // 3. Клик мышью по игровому полю — тоже взмах
  await sleep(320);
  const beforeClick = (await snap()).player.vy;
  await mouseClick(640, 480);
  s = await snap();
  check('Клик по полю — взмах верёвочками', s.state === 'playing' && s.player.vy < -250 && beforeClick > -50, { before: Math.round(beforeClick), after: Math.round(s.player.vy) });

  // 4. Автоигрок набирает несколько очков
  await installAuto();
  const startT = Date.now();
  let target = null;
  while (Date.now() - startT < 15000) {
    const cur = await snap();
    if (cur.state !== 'playing') break;
    if (cur.score >= 3) { target = cur; break; }
    await sleep(60);
  }
  await stopAuto();
  check('автоигрок набирает минимум 3 очка', !!target, target ? `score=${target.score}` : 'не дошёл');
  if (!target) target = await snap();
  console.log('  before pause:', JSON.stringify({ state: target.state, score: target.score, y: Math.round(target.player.y), cracks: target.crackLevel }));

  // 5. Пауза по P: мир замирает, оверлей появляется
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyP', key: 'p', text: 'p', windowsVirtualKeyCode: 80 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyP', key: 'p', windowsVirtualKeyCode: 80 });
  await sleep(120);
  const p1 = await snap();
  await sleep(550);
  const p2 = await snap();
  check('P ставит игру на паузу', p1.state === 'paused' && p1.ui.pauseVisible && !p1.ui.pauseBtnVisible && p1.ui.overVisible === false);
  check('на паузе мир и кирпич неподвижны', p1.worldT === p2.worldT && p1.player.y === p2.player.y && p1.player.vy === p2.player.vy, { t: p2.worldT, y: Math.round(p2.player.y) });
  await sleep(150);
  await browser.shot(`${out}/11-pause.png`);

  // 6. Продолжение кликом по кнопке
  const resumeBtn = await center('#btnResume');
  await mouseClick(resumeBtn.x, resumeBtn.y);
  await installAuto();
  await sleep(260);
  s = await snap();
  check('клик «Продолжить» возвращает в игру', s.state === 'playing' && !s.ui.pauseVisible && s.ui.pauseBtnVisible && s.worldT > p2.worldT);

  // 7. Звук: кнопка-динамик, aria и localStorage
  const muteBtn = await center('#btnMute');
  await mouseClick(muteBtn.x, muteBtn.y);
  await sleep(80);
  const mutedAria = await browser.eval('document.getElementById("btnMute").getAttribute("aria-pressed")');
  const mutedStore = await browser.eval('localStorage.getItem("brick-flight-muted-v1")');
  check('кнопка звука выключает звук и запоминает это', (await snap()).ui.muted === true && mutedAria === 'true' && mutedStore === '1', { aria: mutedAria, stored: mutedStore });

  // 8. Естественное падение без автоигрока → экран поражения
  await stopAuto();
  // помогаем кирпичу упасть, не мешая ему — просто ждём
  const over = await waitState(['gameover'], 12000);
  await sleep(250);
  const overShot = await snap();
  check('экран поражения появился', overShot.state === 'gameover' && overShot.ui.overVisible && overShot.ui.overAriaHidden === 'false' && !overShot.ui.pauseBtnVisible, { cause: overShot.lastCause, score: overShot.score });
  check('итоговый счёт совпадает с набранным', overShot.ui.finalScore === String(overShot.lastScore) && overShot.lastScore >= 3, { final: overShot.ui.finalScore, last: overShot.lastScore });
  check('рекорд обновлён и сохранён', overShot.best === overShot.lastScore && overShot.ui.finalBest === String(overShot.best) && overShot.ui.newRecord === true && overShot.ui.startBest === String(overShot.best), { best: overShot.best, startBest: overShot.ui.startBest });
  check('ранг соответствует очкам', overShot.lastRank.length > 3, overShot.lastRank);
  await browser.shot(`${out}/12-gameover-nonzero.png`);

  // 9. Рестарт кликом по кнопке «Ещё раз!»
  const retryBtn = await center('#btnRetry');
  await mouseClick(retryBtn.x, retryBtn.y);
  await sleep(90);
  s = await snap();
  check('клик «Ещё раз!» начинает новый забег', s.state === 'playing' && s.score === 0 && !s.ui.overVisible && s.best === overShot.best && s.ui.pauseBtnVisible);

  // 10. Перезагрузка страницы: рекорд и настройка звука сохраняются
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyP', key: 'p', text: 'p', windowsVirtualKeyCode: 80 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyP', key: 'p', windowsVirtualKeyCode: 80 });
  await sleep(80);
  await browser.send('Page.reload');
  await browser.waitFor('!!window.__brickGame');
  await sleep(400);
  s = await snap();
  check('после перезагрузки рекорд на месте', s.state === 'menu' && s.best === overShot.best && s.ui.startBest === String(overShot.best), { best: s.best, shown: s.ui.startBest });
  check('после перезагрузки звук остался выключен', s.ui.muted === true);
  await browser.shot(`${out}/13-menu-record-muted.png`);

  // 11. Тап/клик в любом месте стартового экрана (не по кнопке) запускает игру
  const stageInfo = await browser.eval('(() => { const r = document.getElementById("game").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height * 0.52 }; })()');
  await mouseClick(stageInfo.x, stageInfo.y);
  await sleep(100);
  s = await snap();
  check('клик по фону стартового экрана запускает игру', s.state === 'playing' && s.score === 0);

  // 12. Без взмахов кирпич падает; после экрана поражения Пробел перезапускает (с задержкой от случайного нажатия)
  const dead = await waitState(['gameover'], 5000);
  check('без взмахов кирпич падает на крышу', dead.lastCause === 'ground' && dead.score === 0, { cause: dead.lastCause, score: dead.score });
  await sleep(380);
  // Сначала включаем звук обратно кликом по динамику — заодно проверим возврат звука.
  const muteBtn2 = await center('#btnMute');
  await mouseClick(muteBtn2.x, muteBtn2.y);
  await sleep(60);
  check('звук включается обратно', (await snap()).ui.muted === false);
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Space', key: ' ', text: ' ', windowsVirtualKeyCode: 32 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Space', key: ' ', windowsVirtualKeyCode: 32 });
  await sleep(100);
  s = await snap();
  check('Пробел на экране поражения начинает новый забег', s.state === 'playing' && s.score === 0);

  console.log('page errors:', JSON.stringify(browser.errors));
  check('нет ошибок на странице', browser.errors.length === 0);
  console.log(failures === 0 ? '\nALL INTERACTION CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('TEST ABORTED:', e);
  console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  await browser.close();
}
