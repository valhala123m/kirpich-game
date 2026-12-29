// Проверка фоновой музыки: запуск после жеста, планировщик тактов,
// громкость по состояниям (меню/полёт/пауза/поражение), mute и возврат звука.
import { launch, sleep } from './cdp.mjs';

const browser = await launch({ width: 1280, height: 960, dpr: 1, port: 9346 });
let failures = 0;
let s;
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
};
const snap = () => browser.eval('window.__brickGame.snapshot()');
const center = (sel) => browser.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const clickAt = async (x, y) => {
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
};
const clickSel = async (sel) => { const p = await center(sel); await clickAt(p.x, p.y); };
const key = async (code, k) => {
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: k, text: k.length === 1 ? k : undefined });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k });
};
const audio = async () => (await snap()).audio;

try {
  await browser.goto();
  await sleep(900);

  // 1. До жеста пользователя браузер не даёт запускать звук — музыки ещё нет.
  let a = await audio();
  check('до первого жеста звук не запускается (политика браузера)', a.context === 'none' && a.musicReady === false && a.notesScheduled === 0, a);

  // 2. Первый клик по «Гардероб» создаёт AudioContext и запускает музыку уже в меню.
  await clickSel('#btnWardrobe');
  await sleep(420);
  a = await audio();
  check('после первого клика музыка играет в меню', a.context === 'running' && a.musicReady && a.lastMusicState === 'menu' && a.musicLevel === 0.82 && a.barsScheduled >= 1 && a.notesScheduled >= 20, a);
  check('планировщик не частит: за 0,4 с запланирован один такт', a.barsScheduled === 1, { bars: a.barsScheduled, notes: a.notesScheduled });
  const menuNotes = a.notesScheduled;
  await clickSel('#btnWardrobeDone');
  await sleep(600);

  // 3. Старт полёта с автоигроком: планировщик продолжает добавлять такты и ноты.
  await browser.eval(`(() => {
    window.__auto = setInterval(() => {
      const g = window.__brickGame; const s = g.snapshot(); if (s.state !== 'playing') return;
      let o = null; for (const c of s.obstacles) { if (c.x + c.w > s.player.x - 26) { o = c; break; } }
      const target = o ? o.laneY : 330; const off = o && o.type === 'pigeon' ? 28 : 16;
      if (s.player.y > target + off && s.player.vy > -110) g.flap();
    }, 8); return true;
  })()`);
  await clickSel('#btnStart');
  await sleep(2400);
  a = await audio();
  s = await snap();
  check('в полёте музыка продолжает играть без разрыва', s.state === 'playing' && a.context === 'running' && a.lastMusicState === 'playing' && a.musicLevel === 0.82 && a.barsScheduled >= 2 && a.notesScheduled > menuNotes, { state: s.state, ...a, menuNotes });
  const playingBars = a.barsScheduled, playingNotes = a.notesScheduled;
  await sleep(2300);
  a = await audio();
  check('за 2,3 с добавляется ещё один-два такта и десятки нот', a.barsScheduled > playingBars && a.notesScheduled >= playingNotes + 20, { barsBefore: playingBars, barsAfter: a.barsScheduled, notesBefore: playingNotes, notesAfter: a.notesScheduled });

  // 4. Пауза приглушает музыку, возврат — восстанавливает громкость.
  await key('KeyP', 'p');
  await sleep(420);
  a = await audio();
  const pausedState = await snap();
  check('на паузе музыка приглушается до 0.22', pausedState.state === 'paused' && a.lastMusicState === 'paused' && a.musicLevel === 0.22, { state: pausedState.state, level: a.musicLevel, gain: a.musicGain });
  await key('KeyP', 'p');
  await sleep(320);
  a = await audio();
  check('после паузы громкость музыки возвращается к 0.82', a.lastMusicState === 'playing' && a.musicLevel === 0.82, { level: a.musicLevel, gain: a.musicGain });

  // 5. Поражение и рестарт: музыка мягче на экране поражения и снова бодрая в новом полёте.
  await browser.eval('window.__brickGame.forceDie(); true');
  await sleep(1500);
  a = await audio();
  s = await snap();
  check('на экране поражения музыка продолжает звучать тише (0.55)', s.state === 'gameover' && a.lastMusicState === 'gameover' && a.musicLevel === 0.55 && a.barsScheduled >= playingBars, { state: s.state, ...a });
  await clickSel('#btnRetry');
  await sleep(420);
  a = await audio();
  s = await snap();
  check('после «Ещё раз!» музыка снова на уровне полёта', s.state === 'playing' && a.lastMusicState === 'playing' && a.musicLevel === 0.82, { state: s.state, ...a });

  // 6. Mute останавливает планирование и звук; повторное M возвращает музыку.
  await clickSel('#btnMute');
  await sleep(120);
  a = await audio();
  const mutedBars = a.barsScheduled;
  check('кнопка звука выключает музыку (mute)', a.muted === true && a.musicLevel === 0.82, a);
  await sleep(700);
  a = await audio();
  check('пока звук выключен, новые такты не планируются', a.muted === true && a.barsScheduled === mutedBars, { before: mutedBars, after: a.barsScheduled });
  await clickSel('#btnMute');
  await sleep(450);
  a = await audio();
  check('после включения звука музыка автоматически возвращается', a.muted === false && a.context === 'running' && a.lastMusicState === 'playing' && a.barsScheduled > mutedBars && a.notesScheduled > 0, a);

  // 7. Если начать полёт с выключенным звуком, игра сама показывает подсказку.
  await clickSel('#btnMute');
  await sleep(120);
  await browser.eval('window.__brickGame.forceDie(); true');
  await sleep(1500);
  await clickSel('#btnRetry');
  await sleep(950);
  s = await snap();
  check('при выключенном звуке после старта появляется подсказка про динамик', s.ui.soundTip.includes('Звук выключен') && s.ui.soundTip.includes('динамик'), s.ui.soundTip);
  await clickSel('#btnMute');
  await sleep(280);
  s = await snap();
  check('после включения звука подсказка исчезает, музыка возвращается', s.ui.soundTip === '' && s.audio.muted === false && s.audio.lastMusicState === 'playing', { tip: s.ui.soundTip, context: s.audio.context, state: s.state });

  check('в консоли нет ошибок', browser.errors.length === 0, browser.errors);
  console.log(failures === 0 ? '\nMUSIC CHECKS PASSED' : `\n${failures} MUSIC CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('MUSIC TEST ABORTED:', e);
  console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  await browser.close();
}
