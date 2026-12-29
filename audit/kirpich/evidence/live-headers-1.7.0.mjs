import { writeFileSync } from "node:fs";
const out = {};
for (const p of ['/play/?v=1.7.0', '/', '/api/health', '/api/stats']) {
  const r = await fetch('https://kirpich.zakenl2valakas.xyz' + p, { redirect: 'manual' });
  const h = {};
  for (const k of ['content-type','content-security-policy','strict-transport-security','x-frame-options','x-content-type-options','referrer-policy','permissions-policy','cross-origin-opener-policy','cross-origin-resource-policy','cache-control']) if (r.headers.get(k)) h[k] = r.headers.get(k);
  out[p] = { status: r.status, headers: h };
  await r.arrayBuffer();
}
writeFileSync('audit/kirpich/evidence/live-headers-1.7.0.json', JSON.stringify(out, null, 2));
for (const [p,v] of Object.entries(out)) console.log(p, v.status, Object.keys(v.headers).join(', '));
