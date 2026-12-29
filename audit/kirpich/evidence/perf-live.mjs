import { writeFileSync } from "node:fs";
import { launch, sleep } from "../../../tests/cdp.mjs";
const b = await launch({ width: 1440, height: 950, port: 9372 });
try {
  await b.send("Network.enable");
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "try{localStorage.setItem('brick-flight-analytics-off-v1','1')}catch(e){};window.__p={lcp:0,cls:0,lt:[]};try{new PerformanceObserver(l=>{for(const e of l.getEntries())window.__p.lcp=Math.max(window.__p.lcp,e.startTime)}).observe({type:'largest-contentful-paint',buffered:true});new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__p.cls+=e.value}).observe({type:'layout-shift',buffered:true});new PerformanceObserver(l=>{for(const e of l.getEntries())window.__p.lt.push(Math.round(e.duration))}).observe({type:'longtask',buffered:true})}catch(e){}" });
  await b.goto("https://kirpich.zakenl2valakas.xyz/play/?v=1.6.1&audit=load", "!!window.__brickGame && document.readyState === 'complete'");
  await sleep(3000);
  const r = await b.eval(`(() => { const n=performance.getEntriesByType('navigation')[0]||{}; const res=performance.getEntriesByType('resource'); const by={}; for(const x of res){const k=x.name.split('/').pop().split('?')[0]; by[k]=Math.round(x.transferSize||0);} return { perf:window.__p, ttfb:Math.round(n.responseStart||0), dcl:Math.round(n.domContentLoadedEventEnd||0), load:Math.round(n.loadEventEnd||0), fcp:Math.round((performance.getEntriesByName('first-contentful-paint')[0]||{}).startTime||0), totalTransfer:res.reduce((a,x)=>a+(x.transferSize||0),0)+(n.transferSize||0), resourceCount:res.length, by, title:document.title, state:window.__brickGame.state, analytics: window.KirpichAnalytics ? window.KirpichAnalytics.preference : 'n/a', version: document.querySelector('.build-line')?.textContent, resourceNames: res.map(x=>x.name).filter(x=>!x.startsWith('https://kirpich.zakenl2valakas.xyz')) }; })()`);
  writeFileSync("audit/kirpich/evidence/perf-live.json", JSON.stringify(r,null,2));
  console.log(JSON.stringify(r,null,2));
  console.log("errors", JSON.stringify(b.errors));
} finally { await b.close(); }
