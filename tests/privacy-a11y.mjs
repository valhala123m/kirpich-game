// Версия 1.7.1: диалог «о данных», ARIA Tabs и ссылки на политику/доступность.
import { launch, sleep } from './cdp.mjs';

const browser = await launch({ width: 1280, height: 960, dpr: 1, port: 9352 });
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

try {
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*kirpich.zakenl2valakas.xyz*', '*ipwho.is*'] });
  await browser.goto();
  await sleep(600);

  // 1. Диалог «о данных» открывается из меню, не запускает игру и содержит ссылки.
  await clickEl('#btnPrivacy');
  await sleep(350);
  let d = await browser.eval(`(() => { const el = document.getElementById('screenPrivacy'); const p = document.querySelector('#btnPrivacy'); return {
    open: !el.classList.contains('is-hidden'),
    dialog: el.getAttribute('role'), modal: el.getAttribute('aria-modal'), label: el.getAttribute('aria-labelledby'),
    active: document.activeElement && document.activeElement.id,
    state: window.__brickGame.state,
    startHidden: document.getElementById('screenStart').classList.contains('is-hidden'),
    text: el.innerText,
    links: Array.from(el.querySelectorAll('a')).map((a) => ({ href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel') })),
    buttonLabel: p ? p.getAttribute('aria-label') : ''
  }; })()`);
  check('кнопка «о данных» есть и не запускает игру', d.buttonLabel.includes('доступности') && d.open && d.state === 'menu' && d.startHidden, { open: d.open, state: d.state });
  check('диалог данных — настоящий модальный dialog', d.dialog === 'dialog' && d.modal === 'true' && d.label === 'privacyTitle' && d.active === 'btnPrivacyClose', { active: d.active });
  check('в диалоге раскрыты сроки, cookie и честное ограничение доступности', d.text.includes('90 дней') && d.text.includes('IP-адрес') && d.text.includes('доступности') && d.text.includes('без зрения'), d.text.slice(0, 300));
  check('ссылки ведут на /privacy/ и /accessibility/ в новой вкладке', d.links.length === 2 &&
    d.links[0].href === 'https://kirpich.zakenl2valakas.xyz/privacy/' &&
    d.links[1].href === 'https://kirpich.zakenl2valakas.xyz/accessibility/' &&
    d.links.every((l) => l.target === '_blank' && /noopener/.test(l.rel || '')), d.links);

  // Клик по тексту диалога не должен приниматься за старт игры.
  const card = await centerOf('.privacy-card h2');
  if (card) {
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: card.x, y: card.y, button: 'left', buttons: 1, clickCount: 1 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: card.x, y: card.y, button: 'left', buttons: 0, clickCount: 1 });
  }
  await sleep(250);
  const afterCardClick = await browser.eval("({ state: window.__brickGame.state, open: !document.getElementById('screenPrivacy').classList.contains('is-hidden') })");
  check('клик по карточке диалога не запускает полёт', afterCardClick.state === 'menu' && afterCardClick.open, afterCardClick);

  await browser.key('Escape', 'Escape');
  await sleep(350);
  d = await browser.eval("({ privacyHidden: document.getElementById('screenPrivacy').classList.contains('is-hidden'), startVisible: !document.getElementById('screenStart').classList.contains('is-hidden'), active: document.activeElement && document.activeElement.id, state: window.__brickGame.state })");
  check('Escape закрывает диалог и возвращает фокус на «о данных»', d.privacyHidden && d.startVisible && d.active === 'btnPrivacy' && d.state === 'menu', d);

  // 2. ARIA Tabs мастерской: aria-controls, roving tabindex, стрелки, Home/End.
  await clickEl('#btnWardrobe');
  await sleep(450);
  const tabs0 = await browser.eval(`Array.from(document.querySelectorAll('.shop-tab')).map((t) => ({ id: t.id, tab: t.dataset.tab, selected: t.getAttribute('aria-selected'), controls: t.getAttribute('aria-controls'), tabIndex: t.tabIndex }))`);
  check('вкладки связаны с панелью через aria-controls/id, активная — tabindex=0', tabs0.length === 3 &&
    tabs0.every((t) => t.controls === 'skinGrid') &&
    tabs0[0].selected === 'true' && tabs0[0].tabIndex === 0 &&
    tabs0.slice(1).every((t) => t.selected === 'false' && t.tabIndex === -1), tabs0);
  check('панель подписана активной вкладкой', (await browser.eval("document.getElementById('skinGrid').getAttribute('aria-labelledby')")) === 'tabSkins');

  await browser.eval("document.getElementById('tabSkins').focus(); true");
  await browser.key('ArrowRight', 'ArrowRight');
  await sleep(320);
  let tabs = await browser.eval(`({ active: document.activeElement && document.activeElement.id, selected: Array.from(document.querySelectorAll('.shop-tab')).map((t) => t.getAttribute('aria-selected')), tabIndex: Array.from(document.querySelectorAll('.shop-tab')).map((t) => t.tabIndex), panel: document.getElementById('skinGrid').getAttribute('aria-labelledby'), shopTab: window.__brickGame.snapshot().ui.shopTab })`);
  check('стрелка вправо переключает на «Аксессуары» и переносит фокус', tabs.active === 'tabAccessories' && tabs.selected[1] === 'true' && tabs.tabIndex[1] === 0 && tabs.panel === 'tabAccessories' && tabs.shopTab === 'accessories', tabs);

  await browser.key('End', 'End');
  await sleep(300);
  tabs = await browser.eval(`({ active: document.activeElement && document.activeElement.id, selected: Array.from(document.querySelectorAll('.shop-tab')).map((t) => t.getAttribute('aria-selected')), panel: document.getElementById('skinGrid').getAttribute('aria-labelledby') })`);
  check('End переключает на «Следы»', tabs.active === 'tabTrails' && tabs.selected[2] === 'true' && tabs.panel === 'tabTrails', tabs);

  await browser.key('Home', 'Home');
  await sleep(300);
  tabs = await browser.eval(`({ active: document.activeElement && document.activeElement.id, selected: Array.from(document.querySelectorAll('.shop-tab')).map((t) => t.getAttribute('aria-selected')), panel: document.getElementById('skinGrid').getAttribute('aria-labelledby') })`);
  check('Home возвращает на «Облики»', tabs.active === 'tabSkins' && tabs.selected[0] === 'true' && tabs.panel === 'tabSkins', tabs);

  await browser.key('Escape', 'Escape');
  await sleep(380);
  const afterClose = await browser.eval("({ startVisible: !document.getElementById('screenStart').classList.contains('is-hidden'), active: document.activeElement && document.activeElement.id, state: window.__brickGame.state })");
  check('Escape закрывает мастерскую и возвращает фокус на кнопку открытия', afterClose.startVisible && afterClose.active === 'btnWardrobe' && afterClose.state === 'menu', afterClose);
  check('нет ошибок JavaScript', browser.errors.length === 0, browser.errors);

  console.log(failures === 0 ? '\nPRIVACY & ACCESSIBILITY CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error('PRIVACY & ACCESSIBILITY TEST ABORTED:', e);
  console.error('page errors:', JSON.stringify(browser.errors));
  process.exitCode = 2;
} finally {
  await browser.close();
}
