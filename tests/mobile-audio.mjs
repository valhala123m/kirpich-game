// Строгая мобильная проверка звука: Chrome запущен БЕЗ поблажки autoplay
// (--autoplay-policy=no-user-gesture-required отсутствует), только настоящие touch-тапы.
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

mkdirSync('tests/shots', { recursive: true });
const browser = await launch({ width: 390, height: 844, dpr: 2, port: 9347, mobile: true, requireGesture: true });
let failures = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
};
const snap = () => browser.eval('window.__brickGame.snapshot()');
let touchId = 1;
const tap = async (sel) => {
  const p = await browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (!p) throw new Error('no element ' + sel);
  const id = touchId++;
  const point = { x: p.x, y: p.y, id, radiusX: 5, radiusY: 5, force: 1 };
  await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await sleep(45);
  await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};

try {
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*kirpich.zakenl2valakas.xyz/collect*', '*ipwho.is*'] });
  await browser.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  // В Chrome нет AudioSession API, поэтому подставляем объект-заглушку и проверяем,
  // что игра выставляет type='playback' (режим как у YouTube, игнорирует «Без звука» на iOS).
  await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: "if (!('audioSession' in navigator)) Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' }, configurable: true });" });
  await browser.goto();
  await sleep(900);

  let s = await snap();
  check('до касания звука нет: телефону нужен жест, аудиосессия ещё auto', s.audio.context === 'none' && s.audio.musicReady === false && s.audio.audioSession === 'auto' && s.state === 'menu', s.audio);

  // 1. Первое касание — кнопка «Гардероб»: музыка должна запуститься уже здесь.
  await tap('#btnWardrobe');
  // resume() после жеста может завершиться асинхронно; ждём состояние, а не
  // фиксированную задержку (на медленном runner 550 мс иногда не хватало).
  {
    const t0 = Date.now();
    do {
      s = await snap();
      if (s.audio.context === 'running') break;
      await sleep(80);
    } while (Date.now() - t0 < 2500);
  }
  await sleep(120);
  s = await snap();
  check('первый touch-тап по «Гардероб» открывает меню, запускает музыку и режим playback', s.ui.wardrobeOpen === true && s.audio.context === 'running' && s.audio.primed === true && s.audio.musicReady === true && s.audio.audioSession === 'playback' && s.audio.lastMusicState === 'menu' && s.audio.musicLevel === 0.82 && s.audio.barsScheduled >= 1 && s.audio.notesScheduled >= 20, { state: s.state, ...s.audio });
  await browser.shot('tests/shots/mobile-audio-menu.png');
  await tap('#btnWardrobeDone');
  await sleep(400);

  // 2. Автоигрок и тап по «В первый полёт!» — музыка переходит в бодрый режим полёта.
  await browser.eval(`(() => {
    window.__auto = setInterval(() => {
      const g = window.__brickGame; const s = g.snapshot(); if (s.state !== 'playing') return;
      let o = null; for (const c of s.obstacles) { if (c.x + c.w > s.player.x - 26) { o = c; break; } }
      const target = o ? o.laneY : Math.round(s.layout.worldH * 0.46); const off = o && o.type === 'pigeon' ? 28 : 16;
      if (s.player.y > target + off && s.player.vy > -110) g.flap();
    }, 8); return true;
  })()`);
  await tap('#btnStart');
  await sleep(1900);
  s = await snap();
  check('в полёте на телефоне музыка играет и такты продолжают планироваться', s.state === 'playing' && s.audio.context === 'running' && s.audio.lastMusicState === 'playing' && s.audio.musicLevel === 0.82 && s.audio.barsScheduled >= 2 && s.audio.notesScheduled >= 44, { state: s.state, score: s.score, ...s.audio });
  await browser.shot('tests/shots/mobile-audio-play.png');

  // 3. Пауза и возврат тапами: громкость музыки следует за состоянием.
  await tap('#btnPause');
  await sleep(450);
  s = await snap();
  check('пауза тапом приглушает музыку на телефоне', s.state === 'paused' && s.audio.lastMusicState === 'paused' && s.audio.musicLevel === 0.22, { state: s.state, ...s.audio });
  await tap('#btnResume');
  await sleep(260);
  s = await snap();
  check('касание «Продолжить» возвращает музыку и полёт', s.state === 'playing' && s.audio.context === 'running' && s.audio.lastMusicState === 'playing' && s.audio.musicLevel === 0.82, { state: s.state, ...s.audio });

  // 4. AudioSession: проверяем на паузе (мир замер, автоигрок не мешает).
  await tap('#btnPause');
  await sleep(300);
  s = await snap();
  check('на паузе аудиосессия остаётся playback, звук приглушён', s.state === 'paused' && s.audio.audioSession === 'playback' && s.audio.lastMusicState === 'paused' && s.audio.musicLevel === 0.22, { state: s.state, ...s.audio });
  await tap('#btnMute');
  await sleep(220);
  s = await snap();
  check('mute возвращает аудиосессию в auto и выключает звук', s.audio.muted === true && s.audio.audioSession === 'auto', s.audio);
  await tap('#btnMute');
  await sleep(380);
  s = await snap();
  check('включение звука возвращает сессию playback и музыку', s.audio.muted === false && s.audio.audioSession === 'playback' && s.state === 'paused' && s.audio.lastMusicState === 'paused' && s.audio.barsScheduled >= 1, { state: s.state, ...s.audio });

  check('на телефоне нет ошибок JS', browser.errors.length === 0, browser.errors);
  console.log(failures === 0 ? '\nMOBILE AUDIO CHECKS PASSED' : `\n${failures} MOBILE AUDIO CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('MOBILE AUDIO TEST ABORTED:', e);
  console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  await browser.close();
}
