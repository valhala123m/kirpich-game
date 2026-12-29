// Версия 1.6: «Кирпичная мастерская» — валюта за полёты, покупка и экипировка.
import { mkdirSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

// Вывод тестов не должен перезаписывать отслеживаемые в git скриншоты:
// иначе CI видит грязное дерево и провенанс релиза помечается как dirty.
const shotDir = 'tests/shots';
mkdirSync(shotDir, { recursive: true });
const browser = await launch({ width: 1280, height: 960, dpr: 1, port: 9349 });
const snap = () => browser.eval('window.__brickGame.snapshot()');
let failures = 0;
function check(name, cond, extra) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`);
  if (!cond) failures++;
}
const rectOf = (sel) => browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const clickEl = async (sel) => {
  const p = await rectOf(sel);
  if (!p) throw new Error('no element ' + sel);
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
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
const cardsOnTab = () => browser.eval(`Array.from(document.querySelectorAll('#skinGrid .skin-card')).map((el) => ({
  id: el.dataset.kind === 'skin' ? el.dataset.skin : el.dataset.item,
  kind: el.dataset.kind,
  locked: el.classList.contains('is-locked'),
  selected: el.classList.contains('is-selected'),
  shop: el.classList.contains('is-shop'),
  name: el.querySelector('.skin-name').textContent,
  status: el.querySelector('.skin-status').textContent,
  badge: el.querySelector('.skin-lock') ? el.querySelector('.skin-lock').textContent : '',
  canvas: (() => { const c = el.querySelector('canvas'); return c ? c.width + 'x' + c.height : ''; })()
}))`);
const hintText = () => browser.eval("document.getElementById('wardrobeHint').textContent");
const openShop = async () => {
  await clickEl('#btnWardrobe');
  await sleep(480);
};
const switchTab = async (tab) => {
  await domClick(`.shop-tab[data-tab="${tab}"]`);
  await sleep(260);
};
const closeShop = async () => {
  await domClick('#btnWardrobeDone');
  await sleep(500);
};

try {
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*kirpich.zakenl2valakas.xyz*', '*ipwho.is*'] });
  await browser.goto();
  await sleep(600);
  let s = await snap();
  check('чистый старт: 0 кирпичиков, пустой инвентарь, классика', s.coins === 0 && s.inventory.skins.length === 0 && s.inventory.accessories.length === 0 && s.inventory.trails.length === 0 && s.activeSkin === 'classic' && s.activeAccessory === 'none' && s.activeTrail === 'puff' && s.ui.menuCoins === '0', { coins: s.coins, inventory: s.inventory, skin: s.activeSkin });
  await browser.shot(`${shotDir}/workshop-menu.png`);

  await openShop();
  s = await snap();
  let tabs = await browser.eval("Array.from(document.querySelectorAll('.shop-tab')).map((el) => el.dataset.tab + ':' + el.textContent.replace(/\\s+/g, ' ').trim())");
  check('мастерская открывается: 3 вкладки, кошелёк 0, вкладка обликов', s.ui.wardrobeOpen && s.ui.wardrobeVisible && s.ui.shopTab === 'skins' && s.ui.coinBalance === '0' && tabs.length === 3 && tabs[0].startsWith('skins:Облики'), { tabs, coinBalance: s.ui.coinBalance });
  let skins = await cardsOnTab();
  check('во вкладке обликов 9 карточек: 6 за рекорд и 3 товарных', skins.length === 9 && skins.filter((c) => c.shop).length === 3 && skins.filter((c) => c.locked).length === 8 && skins.find((c) => c.id === 'classic').selected && skins.every((c) => c.canvas === '440x190'), skins.map((c) => ({ id: c.id, status: c.status, badge: c.badge, locked: c.locked, shop: c.shop })));
  check('товарные облики показывают цену и «Не хватает»', (() => { const m = skins.find((c) => c.id === 'marble'); return m.status === 'Не хватает 45' && m.badge === 'Купить · 45' && m.locked && m.shop; })(), skins.filter((c) => c.shop));
  await browser.shot(`${shotDir}/workshop-skins.png`);

  await switchTab('accessories');
  let accs = await cardsOnTab();
  s = await snap();
  check('вкладка аксессуаров: 4 карточки, надет «Без аксессуара», 3 закрыты', s.shopTab === 'accessories' && accs.length === 4 && accs.map((c) => c.id).join(',') === 'none,helmet,tophat,ushanka' && accs.find((c) => c.id === 'none').selected && accs.filter((c) => c.locked).length === 3 && accs.every((c) => c.canvas === '440x190'), accs.map((c) => ({ id: c.id, locked: c.locked, selected: c.selected, status: c.status, badge: c.badge })));
  await browser.shot(`${shotDir}/workshop-accessories.png`);
  await domClick('.skin-card[data-kind="accessory"][data-item="helmet"]');
  await sleep(240);
  s = await snap();
  check('без кирпичиков каска не покупается, подсказка объясняет', s.coins === 0 && s.inventory.accessories.length === 0 && s.activeAccessory === 'none' && (await hintText()).includes('Не хватает 15'), { coins: s.coins, hint: await hintText() });

  await switchTab('trails');
  let trails = await cardsOnTab();
  s = await snap();
  check('вкладка следов: 3 карточки, облачка выбраны, 2 закрыты', s.shopTab === 'trails' && trails.length === 3 && trails.map((c) => c.id).join(',') === 'puff,stars,bubbles' && trails.find((c) => c.id === 'puff').selected && trails.filter((c) => c.locked).length === 2 && trails.every((c) => c.canvas === '440x190'), trails.map((c) => ({ id: c.id, locked: c.locked, selected: c.selected, status: c.status })));
  await browser.shot(`${shotDir}/workshop-trails.png`);
  await closeShop();

  // --- Заработок в настоящем полёте ---
  await browser.eval('window.__brickGame.setDebugSeed(7); true');
  await installAuto();
  await clickEl('#btnStart');
  await sleep(150);
  let reached = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 22000) {
    const cur = await snap();
    if (cur.state !== 'playing') break;
    if (cur.score >= 6) { reached = cur; break; }
    await sleep(50);
  }
  check('автоигрок набирает минимум 6 очков для заработка', !!reached && reached.score >= 6, reached ? { score: reached.score } : null);
  await stopAuto();
  await waitState(['gameover'], 9000);
  await sleep(420);
  s = await snap();
  const expectedGain = s.lastScore + 10;
  check('за полёт начислены кирпичики: очки + новый рекорд + первый полёт дня', s.lastScore >= 6 && s.lastCoinGain === expectedGain && s.coins === expectedGain && s.ui.coinRewardVisible && s.ui.coinRewardTotal === '+' + expectedGain && s.ui.coinRewardParts.includes('+' + s.lastScore + ' за дома') && s.ui.coinRewardParts.includes('+5 новый рекорд') && s.ui.coinRewardParts.includes('+5 первый полёт дня'), { score: s.lastScore, gain: s.lastCoinGain, coins: s.coins, parts: s.lastCoinParts, reward: s.ui.coinRewardTotal });
  check('заработанные кирпичики сохранены в localStorage', (await browser.eval("localStorage.getItem('brick-flight-coins-v1')")) === String(s.coins) && (await browser.eval("localStorage.getItem('brick-flight-daily-v1')")) !== null);
  await browser.shot(`${shotDir}/workshop-gameover-coins.png`);

  await reload();
  s = await snap();
  check('после перезагрузки кирпичики и счётчики на месте', s.coins === expectedGain && s.ui.menuCoins === String(expectedGain) && s.ui.skinCount === '2/9' && s.activeSkin === 'classic', { coins: s.coins, skinCount: s.ui.skinCount });

  await openShop();
  await domClick('.skin-card[data-skin="marble"]');
  await sleep(230);
  s = await snap();
  check('товарный облик при нехватке монет не покупается', s.inventory.skins.length === 0 && s.activeSkin === 'classic' && s.coins === expectedGain && (await hintText()).includes('Не хватает'), { coins: s.coins, hint: await hintText() });

  // --- Покупка каски на честно заработанные ---
  await switchTab('accessories');
  const beforeHelmet = s.coins;
  await domClick('.skin-card[data-kind="accessory"][data-item="helmet"]');
  await sleep(280);
  s = await snap();
  accs = await cardsOnTab();
  check('каска покупается за 15 заработанных кирпичиков и сразу надевается', s.coins === beforeHelmet - 15 && JSON.stringify(s.inventory.accessories) === '["helmet"]' && s.activeAccessory === 'helmet' && s.ui.coinBalance === String(s.coins) && accs.find((c) => c.id === 'helmet').selected && accs.find((c) => c.id === 'helmet').status === 'Надет' && !accs.find((c) => c.id === 'helmet').locked && (await hintText()).includes('Куплено'), { coins: s.coins, inventory: s.inventory, active: s.activeAccessory, hint: await hintText() });
  check('покупка сохранена, счётчик аксессуаров 1/3', (await browser.eval("localStorage.getItem('brick-flight-accessory-v1')")) === 'helmet' && s.ui.accessoryCount === '1/3' && JSON.parse(await browser.eval("localStorage.getItem('brick-flight-inventory-v1')")).accessories.includes('helmet'));
  await browser.shot(`${shotDir}/workshop-accessories-bought.png`);

  // --- Для проверки остального каталога пополняем кошелёк тестовой суммой ---
  await browser.eval("localStorage.setItem('brick-flight-coins-v1', '500'); true");
  await reload();
  s = await snap();
  check('покупки и надетый аксессуар переживают перезагрузку', s.coins === 500 && s.activeAccessory === 'helmet' && JSON.stringify(s.inventory.accessories) === '["helmet"]');
  await openShop();
  await domClick('.skin-card[data-skin="marble"]');
  await sleep(260);
  s = await snap();
  skins = await cardsOnTab();
  check('мраморный облик покупается за 45 и становится активным', s.coins === 455 && JSON.stringify(s.inventory.skins) === '["marble"]' && s.activeSkin === 'marble' && s.ui.skinCount === '3/9' && skins.find((c) => c.id === 'marble').selected && !skins.find((c) => c.id === 'marble').locked && skins.find((c) => c.id === 'marble').badge === '' && (await hintText()).includes('Куплено'), { coins: s.coins, inventory: s.inventory, active: s.activeSkin });
  await browser.shot(`${shotDir}/workshop-skins-bought.png`);

  await switchTab('accessories');
  await domClick('.skin-card[data-kind="accessory"][data-item="tophat"]');
  await sleep(220);
  await domClick('.skin-card[data-kind="accessory"][data-item="ushanka"]');
  await sleep(240);
  s = await snap();
  accs = await cardsOnTab();
  check('цилиндр и ушанка покупаются, на кирпиче — ушанка, 3/3', s.coins === 401 && JSON.stringify(s.inventory.accessories) === '["helmet","tophat","ushanka"]' && s.activeAccessory === 'ushanka' && s.ui.accessoryCount === '3/3' && accs.every((c) => !c.locked) && accs.find((c) => c.id === 'ushanka').selected, { coins: s.coins, inventory: s.inventory, statuses: accs.map((c) => c.status) });
  await domClick('.skin-card[data-kind="accessory"][data-item="none"]');
  await sleep(200);
  s = await snap();
  check('аксессуар можно снять бесплатно, гардероб сохранён', s.activeAccessory === 'none' && s.coins === 401 && s.inventory.accessories.length === 3);
  await domClick('.skin-card[data-kind="accessory"][data-item="ushanka"]');
  await sleep(200);
  s = await snap();
  check('снятый аксессуар надевается обратно без повторной оплаты', s.activeAccessory === 'ushanka' && s.coins === 401 && s.inventory.accessories.length === 3, { coins: s.coins, active: s.activeAccessory });

  await switchTab('trails');
  await domClick('.skin-card[data-kind="trail"][data-item="stars"]');
  await sleep(230);
  s = await snap();
  check('звёздный след покупается за 22 и выбирается', s.coins === 379 && JSON.stringify(s.inventory.trails) === '["stars"]' && s.activeTrail === 'stars' && s.ui.trailCount === '1/2', { coins: s.coins, inv: s.inventory.trails, active: s.activeTrail });
  await domClick('.skin-card[data-kind="trail"][data-item="puff"]');
  await sleep(200);
  s = await snap();
  check('обычные облачка возвращаются бесплатно', s.activeTrail === 'puff' && s.coins === 379 && s.inventory.trails.length === 1);
  await domClick('.skin-card[data-kind="trail"][data-item="bubbles"]');
  await sleep(230);
  s = await snap();
  check('мыльные пузыри покупаются за 28 и становятся активным следом', s.coins === 351 && JSON.stringify(s.inventory.trails) === '["stars","bubbles"]' && s.activeTrail === 'bubbles' && s.ui.trailCount === '2/2', { coins: s.coins, inv: s.inventory.trails });
  await browser.shot(`${shotDir}/workshop-trails-bought.png`);

  await switchTab('skins');
  await domClick('.skin-card[data-skin="rust"]');
  await sleep(220);
  await domClick('.skin-card[data-skin="neon"]');
  await sleep(240);
  s = await snap();
  skins = await cardsOnTab();
  check('ржавый и неоновый покупаются, все 3 товарных куплены, активен неоновый', s.coins === 206 && JSON.stringify(s.inventory.skins) === '["marble","rust","neon"]' && s.activeSkin === 'neon' && s.ui.skinCount === '5/9' && skins.filter((c) => c.locked).map((c) => c.id).join(',') === 'gold,fireclay,emerald,cosmos' && skins.find((c) => c.id === 'neon').selected, { coins: s.coins, inv: s.inventory.skins, skinCount: s.ui.skinCount, locked: skins.filter((c) => c.locked).map((c) => c.id) });
  await browser.shot(`${shotDir}/workshop-skins-full.png`);
  const saved = await browser.eval("({ coins: localStorage.getItem('brick-flight-coins-v1'), inv: JSON.parse(localStorage.getItem('brick-flight-inventory-v1')), acc: localStorage.getItem('brick-flight-accessory-v1'), trail: localStorage.getItem('brick-flight-trail-v1'), skin: localStorage.getItem('brick-flight-skin-v1') })");
  check('все покупки и экипировка записаны в localStorage', saved.coins === '206' && saved.acc === 'ushanka' && saved.trail === 'bubbles' && saved.skin === 'neon' && saved.inv.skins.length === 3 && saved.inv.accessories.length === 3 && saved.inv.trails.length === 2, saved);

  await reload();
  s = await snap();
  check('после перезагрузки активны неоновый облик, ушанка и пузыри', s.coins === 206 && s.activeSkin === 'neon' && s.activeAccessory === 'ushanka' && s.activeTrail === 'bubbles' && s.inventory.skins.length === 3 && s.inventory.accessories.length === 3 && s.inventory.trails.length === 2, { coins: s.coins, skin: s.activeSkin, acc: s.activeAccessory, trail: s.activeTrail });
  await openShop();
  s = await snap();
  await switchTab('accessories');
  accs = await cardsOnTab();
  await switchTab('trails');
  trails = await cardsOnTab();
  check('в мастерской после перезагрузки выбраны ушанка и пузыри, счётчик обликов 5/9', s.ui.coinBalance === '206' && s.ui.skinCount === '5/9' && accs.find((c) => c.id === 'ushanka').selected && trails.find((c) => c.id === 'bubbles').selected, { skinCount: s.ui.skinCount, acc: accs.find((c) => c.selected)?.id, trail: trails.find((c) => c.selected)?.id });
  await closeShop();

  // --- Полёт в полном наряде: неоновый + ушанка + пузыри ---
  await browser.eval('window.__brickGame.setDebugSeed(7); true');
  await installAuto();
  await clickEl('#btnStart');
  await sleep(1400);
  s = await snap();
  check('в полёте активны купленные облик, аксессуар и след, пузыри создаются', s.state === 'playing' && s.activeSkin === 'neon' && s.activeAccessory === 'ushanka' && s.activeTrail === 'bubbles' && s.fx.puffs > 0 && s.score >= 0, { state: s.state, score: s.score, fx: s.fx, accent: s.activeTrail });
  await browser.shot(`${shotDir}/workshop-play-neon.png`);
  await stopAuto();
  await sleep(200);
  check('в консоли нет ошибок страницы', browser.errors.length === 0, browser.errors);
  console.log(failures === 0 ? '\nSHOP CHECKS PASSED' : `\n${failures} SHOP CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('SHOP TEST ABORTED:', e);
  console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  await browser.close();
}
