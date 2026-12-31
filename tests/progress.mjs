// Обновление 2.0: гардероб, облики, медали, достижения, статистика и причины падения.
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const out = 'tests/shots';
mkdirSync(out, { recursive: true });
const browser = await launch({ width: 1280, height: 960, dpr: 1, port: 9342 });
const snap = () => browser.eval('window.__brickGame.snapshot()');
let failures = 0;
function check(name, cond, extra) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
}
const rectOf = (sel) => browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const mouseClickAt = async (x, y) => {
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
};
const clickEl = async (sel) => {
  const p = await rectOf(sel);
  if (!p) throw new Error('no element ' + sel);
  await mouseClickAt(p.x, p.y);
};
const domClick = (sel) => browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'missing'; el.click(); return 'ok'; })()`);
const reload = async () => {
  await browser.send('Page.reload');
  await sleep(650);
  await browser.waitFor('!!window.__brickGame && window.__brickGame.state === "menu"', 8000);
  await sleep(300);
};
const installAuto = () => browser.eval(`(() => {
  if (window.__auto) clearInterval(window.__auto);
  window.__auto = setInterval(() => {
    const g = window.__brickGame; if (!g) return;
    const s = g.snapshot(); if (s.state !== 'playing') return;
    let o = null;
    for (const c of s.obstacles) { if (c.x + c.w > s.player.x - 26) { o = c; break; } }
    const target = o ? o.laneY : s.player.y;
    const off = o && o.type === 'pigeon' ? 28 : 16;
    if (s.player.y > target + off && s.player.vy > -110) g.flap();
  }, 8);
  return true;
})()`);
const stopAuto = () => browser.eval('window.__auto && clearInterval(window.__auto); true');
const waitState = async (wanted, timeout = 9000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await snap();
    if (wanted.includes(s.state)) return s;
    await sleep(50);
  }
  throw new Error('waitState timeout: ' + wanted.join('/'));
};

try {
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*kirpich.zakenl2valakas.xyz*', '*ipwho.is*'] });
  await browser.goto();
  await sleep(550);

  // --- 1. Меню и пустые коллекции ---
  let s = await snap();
  check('старт: классический облик и пустой прогресс', s.state === 'menu' && s.activeSkin === 'classic' && JSON.stringify(s.unlockedSkins) === '["classic"]' && s.achievements.length === 0 && s.stats.flights === 0, { skin: s.activeSkin, unlocked: s.unlockedSkins });
  check('в меню: облики 1/9, кирпичики 0, достижения 0/10', s.ui.skinCount === '1/9' && s.ui.menuCoins === '0' && s.ui.awardsCount === '0/10' && s.coins === 0 && s.inventory.skins.length === 0);
  await browser.shot(`${out}/p00-menu-update.png`);

  // --- 2. Достижения: пустой список, прогресс, закрытие Esc ---
  await clickEl('#btnAwards');
  await sleep(420);
  s = await snap();
  let view = await browser.eval(`(() => ({
    open: !document.getElementById('screenAwards').classList.contains('is-hidden'),
    startVisible: !document.getElementById('screenStart').classList.contains('is-hidden'),
    rows: document.querySelectorAll('#achList .ach-item').length,
    unlocked: document.querySelectorAll('#achList .ach-item.is-unlocked').length,
    stats: Array.from(document.querySelectorAll('#statsGrid .stat')).map((el) => el.textContent.trim()),
    firstCrack: document.querySelector('#achList [data-ach="firstCrack"] .ach-state').textContent,
    title: document.getElementById('screenAwards').getAttribute('aria-hidden')
  }))()`);
  check('кнопка «Достижения» открывает экран с 10 достижениями', s.state === 'menu' && s.ui.awardsOpen && s.ui.awardsVisible && !s.ui.startVisible && view.open && view.title === 'false');
  check('статистика и прогресс пустые, но видны', JSON.stringify(view.stats) === JSON.stringify(['0Полётов', '0Всего очков', '0Рекорд', '1/9Обликов']) && view.rows === 10 && view.unlocked === 0 && view.firstCrack === '0/5', view);
  await browser.shot(`${out}/p02-awards-empty.png`);
  await browser.key('Escape', 'Escape');
  await sleep(380);
  s = await snap();
  check('Escape закрывает достижения и возвращает меню', s.state === 'menu' && !s.ui.awardsOpen && !s.ui.awardsVisible && s.ui.startVisible);

  // --- 3. Мастерская: 9 обликов (6 за рекорд + 3 товарных), выбор закрытого не меняет облик ---
  await clickEl('#btnWardrobe');
  await sleep(480);
  s = await snap();
  view = await browser.eval(`(() => ({
    cards: Array.from(document.querySelectorAll('#skinGrid .skin-card')).map((el) => ({ id: el.dataset.skin, locked: el.classList.contains('is-locked'), selected: el.classList.contains('is-selected'), name: el.querySelector('.skin-name').textContent, status: el.querySelector('.skin-status').textContent, thumb: (() => { const c = el.querySelector('canvas'); return c ? c.width + 'x' + c.height : ''; })() })),
    swatch: document.getElementById('wardrobeSwatch').style.background
  }))()`);
  check('мастерская открыта, вкладка обликов, кошелёк 0', s.ui.wardrobeOpen && s.ui.wardrobeVisible && !s.ui.startVisible && s.ui.shopTab === 'skins' && s.ui.coinBalance === '0' && (await browser.eval('document.getElementById("screenWardrobe").getAttribute("aria-hidden")')) === 'false');
  check('9 обликов: 8 закрыты, классика выбрана, у всех превью', view.cards.length === 9 && view.cards.filter((c) => c.locked).length === 8 && view.cards.find((c) => c.id === 'classic').selected && view.cards.every((c) => c.thumb.length > 3), view.cards);
  await browser.shot(`${out}/p01-wardrobe-locked.png`);
  await domClick('.skin-card[data-skin="gold"]');
  await sleep(200);
  s = await snap();
  let hint = await browser.eval('document.getElementById("wardrobeHint").textContent');
  check('клик по закрытому облику показывает условие и не выбирает его', s.activeSkin === 'classic' && hint.includes('«Золотой запас»') && hint.includes('12') && (await browser.eval('localStorage.getItem("brick-flight-skin-v1")')) === null, hint);
  await clickEl('#btnWardrobeDone');
  await sleep(380);
  s = await snap();
  check('«Так и летим!» закрывает гардероб', !s.ui.wardrobeOpen && !s.ui.wardrobeVisible && s.ui.startVisible);

  // --- 4. Полёт с набором очков: открытие силикатного, медали, достижения, причина падения ---
  await browser.eval('window.__brickGame.setDebugSeed(7); true');
  await installAuto();
  await clickEl('#btnStart');
  await sleep(120);
  const t0 = Date.now();
  let reached = null;
  while (Date.now() - t0 < 22000) {
    const cur = await snap();
    if (cur.state !== 'playing') break;
    if (cur.score >= 6) { reached = cur; break; }
    await sleep(50);
  }
  check('автоигрок снова набирает минимум 6 очков', !!reached && reached.score >= 6, reached ? { score: reached.score, cracks: reached.crackLevel } : null);
  // Не ждём случайное падение: после остановки автопилота кирпич мог врезаться
  // в голубя/дом. В одном вызове останавливаем автопилот и завершаем полёт
  // детерминированной причиной «земля».
  await browser.eval("(() => { if (window.__auto) clearInterval(window.__auto); const g = window.__brickGame; if (g.state === 'playing') g.forceDie('ground'); return true; })()");
  const over = await waitState(['gameover'], 9000);
  await sleep(420);
  s = await snap();
  check('экран поражения с причиной падения', s.state === 'gameover' && s.lastCause === 'ground' && s.ui.deathCause === s.lastCauseText && s.ui.deathCause.includes('Крыша') && s.ui.deathCause.includes('не в обиде'), s.ui.deathCause);
  check('за 6+ очков открыт силикатный облик', s.best >= 6 && JSON.stringify(s.newlyUnlockedSkins) === '["silicate"]' && s.unlockedSkins.includes('silicate') && s.ui.skinCount === '2/9' && s.ui.overUnlock === 'Открыт новый облик: «Силикатный»', { best: s.best, new: s.newlyUnlockedSkins, unlockText: s.ui.overUnlock });
  check('за полёт начислены кирпичики: очки + рекорд + первый полёт дня', s.lastCoinGain === s.lastScore + 10 && s.coins === s.lastCoinGain && s.lastCoinParts.includes('+' + s.lastScore + ' за дома') && s.lastCoinParts.includes('+5 новый рекорд') && s.lastCoinParts.includes('+5 первый полёт дня') && s.ui.coinRewardVisible && s.ui.coinRewardTotal === '+' + s.lastCoinGain && s.ui.menuCoins === String(s.coins), { gain: s.lastCoinGain, coins: s.coins, parts: s.lastCoinParts, ui: s.ui.coinRewardTotal });
  check('бронзовая медаль вручена, серебро и золото ещё нет', JSON.stringify(s.ui.medals) === '["bronze"]' && s.ui.medals.length === 1, s.ui.medals);
  check('новые достижения первого полёта попали на экран', s.newlyUnlockedAch.includes('firstFlight') && s.newlyUnlockedAch.includes('firstCrack') && s.ui.overAch.length === s.newlyUnlockedAch.length && s.ui.overAch.some((x) => x.includes('Первый полёт')), { fresh: s.newlyUnlockedAch, chips: s.ui.overAch });
  check('статистика сохранила первый полёт, очки и пройденные дома', s.stats.flights === 1 && s.stats.totalScore === s.lastScore && s.stats.buildingPassed >= 6, s.stats);
  await browser.shot(`${out}/p03-gameover-rewards.png`);

  // --- 5. Перезапуск страницы: прогресс на месте, выбираем открытый силикатный ---
  await reload();
  s = await snap();
  check('после перезагрузки рекорд, медали-достижения и статистика сохранились', s.best >= 6 && s.stats.flights === 1 && s.achievements.includes('firstFlight') && s.achievements.includes('firstCrack') && s.ui.skinCount === '2/9', { best: s.best, ach: s.achievements, count: s.ui.skinCount });
  await clickEl('#btnWardrobe');
  await sleep(450);
  const lockedNow = await browser.eval('document.querySelectorAll("#skinGrid .skin-card.is-locked").length');
  check('в мастерской теперь 7 закрытых обликов (4 за рекорд и 3 товарных)', lockedNow === 7, lockedNow);
  await domClick('.skin-card[data-skin="silicate"]');
  await sleep(250);
  s = await snap();
  view = await browser.eval(`(() => ({ selected: document.querySelectorAll('#skinGrid .skin-card.is-selected').length, id: document.querySelector('#skinGrid .skin-card.is-selected')?.dataset.skin, stored: localStorage.getItem('brick-flight-skin-v1'), hint: document.getElementById('wardrobeHint').textContent, status: document.querySelector('#skinGrid .skin-card.is-selected .skin-status')?.textContent }))()`);
  check('силикатный облик выбирается и сохраняется', s.activeSkin === 'silicate' && view.id === 'silicate' && view.selected === 1 && view.stored === 'silicate' && view.status === 'Выбран' && view.hint.includes('«Силикатный»'), view);
  await browser.shot(`${out}/p04-wardrobe-silicate.png`);
  await browser.key('Escape', 'Escape');
  await sleep(380);
  s = await snap();
  check('Escape закрывает гардероб, облик остался силикатным', !s.ui.wardrobeOpen && s.ui.startVisible && s.activeSkin === 'silicate');

  // --- 6. Ветер с силикатным кирпичом ---
  await browser.eval('window.__brickGame.setDebugSeed(7); true');
  await installAuto();
  await clickEl('#btnStart');
  await sleep(2100);
  s = await snap();
  check('в полёте используется выбранный силикатный облик', s.state === 'playing' && s.activeSkin === 'silicate', { state: s.state, score: s.score });
  await browser.shot(`${out}/p05-gameplay-silicate.png`);
  await stopAuto();
  await waitState(['gameover'], 9000);
  await sleep(350);
  s = await snap();
  check('повторный полёт не дублирует уже полученные достижения', !s.newlyUnlockedAch.includes('firstFlight') && !s.newlyUnlockedAch.includes('firstCrack') && s.stats.flights === 2, { new: s.newlyUnlockedAch, flights: s.stats.flights });

  // --- 7. Синтетический профиль с рекордом 45: все облики и достижения ---
  await browser.eval(`(() => {
    localStorage.setItem('brick-flight-best-v1', '45');
    localStorage.setItem('brick-flight-stats-v1', JSON.stringify({ flights: 25, totalScore: 300, buildingPassed: 30, pigeonPassed: 5, laundryPassed: 5 }));
    return true;
  })()`);
  await reload();
  s = await snap();
  check('при рекорде 45 открыты все 6 рекордных обликов и все 10 достижений', s.best === 45 && s.unlockedSkins.length === 6 && s.achievements.length === 10 && s.ui.skinCount === '6/9' && s.ui.awardsCount === '10/10', { unlocked: s.unlockedSkins, ach: s.achievements });
  await clickEl('#btnAwards');
  await sleep(420);
  view = await browser.eval(`(() => ({ unlocked: document.querySelectorAll('#achList .ach-item.is-unlocked').length, rows: document.querySelectorAll('#achList .ach-item').length, states: Array.from(document.querySelectorAll('#achList .ach-item.is-unlocked .ach-state')).map((x) => x.textContent) }))()`);
  check('в списке достижений все 10 отмечены «получено»', view.rows === 10 && view.unlocked === 10 && view.states.every((x) => x === 'получено'), view);
  await browser.shot(`${out}/p07-awards-full.png`);
  await clickEl('#btnAwardsDone');
  await sleep(380);

  await clickEl('#btnWardrobe');
  await sleep(500);
  const lockedAll = await browser.eval('document.querySelectorAll("#skinGrid .skin-card.is-locked").length');
  check('при рекорде 45 закрыты только 3 товарных облика', lockedAll === 3, lockedAll);
  await browser.shot(`${out}/p08-wardrobe-all.png`);
  const skinIds = ['silicate', 'gold', 'fireclay', 'emerald', 'cosmos', 'classic', 'gold'];
  let allSelectable = true;
  for (const id of skinIds) {
    await domClick(`.skin-card[data-skin="${id}"]`);
    await sleep(90);
    const cur = await snap();
    if (cur.activeSkin !== id || (await browser.eval('localStorage.getItem("brick-flight-skin-v1")')) !== id) allSelectable = false;
  }
  check('каждый из 6 обликов выбирается и сохраняется', allSelectable, skinIds);
  await browser.shot(`${out}/p04b-wardrobe-gold-selected.png`);
  await browser.key('Escape', 'Escape');
  await sleep(500);
  s = await snap();
  check('меню с выбранным золотым обликом', s.state === 'menu' && s.ui.startVisible && s.activeSkin === 'gold');
  await browser.shot(`${out}/p09-menu-gold.png`);

  await browser.eval('window.__brickGame.setDebugSeed(7); true');
  await installAuto();
  await clickEl('#btnStart');
  await sleep(2300);
  s = await snap();
  check('золотой облик летит в игре', s.state === 'playing' && s.activeSkin === 'gold', { state: s.state, score: s.score });
  await browser.shot(`${out}/p10-gameplay-gold.png`);
  await stopAuto();

  check('нет ошибок в консоли страницы', browser.errors.length === 0, browser.errors);
  console.log(failures === 0 ? '\nPROGRESS UPDATE PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('TEST ABORTED:', e);
  console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  await browser.close();
}
