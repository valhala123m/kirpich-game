// Эмуляция смартфона 390×844 @2x: новые экраны, сенсорные тапы, пауза и полёт.
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const out = 'tests/shots';
mkdirSync(out, { recursive: true });
const browser = await launch({ width: 390, height: 844, dpr: 2, port: 9338, mobile: true });
const snap = () => browser.eval('window.__brickGame.snapshot()');
let touchId = 1;
const tapPoint = async (x, y) => {
  const id = touchId++;
  await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id, radiusX: 4, radiusY: 4, force: 1 }] });
  await sleep(35);
  await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const centerOf = (sel) => browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const tap = async (sel) => {
  const p = await centerOf(sel);
  if (!p) throw new Error('no element ' + sel);
  await tapPoint(p.x, p.y);
};
const installAuto = () => browser.eval(`(() => {
  if (window.__auto) clearInterval(window.__auto);
  window.__auto = setInterval(() => {
    const g = window.__brickGame; if (!g) return;
    const s = g.snapshot(); if (s.state !== 'playing') return;
    let o = null;
    for (const c of s.obstacles) { if (c.x + c.w > s.player.x - 26) { o = c; break; } }
    const target = o ? o.laneY : Math.round(s.layout.worldH * 0.46);
    const off = o && o.type === 'pigeon' ? 28 : 16;
    if (s.player.y > target + off && s.player.vy > -110) g.flap();
  }, 8);
  return true;
})()`);
const stopAuto = () => browser.eval('window.__auto && clearInterval(window.__auto); true');
let failures = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
};

try {
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*kirpich.zelenl2valakas.xyz*', '*kirpich.zakenl2valakas.xyz*', '*ipwho.is*'] });
  await browser.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await browser.goto();
  await sleep(600);

  let s = await snap();
  const dims = await browser.eval('(() => { const r = document.getElementById("stage").getBoundingClientRect(); const c = document.getElementById("game"); return { stage: { w: r.width, h: r.height }, canvas: { w: c.width, h: c.height }, scrollW: document.documentElement.scrollWidth, innerW: innerWidth, innerH: innerHeight }; })()');
  console.log('mobile layout:', JSON.stringify(s.layout));
  console.log('mobile dims:', JSON.stringify(dims));
  check('мир выше 720 на вытянутом экране, канвас во весь экран', s.layout.worldH === 1039 && s.layout.groundY === 959 && Math.abs(dims.stage.w - 390) < 1 && Math.abs(dims.stage.h - 844) < 1, dims);
  await browser.shot(`${out}/m01-menu.png`);

  // --- Гардероб и достижения на смартфоне ---
  await tap('#btnWardrobe');
  await sleep(480);
  s = await snap();
  const mobWardrobe = await browser.eval(`(() => {
    const card = document.querySelector('.collection-card').getBoundingClientRect();
    const grid = document.getElementById('skinGrid');
    return { open: !document.getElementById('screenWardrobe').classList.contains('is-hidden'), cards: grid.children.length, gridScrollable: grid.scrollHeight > grid.clientHeight + 2, card: { top: Math.round(card.top), bottom: Math.round(card.bottom) }, vh: innerHeight };
  })()`);
  check('мастерская открывается тапом и помещается на экране', s.ui.wardrobeOpen && s.ui.wardrobeVisible && mobWardrobe.cards === 9 && mobWardrobe.card.top >= 0 && mobWardrobe.card.bottom <= mobWardrobe.vh, mobWardrobe);
  await browser.shot(`${out}/m07-wardrobe-mobile.png`);
  await tap('.shop-tab[data-tab="accessories"]');
  await sleep(320);
  s = await snap();
  const mobAcc = await browser.eval(`(() => {
    const cards = Array.from(document.querySelectorAll('#skinGrid .skin-card'));
    const card = document.querySelector('.collection-card').getBoundingClientRect();
    return { count: cards.length, lastBottom: Math.round(cards[cards.length - 1].getBoundingClientRect().bottom), cardBottom: Math.round(card.bottom), vh: innerHeight, hint: document.getElementById('wardrobeHint').textContent };
  })()`);
  check('на телефоне тапом открываются аксессуары: 4 карточки и подсказка', s.shopTab === 'accessories' && mobAcc.count === 4 && mobAcc.lastBottom <= mobAcc.cardBottom && mobAcc.hint.includes('Аксессуары'), { shopTab: s.shopTab, ...mobAcc });
  await browser.shot(`${out}/m07b-accessories-mobile.png`);
  await tap('.shop-tab[data-tab="trails"]');
  await sleep(300);
  s = await snap();
  check('на телефоне тапом открываются следы: 3 карточки', s.shopTab === 'trails' && (await browser.eval("document.querySelectorAll('#skinGrid .skin-card').length")) === 3, s.shopTab);
  await tap('.shop-tab[data-tab="skins"]');
  await sleep(280);
  await tap('#btnWardrobeClose');
  await sleep(380);
  s = await snap();
  check('крестик закрывает гардероб тапом', !s.ui.wardrobeOpen && s.ui.startVisible);

  await tap('#btnAwards');
  await sleep(480);
  s = await snap();
  const mobAwards = await browser.eval(`(() => {
    const card = document.querySelector('#screenAwards .collection-card').getBoundingClientRect();
    const list = document.getElementById('achList');
    const last = list.lastElementChild.getBoundingClientRect();
    const btn = document.getElementById('btnAwardsDone').getBoundingClientRect();
    return { rows: list.children.length, listScrollable: list.scrollHeight > list.clientHeight + 2, cardTop: Math.round(card.top), cardBottom: Math.round(card.bottom), lastBottom: Math.round(last.bottom), btnTop: Math.round(btn.top), btnBottom: Math.round(btn.bottom), vh: innerHeight };
  })()`);
  check('достижения открываются тапом, 10 строк и кнопка внутри экрана', s.ui.awardsOpen && s.ui.awardsVisible && mobAwards.rows === 10 && mobAwards.lastBottom <= mobAwards.btnTop + 1 && mobAwards.btnBottom <= mobAwards.vh, mobAwards);
  await browser.shot(`${out}/m08-awards-mobile.png`);
  await tap('#btnAwardsDone');
  await sleep(380);
  s = await snap();
  check('кнопка «Здорово!» закрывает достижения', !s.ui.awardsOpen && s.ui.startVisible);

  // --- Полёт и тапы ---
  await browser.eval('window.__brickGame.setDebugSeed(7); true');
  await tap('#btnStart');
  await sleep(160);
  s = await snap();
  check('тап по «В первый полёт!» запускает игру', s.state === 'playing' && s.score === 0);
  const beforeTap = s.player.vy;
  await browser.eval('window.__ev = []; window.addEventListener("pointerdown", (e) => window.__ev.push(e.pointerType + ":" + e.target.tagName), true); true');
  await tapPoint(195, 430);
  await sleep(35);
  s = await snap();
  const fieldEvents = await browser.eval('window.__ev');
  check('тап по игровому полю — взмах верёвочками', s.state === 'playing' && fieldEvents.some((e) => e === 'touch:CANVAS') && s.player.vy < beforeTap - 30, { before: Math.round(beforeTap), after: Math.round(s.player.vy), events: fieldEvents });
  await installAuto();
  await sleep(3600);
  await browser.shot(`${out}/m02-play.png`);
  s = await snap();
  console.log('mobile playing:', JSON.stringify({ state: s.state, score: s.score, worldH: s.layout.worldH, ground: s.layout.groundY, activeSkin: s.activeSkin }));
  check('игра идёт, автоигрок набрал очки', s.state === 'playing' && s.score >= 1, { score: s.score });

  // Пауза тапом: автоигрок всё ещё работает и сам замрёт, когда игра встанет на паузу.
  await tap('#btnPause');
  await sleep(420);
  const paused = await snap();
  check('тап по «Ⅱ» ставит на паузу', paused.state === 'paused' && paused.ui.pauseVisible && !paused.ui.pauseBtnVisible);
  await browser.shot(`${out}/m05-pause.png`);
  await tap('#btnResume');
  await sleep(240);
  s = await snap();
  check('тап по «Продолжить» возвращает в игру', s.state === 'playing' && !s.ui.pauseVisible);

  // --- Скриншот голубя (и белья, если успеет появиться до конца кадра) ---
  const seen = new Set();
  for (let i = 0; i < 360 && !seen.has('pigeon'); i++) {
    s = await snap();
    if (s.state !== 'playing') break;
    if (!seen.has('pigeon')) {
      const pig = s.obstacles.find((o) => o.type === 'pigeon' && o.x > 140 && o.x < 380);
      if (pig) { seen.add('pigeon'); await browser.shot(`${out}/m03-pigeon.png`); console.log('shot: pigeon at score', s.score); }
    }
    if (!seen.has('laundry')) {
      const lau = s.obstacles.find((o) => o.type === 'laundry' && o.x > 120 && o.x < 380);
      if (lau) { seen.add('laundry'); await browser.shot(`${out}/m04-laundry.png`); console.log('shot: laundry at score', s.score); }
    }
    await sleep(60);
  }
  check('на мобильном автоигрок дошёл до голубя', seen.has('pigeon'), [...seen]);

  // --- Экран поражения ---
  await stopAuto();
  await sleep(1400);
  for (let i = 0; i < 100; i++) {
    s = await snap();
    if (s.state === 'gameover') break;
    await sleep(60);
  }
  await sleep(650);
  await browser.shot(`${out}/m06-gameover.png`);
  check('экран поражения с причиной, медалями и разблокировкой облика', s.state === 'gameover' && s.ui.overVisible && s.ui.deathCause.length > 10 && s.ui.medals.length >= 1 && s.ui.overUnlock.includes('Силикатный'), { score: s.score, cause: s.ui.deathCause, medals: s.ui.medals, unlock: s.ui.overUnlock });
  await tap('#btnMenu');
  await sleep(480);
  s = await snap();
  check('тап «В меню» с экрана поражения возвращает в главное меню с заработанными кирпичиками', s.state === 'menu' && s.ui.startVisible && !s.ui.overVisible && s.best >= 6 && s.coins >= 16 && s.ui.menuCoins === String(s.coins) && s.obstacles.length === 0, { state: s.state, best: s.best, coins: s.coins, obstacles: s.obstacles.length });
  await browser.shot(`${out}/m06b-menu-after-gameover.png`);
  await tap('#btnWardrobe');
  await sleep(480);
  s = await snap();
  check('после возврата из полёта мастерская открывается тапом и показывает кошелёк', s.ui.wardrobeOpen && s.ui.wardrobeVisible && s.ui.coinBalance === String(s.coins) && s.coins >= 16 && s.ui.skinCount === '2/9', { tab: s.ui.shopTab, wallet: s.ui.coinBalance, skinCount: s.ui.skinCount });
  console.log('page errors:', JSON.stringify(browser.errors));
  console.log(failures === 0 ? '\nMOBILE CHECKS PASSED' : `\n${failures} MOBILE CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('MOBILE TEST ABORTED:', e);
  console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  await browser.close();
}
