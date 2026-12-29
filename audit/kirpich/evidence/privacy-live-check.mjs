import { writeFileSync } from "node:fs";
import { launch, sleep } from "../../../tests/cdp.mjs";
const b = await launch({ width: 1280, height: 900, port: 9378 });
try {
  await b.send("Network.enable");
  await b.goto("https://kirpich.zakenl2valakas.xyz/play/?v=1.7.0&audit=privacy", "!!window.__brickGame && document.readyState === 'complete'");
  await sleep(2600);
  const info = await b.eval(`(() => { const A=window.KirpichAnalytics; return { pref:A.preference, enabled:A.enabled, configured:A.configured, queue:A.queueLength, label:document.getElementById('privacyText').textContent, btn:document.getElementById('btnAnalytics').textContent, version:document.querySelector('.build-line').textContent, cookie:document.cookie, storage:Object.keys(localStorage) }; })()`);
  const net = b.events.filter(e=>e.method==='Network.requestWillBeSent').map(e=>e.params.request.url).filter((u,i,a)=>a.indexOf(u)===i);
  const out = { info, requests: net };
  writeFileSync("audit/kirpich/evidence/privacy-live-check.json", JSON.stringify(out,null,2));
  console.log("LIVE", JSON.stringify(info));
  console.log("REQUESTS", net.join("\n  "));
  console.log("ipwho?", net.some(u=>u.includes("ipwho")), "collect?", net.some(u=>u.includes("/collect")));
  console.log("console errors", JSON.stringify(b.errors));
} finally { await b.close(); }
