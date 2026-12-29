// Финальная мобильная проверка axe-core на чистом запуске iPhone-подобного viewport 390×844@2x.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, sleep, GAME_URL } from '../../../tests/cdp.mjs';

const OUT = fileURLToPath(new URL('.', import.meta.url));
const SHOTS = fileURLToPath(new URL('../screenshots/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const axeSrc = readFileSync(OUT + 'axe.min.js', 'utf8');
const b = await launch({ width: 390, height: 844, dpr: 2, mobile: true, port: 9377 });
const results = {};
async function axe(label) {
  await b.eval(axeSrc + '\n;true');
  const r = await b.eval(`(async () => { const x = await axe.run(document, { resultTypes: ['violations','incomplete'], runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22a','wcag22aa','best-practice'] } }); return JSON.parse(JSON.stringify({ violations: x.violations, incomplete: x.incomplete, passes: x.passes.length, inapplicable: x.inapplicable.length })); })()`);
  results[label] = r;
  console.log(`AXE ${label}: violations=${r.violations.length}, incomplete=${r.incomplete.length}, passes=${r.passes}`);
  for (const v of r.violations) console.log('  VIOLATION', v.id, v.nodes.length, v.help);
  for (const v of r.incomplete) console.log('  INCOMPLETE', v.id, v.nodes.length);
}
try {
  await b.send('Network.enable');
  await b.send('Network.setBlockedURLs', { urls: ['*kirpich.zakenl2valakas.xyz*', '*ipwho.is*'] });
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await b.goto(GAME_URL);
  await sleep(700);
  let s = await b.eval('window.__brickGame.snapshot()');
  const dims = await b.eval(`(() => { const r=document.getElementById('stage').getBoundingClientRect(); return { iw:innerWidth, ih:innerHeight, docW:document.documentElement.scrollWidth, docH:document.documentElement.scrollHeight, stage:[Math.round(r.width),Math.round(r.height)], vv: visualViewport?{w:visualViewport.width,h:visualViewport.height}:null }; })()`);
  console.log('MOBILE FINAL DIMS', JSON.stringify(dims));
  await b.shot(SHOTS + 'game-mobile-menu.png');
  await axe('menu');
  await b.eval("document.getElementById('btnWardrobe').click(); true"); await sleep(400);
  await b.shot(SHOTS + 'game-mobile-workshop.png');
  await axe('workshop-skins');
  const tiny = await b.eval(`(() => { const out=[]; const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT); let n; while((n=w.nextNode())){ const t=n.nodeValue.replace(/\\s+/g,' ').trim(); if(t.length<2) continue; const el=n.parentElement; if(!el) continue; const c=getComputedStyle(el), r=el.getBoundingClientRect(); if(c.display==='none'||c.visibility==='hidden'||r.width===0||r.height===0||+c.opacity===0) continue; const px=parseFloat(c.fontSize); if(px<=11.5) out.push({t:t.slice(0,45),px:+px.toFixed(1)}); } return out.sort((a,b)=>a.px-b.px).slice(0,25); })()`);
  console.log('TINY MOBILE TEXT:', JSON.stringify(tiny.slice(0, 12)));
  await b.eval("document.getElementById('btnWardrobeClose').click(); true"); await sleep(300);
  await b.eval("window.__brickGame.setDebugSeed(7); document.getElementById('btnStart').click(); true"); await sleep(400);
  await b.eval("window.__brickGame.pause(); true"); await sleep(300);
  await b.shot(SHOTS + 'game-mobile-pause.png');
  await axe('pause');
  await b.eval("window.__brickGame.resume(); window.__brickGame.forceDie('pigeon'); true"); await sleep(1400);
  await b.shot(SHOTS + 'game-mobile-gameover.png');
  await axe('gameover');
  writeFileSync(OUT + 'axe-mobile-final.json', JSON.stringify({ dims, states: results, tiny }, null, 2));
  console.log('CONSOLE errors:', JSON.stringify(b.errors));
} finally { await b.close(); }
