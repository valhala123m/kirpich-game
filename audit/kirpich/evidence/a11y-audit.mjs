// Внешний WCAG 2.2 AA-аудит веб-версии «Кирпича» (локальный файл игры, без отправки аналитики).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, sleep, GAME_URL } from '../../../tests/cdp.mjs';

const OUT = fileURLToPath(new URL('.', import.meta.url));
const SHOTS = fileURLToPath(new URL('../screenshots/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const save = (n, d) => writeFileSync(OUT + n, typeof d === 'string' ? d : JSON.stringify(d, null, 2));
const axeSrc = readFileSync(OUT + 'axe.min.js', 'utf8');
const browser = await launch({ width: 1440, height: 950, dpr: 1, port: 9371 });

const AXE = async () => {
  await browser.eval(axeSrc + '\n;true');
  return await browser.eval(`(async () => {
    const r = await axe.run(document, { resultTypes: ['violations','incomplete'], runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22a','wcag22aa','best-practice'] } });
    return JSON.parse(JSON.stringify({
      violations: r.violations.map(v => ({ id:v.id, impact:v.impact, help:v.help, helpUrl:v.helpUrl, tags:v.tags, nodes:v.nodes.slice(0,12).map(n => ({ target:n.target, html:n.html, summary:n.failureSummary })) })),
      incomplete: r.incomplete.map(v => ({ id:v.id, impact:v.impact, help:v.help, nodes:v.nodes.length, targets:v.nodes.slice(0,12).map(n => n.target) })),
      passes: r.passes.length, inapplicable: r.inapplicable.length
    }));
  })()`);
};
const reportAxe = (label, r) => {
  console.log(`\nAXE ${label}: violations=${r.violations.length}, incomplete=${r.incomplete.length}, passes=${r.passes}, inapplicable=${r.inapplicable}`);
  for (const v of r.violations) {
    console.log(`  VIOLATION [${v.impact}] ${v.id} (${v.nodes.length} nodes): ${v.help}`);
    for (const n of v.nodes.slice(0, 6)) console.log('     ', n.target.join(' '), '|', (n.summary || '').replace(/\n/g, ' ').slice(0, 220));
  }
  for (const v of r.incomplete) console.log(`  INCOMPLETE [${v.impact}] ${v.id}: nodes=${v.nodes} ${JSON.stringify(v.targets.slice(0, 4))}`);
};
const AXE_ALL = {};
const snap = () => browser.eval('window.__brickGame.snapshot()');
const focusInfo = () => browser.eval(`(() => { const e = document.activeElement; if (!e || e === document.body) return { tag: 'BODY' }; const c = getComputedStyle(e); const r = e.getBoundingClientRect(); return { tag: e.tagName.toLowerCase(), id: e.id || '', cls: (e.className || '').toString().slice(0,60), text: (e.getAttribute('aria-label') || e.innerText || e.textContent || '').replace(/\\s+/g,' ').trim().slice(0,90), outline: c.outlineStyle + ' ' + c.outlineWidth + ' ' + c.outlineColor, boxShadow: c.boxShadow !== 'none', rect: [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)], hiddenByAncestor: !!e.closest('.is-hidden') }; })()`);
const tab = async (n = 1) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Tab', key: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Tab', key: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await sleep(80);
    out.push(await focusInfo());
  }
  return out;
};
const textSizes = () => browser.eval(`(() => {
  const seen = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    const t = n.nodeValue.replace(/\\s+/g, ' ').trim(); if (t.length < 2) continue;
    const el = n.parentElement; if (!el) continue;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
    if (parseFloat(cs.opacity) === 0) continue;
    const px = parseFloat(cs.fontSize);
    if (px <= 11.5) seen.push({ text: t.slice(0, 55), px: Math.round(px * 10) / 10, tag: el.tagName.toLowerCase(), id: el.id || '', cls: (el.className || '').toString().slice(0, 45) });
  }
  return seen.sort((a,b) => a.px - b.px).slice(0, 35);
})()`);
const targets = () => browser.eval(`(() => {
  const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
  return [...document.querySelectorAll('button,a[href],input,select,textarea,[role="button"],[role="tab"]')].filter((el) => { const r=el.getBoundingClientRect(); const c=getComputedStyle(el); return r.width>0 && r.height>0 && c.visibility!=='hidden' && c.display!=='none'; }).map((el) => { const r=el.getBoundingClientRect(); return { el: el.tagName.toLowerCase(), id: el.id||'', text:name(el), w:Math.round(r.width), h:Math.round(r.height) }; }).filter((x) => x.w < 44 || x.h < 44);
})()`);

try {
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*kirpich.zakenl2valakas.xyz*', '*ipwho.is*'] });
  await browser.goto(GAME_URL);
  await sleep(650);

  // ===== Desktop =====
  console.log('DESKTOP', JSON.stringify(await browser.eval(`(() => ({ lang:document.documentElement.lang, title:document.title, dir:document.documentElement.dir, viewport:document.querySelector('meta[name=viewport]')?.content, canvas: (()=>{const c=document.getElementById('game');return {role:c.getAttribute('role'),label:c.getAttribute('aria-label'),tabindex:c.getAttribute('tabindex'),text:c.textContent.trim()}})(), liveRegions:document.querySelectorAll('[aria-live],[role=alert],[role=status]').length, dialogs:[...document.querySelectorAll('[role=dialog],[aria-modal]')].map(e=>e.id||e.getAttribute('aria-label')), scroll:[innerWidth, document.documentElement.scrollWidth, document.documentElement.scrollHeight], focusable:[...document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')].filter(e=>{const r=e.getBoundingClientRect();const c=getComputedStyle(e);return r.width>0&&r.height>0&&c.visibility!=='hidden'}).map(e=>e.id||e.getAttribute('aria-label')||e.innerText.trim().slice(0,30))}))()`)));
  console.log('HIDDEN CLASS CSS check: is-hidden on start?', await browser.eval("document.getElementById('screenStart').classList.contains('is-hidden')"));
  AXE_ALL['desktop-menu'] = await AXE(); reportAxe('DESKTOP MENU', AXE_ALL['desktop-menu']);
  await browser.shot(SHOTS + 'game-desktop-menu.png');
  await browser.eval("document.body.focus(); if(document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.scrollTo(0,0); true");
  const menuTabs = await tab(14);
  save('focus-desktop-menu.json', menuTabs);
  console.log('MENU TAB ORDER:'); menuTabs.forEach((f, i) => console.log(`  ${i+1}. ${f.tag} ${f.id || ''} "${f.text}" outline=${f.outline} boxShadow=${f.boxShadow} hidden=${f.hiddenByAncestor} rect=${f.rect}`));

  // Диалог «о данных»
  await browser.eval("document.getElementById('btnPrivacy').click(); true"); await sleep(350);
  await browser.shot(SHOTS + 'game-desktop-privacy.png');
  AXE_ALL['desktop-privacy'] = await AXE(); reportAxe('DESKTOP PRIVACY DIALOG', AXE_ALL['desktop-privacy']);
  await browser.eval("document.getElementById('btnPrivacyDone').click(); true"); await sleep(300);

  // Мастерская через клавиатурное открытие: фокус на кнопке и click
  await browser.eval("const b=document.getElementById('btnWardrobe'); b.focus(); b.click(); true");
  await sleep(350);
  const activeAfterOpen = await focusInfo();
  await browser.shot(SHOTS + 'game-desktop-workshop.png');
  AXE_ALL['desktop-workshop-skins'] = await AXE(); reportAxe('DESKTOP WORKSHOP / SKINS', AXE_ALL['desktop-workshop-skins']);
  const shopTabs = await tab(10);
  save('focus-desktop-workshop.json', shopTabs);
  console.log('AFTER OPEN WORKSHOP active=', JSON.stringify(activeAfterOpen));
  console.log('WORKSHOP TAB ORDER (10):'); shopTabs.forEach((f, i) => console.log(`  ${i+1}. ${f.tag} ${f.id || ''} "${f.text}" outline=${f.outline} rect=${f.rect}`));
  await browser.eval("document.querySelector('.shop-tab[data-tab=\"accessories\"]').click(); true"); await sleep(250);
  AXE_ALL['desktop-workshop-accessories'] = await AXE(); reportAxe('DESKTOP WORKSHOP / ACCESSORIES', AXE_ALL['desktop-workshop-accessories']);
  await browser.eval("document.querySelector('.shop-tab[data-tab=\"trails\"]').click(); true"); await sleep(250);
  AXE_ALL['desktop-workshop-trails'] = await AXE(); reportAxe('DESKTOP WORKSHOP / TRAILS', AXE_ALL['desktop-workshop-trails']);
  await browser.eval("document.getElementById('btnWardrobeDone').click(); true"); await sleep(350);
  await browser.eval("document.getElementById('btnAwards').click(); true"); await sleep(300);
  await browser.shot(SHOTS + 'game-desktop-awards.png');
  AXE_ALL['desktop-awards'] = await AXE(); reportAxe('DESKTOP AWARDS', AXE_ALL['desktop-awards']);
  await browser.eval("document.getElementById('btnAwardsDone').click(); true"); await sleep(300);

  // Игровые экраны
  await browser.eval("window.__brickGame.setDebugSeed(7); document.getElementById('btnStart').click(); true");
  await sleep(400);
  await browser.eval("window.__brickGame.pause(); true"); await sleep(300);
  await browser.shot(SHOTS + 'game-desktop-pause.png');
  AXE_ALL['desktop-pause'] = await AXE(); reportAxe('DESKTOP PAUSE', AXE_ALL['desktop-pause']);
  save('focus-desktop-pause.json', [await focusInfo(), ...(await tab(5))]);
  await browser.eval("window.__brickGame.resume(); window.__brickGame.forceDie('pigeon'); true");
  await sleep(1400);
  const desktopOver = await snap();
  await browser.shot(SHOTS + 'game-desktop-gameover.png');
  AXE_ALL['desktop-gameover'] = await AXE(); reportAxe('DESKTOP GAMEOVER', AXE_ALL['desktop-gameover']);
  console.log('DESKTOP GAMEOVER state=', desktopOver.state, 'active=', JSON.stringify(await focusInfo()));
  console.log('DESKTOP small text sizes (<=11.5px) count=', (await textSizes()).length, JSON.stringify(await textSizes()));
  save('text-sizes-desktop-menu.json', await (async () => { await browser.eval("document.getElementById('btnMenu').click(); true"); await sleep(350); return await textSizes(); })());

  // ===== Mobile 390x844@2x =====
  browser.errors.length = 0;
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, screenWidth: 390, screenHeight: 844 });
  await browser.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await browser.eval("location.reload(); true");
  await sleep(700);
  await browser.waitFor('!!window.__brickGame && window.__brickGame.state === "menu"', 6000);
  await sleep(500);
  console.log('\nMOBILE', JSON.stringify(await browser.eval(`(() => ({ vw:innerWidth, vh:innerHeight, scrollW:document.documentElement.scrollWidth, scrollH:document.documentElement.scrollHeight, overflowX:document.documentElement.scrollWidth>innerWidth+1, stage: (()=>{const r=document.getElementById('stage').getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]})() }))()`)));
  await browser.shot(SHOTS + 'game-mobile-menu.png');
  AXE_ALL['mobile-menu'] = await AXE(); reportAxe('MOBILE MENU', AXE_ALL['mobile-menu']);
  let small = await targets(); save('targets-mobile-menu.json', small);
  console.log('MOBILE MENU small targets (<44px):', JSON.stringify(small));
  let tiny = await textSizes(); save('text-sizes-mobile-menu.json', tiny);
  console.log('MOBILE MENU tiny text count=', tiny.length, JSON.stringify(tiny.slice(0, 18)));
  await browser.eval("document.getElementById('btnPrivacy').click(); true"); await sleep(350);
  await browser.shot(SHOTS + 'game-mobile-privacy.png');
  AXE_ALL['mobile-privacy'] = await AXE(); reportAxe('MOBILE PRIVACY DIALOG', AXE_ALL['mobile-privacy']);
  save('targets-mobile-privacy.json', await targets());
  await browser.eval("document.getElementById('btnPrivacyDone').click(); true"); await sleep(300);
  await browser.eval("document.getElementById('btnWardrobe').click(); true"); await sleep(400);
  await browser.shot(SHOTS + 'game-mobile-workshop.png');
  AXE_ALL['mobile-workshop-skins'] = await AXE(); reportAxe('MOBILE WORKSHOP / SKINS', AXE_ALL['mobile-workshop-skins']);
  tiny = await textSizes(); save('text-sizes-mobile-workshop.json', tiny);
  console.log('MOBILE WORKSHOP tiny text count=', tiny.length, JSON.stringify(tiny.slice(0, 25)));
  small = await targets(); save('targets-mobile-workshop.json', small);
  console.log('MOBILE WORKSHOP small targets:', JSON.stringify(small.slice(0, 28)));
  await browser.eval("document.querySelector('.shop-tab[data-tab=\"accessories\"]').click(); true"); await sleep(300);
  AXE_ALL['mobile-workshop-accessories'] = await AXE(); reportAxe('MOBILE WORKSHOP / ACCESSORIES', AXE_ALL['mobile-workshop-accessories']);
  await browser.shot(SHOTS + 'game-mobile-accessories.png');
  await browser.eval("document.getElementById('btnWardrobeClose').click(); true"); await sleep(300);
  await browser.eval("document.getElementById('btnAwards').click(); true"); await sleep(300);
  AXE_ALL['mobile-awards'] = await AXE(); reportAxe('MOBILE AWARDS', AXE_ALL['mobile-awards']);
  await browser.shot(SHOTS + 'game-mobile-awards.png');
  await browser.eval("document.getElementById('btnAwardsDone').click(); true"); await sleep(250);

  // 320 CSS px reflow
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 2, mobile: true, screenWidth: 320, screenHeight: 568 });
  await sleep(550);
  const m320 = await browser.eval(`(() => ({ vw:innerWidth, scrollW:document.documentElement.scrollWidth, overflowX:document.documentElement.scrollWidth>innerWidth+1, stage:(()=>{const r=document.getElementById('stage').getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height)}})(), menuRect:(()=>{const r=document.querySelector('.start-panel').getBoundingClientRect();return {top:Math.round(r.top),bottom:Math.round(r.bottom)}})(), off:[...document.querySelectorAll('button,#screenStart .btn,#screenStart .chip-btn,#screenStart .privacy-line')].filter(e=>{const r=e.getBoundingClientRect(); const c=getComputedStyle(e); return r.width>0 && c.visibility!=='hidden' && (r.right>innerWidth+1||r.left<-1)}).map(e=>e.id||e.innerText.trim().slice(0,30)) }))()`);
  save('reflow-320.json', m320); console.log('MOBILE 320px:', JSON.stringify(m320));
  await browser.shot(SHOTS + 'game-mobile-320.png');
  await browser.eval("document.getElementById('btnStart').click(); true"); await sleep(400);
  await browser.eval("window.__brickGame.pause(); true"); await sleep(250);
  AXE_ALL['mobile-pause'] = await AXE(); reportAxe('MOBILE PAUSE', AXE_ALL['mobile-pause']);
  await browser.eval("window.__brickGame.resume(); window.__brickGame.forceDie('pigeon'); true"); await sleep(1400);
  await browser.shot(SHOTS + 'game-mobile-gameover.png');
  AXE_ALL['mobile-gameover'] = await AXE(); reportAxe('MOBILE GAMEOVER', AXE_ALL['mobile-gameover']);

  save('axe-all.json', AXE_ALL);
  save('console-errors.json', browser.errors.slice());
  console.log('\nCONSOLE errors:', JSON.stringify(browser.errors));
  console.log('SUMMARY:', Object.entries(AXE_ALL).map(([k, v]) => k + '=' + v.violations.length + ' violations/' + v.incomplete.length + ' incomplete/' + v.passes + ' passes').join(' | '));
} catch (e) {
  console.error('A11Y AUDIT ERROR', e);
  save('a11y-error.txt', String(e.stack || e));
  process.exitCode = 2;
} finally {
  await browser.close();
}
