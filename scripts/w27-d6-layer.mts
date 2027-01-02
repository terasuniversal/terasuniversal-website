// D-6 proposal. Only the named historical reads below may project back to D-5.
// Verify the externally supplied SHA256SUMS before running any of these scripts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const pinsPath = "scripts/w27-d6-pins.json";
type Pin = { path: string; before: { blob: string; sha256: string } | null; after: { blob: string; sha256: string } };
const pinFile = (p: string) => {
  const file = resolve(root, p);
  assert.ok(lstatSync(file).isFile(), p);
  return readFileSync(file);
};
const digest = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");
const blob = (buf: Buffer) => createHash("sha1").update("blob " + buf.length + "\0").update(buf).digest("hex");
const git = (...args: string[]) => execFileSync("git", ["--no-optional-locks", ...args], { cwd: root, maxBuffer: 16 * 1024 * 1024 });
const text = (...args: string[]) => git(...args).toString("utf8").trimEnd();
const parent = "821c74af98876957d2d4d47dd84cc5d9d30e2438";
const pins: { parent: string; applicationPatch: string; app: Pin[]; qa: Pin[] } = JSON.parse(pinFile(pinsPath).toString("utf8"));
assert.equal(pins.parent, parent);
assert.equal(pins.applicationPatch, "0ae35b550cbd8507a467cddb0d015eeb93f23951de8028e0be3ff9acca2d2c73");
const byPath = new Map(pins.app.map(row => [row.path, row]));
const verify = (bytes: Buffer, pin: NonNullable<Pin["before"]>, name: string) => {
  assert.equal(digest(bytes), pin.sha256, name + " SHA-256");
  assert.equal(blob(bytes), pin.blob, name + " Git blob");
};

export function verifyD6Scope(anchor: string) {
  assert.match(anchor, /^[0-9a-f]{64}$/);
  assert.equal(digest(pinFile(pinsPath)), anchor, "supply the independently reviewed pin file hash");
  assert.equal(byPath.size, 21);
  assert.equal(pins.app.length, 21);
  assert.equal(pins.qa.length, 35);
  const head = text("rev-parse", "HEAD");
  const parents = (h: string) => text("rev-list", "--parents", "-n", "1", h).split(" ").slice(1);
  const stage = process.env.W27_D6_STAGE;
  const candidate = process.env.W27_D6_COMMIT ?? "", merge = process.env.W27_D6_MERGE ?? "";
  assert.ok(stage === "local" || stage === "commit" || stage === "merge");
  if (stage === "local") assert.deepEqual([head, candidate, merge], [parent, "", ""]);
  else {
    assert.match(candidate, /^[a-f0-9]{40}$/);
    assert.deepEqual(parents(candidate), [parent]);
    if (stage === "commit") assert.deepEqual([head, merge], [candidate, ""]);
    else { assert.match(merge, /^[a-f0-9]{40}$/); assert.equal(head, merge); assert.deepEqual(parents(head), ["10ba180c7e5ccfe0528c6fb188a064d372d67a8c", candidate]); }
  }
  if (head !== parent) {
    const lineage = parents(head);
    if (lineage.length === 2) {
      assert.equal(lineage[0], "10ba180c7e5ccfe0528c6fb188a064d372d67a8c", "changed main or wrong parent order");
      assert.deepEqual(parents(lineage[1]), [parent]);
      assert.equal(text("rev-parse", head + "^{tree}"), text("rev-parse", lineage[1] + "^{tree}"), "merge altered tree");
    } else assert.deepEqual(lineage, [parent]);
  }
  assert.equal(text("diff", "--cached", "--name-only"), "", "staged paths");
  if (head !== parent) assert.equal(text("status", "--porcelain", "--untracked-files=all"), "");
  const expected = [...pins.app, ...pins.qa].map(r => (r.before ? "M" : "A") + "\t" + r.path);
  expected.push("A\t" + pinsPath);
  const actual = text("diff", "--no-renames", "--name-status", parent, "--").split("\n").filter(Boolean);
  for (const p of text("ls-files", "--others", "--exclude-standard").split("\n").filter(Boolean)) actual.push("A\t" + p);
  const paths = [...pins.app, ...pins.qa].map(r => r.path).concat(pinsPath);
  assert.equal(new Set(paths).size, pins.app.length + pins.qa.length + 1);
  assert.deepEqual(paths.sort(), ["app/about/page.js","app/corporate-training/page.js","app/industries/[slug]/page.js","app/industries/page.js","app/page.js","app/services/page.js","app/training/[slug]/page.js","components/TrainingFinder.js","components/w27/content.js","content/en/course-seo.js","content/en/enquiry.js","content/en/privacy.js","content/en/scaffolding.js","content/en/training.js","content/ms/enquiry.js","content/ms/privacy.js","content/ms/training.js","content/ms/w27.js","data/courseCatalog.js","data/faq.js","data/industries.js","scripts/course-session-map-contract.mts","scripts/f1-s6.test.mts","scripts/ft1a-course-page-contract.mts","scripts/ft1r1-foundation.test.mts","scripts/inv-a1-foundation.test.mts","scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/s6-content-contract.mts","scripts/scaffolding-category-contract.mts","scripts/sfft02-approved.test.mts","scripts/sfft02-w2-approved.test.mts","scripts/sfft02-w3-approved.test.mts","scripts/sfux02-d1-approved.test.mts","scripts/training-catalogue-contract.mts","scripts/w27-approved.test.mts","scripts/w27-c1-contract.mts","scripts/w27-d1-contract.mts","scripts/w27-d6-batch.mts","scripts/w27-d6-layer.mts","scripts/w27-d6-pins.json","scripts/w27-d6-suite.mts","scripts/w27-layer-order.test.mts","scripts/w27-legacy-unreferenced-contract.mts","scripts/w27-legacy-unreferenced.test.mts","scripts/w27-ms-contract.mts","scripts/w3-public-content-contract.mts","scripts/w6seo-a1-contract.mts","scripts/w8h-homepage-contract.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts","scripts/w9lp-lc.test.mts"]);
  assert.deepEqual(actual.sort(), expected.sort(), "D-6 scope");
  assert.equal(text("diff", "--no-renames", "--summary", parent).split("\n").filter(l => l && !/^ create mode 100644 /.test(l)).length, 0);
  for (const row of [...pins.app, ...pins.qa]) {
    verify(pinFile(row.path), row.after, row.path);
    if (row.before) verify(git("show", parent + ":" + row.path), row.before, row.path);
  }
  const delta = git("diff", "--full-index", "--binary", "--no-color", "--no-ext-diff", "--no-textconv", parent, "--", ...pins.app.map(r => ":(literal)" + r.path));
  assert.equal(digest(delta), pins.applicationPatch, "exact application patch");
}

// Deliberately not a global read hook. The live assertions never consume these bytes.
const history = new Set(["app/about/page.js","app/corporate-training/page.js","app/industries/[slug]/page.js","app/industries/page.js","app/page.js","app/services/page.js","app/training/[slug]/page.js","components/TrainingFinder.js","components/w27/content.js","content/en/course-seo.js","content/en/enquiry.js","content/en/privacy.js","content/en/scaffolding.js","content/en/training.js","content/ms/enquiry.js","content/ms/privacy.js","content/ms/training.js","content/ms/w27.js","data/courseCatalog.js","data/industries.js","scripts/f1-s6.test.mts","scripts/ft1a-course-page-contract.mts","scripts/ft1r1-foundation.test.mts","scripts/inv-a1-foundation.test.mts","scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/s6-content-contract.mts","scripts/scaffolding-category-contract.mts","scripts/sfft02-approved.test.mts","scripts/sfft02-w2-approved.test.mts","scripts/sfft02-w3-approved.test.mts","scripts/sfux02-d1-approved.test.mts","scripts/training-catalogue-contract.mts","scripts/w27-c1-contract.mts","scripts/w27-layer-order.test.mts","scripts/w27-legacy-unreferenced-contract.mts","scripts/w27-ms-contract.mts","scripts/w3-public-content-contract.mts","scripts/w6seo-a1-contract.mts","scripts/w8h-homepage-contract.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts","scripts/w9lp-lc.test.mts"]);
export function d5(path: string, current: string) {
  assert.ok(history.has(path), "unexpected historical projection: " + path);
  return readVerifiedParent(path, current);
}
// Fixed exception for R2 hash comparison only. d5("data/faq.js", ...) must continue to reject.
export function d5FaqForR2(current: string) { return readVerifiedParent("data/faq.js", current); }
function readVerifiedParent(path: string, current: string) {
  const row = byPath.get(path) ?? pins.qa.find(q => q.path === path);
  assert.ok(row?.before, path);
  assert.equal(current, pinFile(path).toString("utf8"), path);
  verify(Buffer.from(current), row.after, path);
  const original = git("show", parent + ":" + path);
  verify(original, row.before, path);
  return original.toString("utf8");
}

export const courses8 = [
  "working-at-height", "confined-space-safety", "basic-scaffolder-level-1", "intermediate-scaffolder-level-2",
  "advanced-scaffolder-level-3", "scaffolding-inspector-basic", "scaffolding-inspector-intermediate", "scaffolding-inspector-advanced",
];
export const topics2 = ["safety-passport", "lifting-awareness"];
export const c4 = "Kategori ini berasingan daripada laluan perancah. Safety Passport dan Lifting Awareness ialah topik pertanyaan sahaja. Untuk kedua-dua topik ini, hubungi TERAS melalui WhatsApp di +60 19-519 3834 atau e-mel admin@terasuniversal.com.my.";
export const c4en = "Each course below has its own page. Safety Passport and Lifting Awareness are enquiry topics only. For either topic, contact TERAS on WhatsApp at +60 19-519 3834 or email admin@terasuniversal.com.my.";
type Group = { id: string; text: string };
export function assertC4(groups: Group[], other: string[], contact: { email: string; phone: string }) {
  const allowed = groups.filter(g => g.id === "keselamatan");
  assert.equal(allowed.length, 1);
  assert.equal(allowed[0].text, c4);
  assert.equal(contact.email, "admin@terasuniversal.com.my");
  assert.equal(contact.phone, "+60 19-519 3834");
  const rest = groups.map(g => g === allowed[0] ? { ...g, text: "" } : g);
  assert.doesNotMatch([...other, JSON.stringify(rest)].join("\n"), /@terasuniversal/i);
  assert.doesNotMatch([...other, JSON.stringify(groups)].join("\n"), /RM ?\d|\b20\d\d-\d\d-\d\d\b/);
}
