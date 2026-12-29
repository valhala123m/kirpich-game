import { readFileSync } from "node:fs";
const e = "audit/kirpich/evidence/";
const all = JSON.parse(readFileSync(e + "axe-all.json", "utf8"));
for (const [screen, r] of Object.entries(all)) {
  console.log("\n=== " + screen + " ===");
  for (const v of r.violations) {
    console.log(`VIOLATION ${v.id} [${v.impact}] nodes=${v.nodes.length} tags=${v.tags.filter(x=>x.startsWith("wcag")).join(",")}`);
    for (const n of v.nodes) console.log("   ", Array.isArray(n.target)?n.target.join(" "):n.target, "|", (n.html||"").replace(/\s+/g," ").slice(0,130), "|", (n.summary||"").replace(/\s+/g," ").replace("Fix any of the following:","").slice(0,130));
  }
  for (const v of r.incomplete) console.log(`INCOMPLETE ${v.id} [${v.impact}] nodes=${v.nodes} targets=${JSON.stringify(v.targets)}`);
}
console.log("\n=== FOCUS menu ==="); for (const [i,f] of JSON.parse(readFileSync(e+"focus-desktop-menu.json","utf8")).entries()) console.log(i+1, JSON.stringify(f));
console.log("\n=== FOCUS workshop ==="); for (const [i,f] of JSON.parse(readFileSync(e+"focus-desktop-workshop.json","utf8")).entries()) console.log(i+1, JSON.stringify(f));
console.log("\n=== FOCUS pause ==="); for (const [i,f] of JSON.parse(readFileSync(e+"focus-desktop-pause.json","utf8")).entries()) console.log(i+1, JSON.stringify(f));
// text sizes mobile workshop min/max
const tw=JSON.parse(readFileSync(e+"text-sizes-mobile-workshop.json","utf8")); console.log("\nMOBILE WORKSHOP fonts<11.5 count",tw.length,"min",tw[0]?.px,"sample",JSON.stringify(tw.slice(0,5)));
