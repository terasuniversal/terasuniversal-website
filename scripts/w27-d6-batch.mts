// Internal structural controls. Only the separately trusted, external launcher starts processes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyD6Scope } from "./w27-d6-layer.mts";
verifyD6Scope(process.env.W27_D6_ANCHOR ?? "");
const { reports } = JSON.parse(readFileSync(new URL("./w27-d6-pins.json", import.meta.url), "utf8"));
assert.deepEqual(reports.map((r: any) => r.file), ["scripts/w27-ms-contract.mts","scripts/w27-c1-contract.mts","scripts/training-catalogue-contract.mts","scripts/course-session-map-contract.mts","scripts/privacy-publication-contract.mts","scripts/w27-d1-contract.mts","scripts/w3-public-content-contract.mts","scripts/scaffolding-category-contract.mts","scripts/s6-content-contract.mts","scripts/w6seo-a1-contract.mts","scripts/ft1a-course-page-contract.mts","scripts/w8h-homepage-contract.mts","scripts/w27-legacy-unreferenced-contract.mts","scripts/w27-approved.test.mts","scripts/w27-legacy-unreferenced.test.mts","scripts/w27-d6-suite.mts"]);
assert.deepEqual(reports.map((r: any) => r.names.length), [14,27,11,9,12,65,12,13,9,8,11,9,4,12,4,6]);
const expanded = JSON.parse(readFileSync(new URL("./w27-d6-pins.json", import.meta.url), "utf8")).historical;
assert.deepEqual(expanded.map((r: any) => r.file), ["scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/inv-a1-foundation.test.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/ft1r1-foundation.test.mts","scripts/sfft02-approved.test.mts","scripts/sfft02-w2-approved.test.mts","scripts/w27-layer-order.test.mts","scripts/sfft02-w3-approved.test.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts","scripts/w9lp-lc.test.mts","scripts/f1-s6.test.mts","scripts/sfux02-d1-approved.test.mts"]);
assert.deepEqual(expanded.map((r: any) => r.names.length), [19,70,8,29,9,9,9,6,10,13,13,11,13,10,14,8,12,13]);
for (const r of expanded) {
  assert.deepEqual(r.names, r.outcomes.map((o: any) => o.name));
  assert.equal(new Set(r.names).size, r.names.length);
  assert.equal(r.exit, r.outcomes.some((x: any) => x.outcome === "FAIL") ? 1 : 0);
}
for (const {names} of reports) {
  const enforce = (list: string[], code: number) => {
    assert.equal(code, 0);
    assert.equal(new Set(list).size, names.length);
    assert.deepEqual(list, names);
  };
  enforce(names, 0);
  assert.throws(() => enforce(names.slice(1), 0));
  assert.throws(() => enforce([...names.slice(1), names[1]], 0));
  assert.throws(() => enforce(names, 1));
}
console.log("PASS D6-BATCH");
