import { d5 } from "./w27-d6-layer.mts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { footerContent } from "../content/en/footer.js";
import { publicContact } from "../data/publicContact.js";
import { brand, companyProfile } from "../data/companyProfile.js";
import { revertPublicFirst, PF_CHANGED, PF_ADDED, PF_WITHHELD } from "./public-first-approved.mts";
import { CONTRACT_BASE, changedSinceBase } from "./contract-base.mts";
import { revertW2Privacy } from "./w2-privacy-approved.mts";
import { revertW27D1 } from "./w27-d1-approved.mts"; // W27 D-1 is later: undone first, in the one file reader below; what D-1 shows is proven in w27-d1-contract.mts

// Phase S4D-2D (owner-approved): the Premium footer. components/Footer.js is also rendered by the registration page,
// the 404 page and the dead app/verify/page.js, so the Premium footer is a separate component used only by the approved
// informational routes, and the shared footer stays byte-for-byte as it was. Proves the logo, contact details and
// slogan come from the verified sources, every link points at a route that exists, and no policy, eBook or placeholder
// link is introduced.
const root = new URL("../", import.meta.url);
const rootPath = fileURLToPath(root);
// Only this historical reader sees the verified parent. No replacement of global reads.
const priorInputs = new Set(["app/about/page.js","app/corporate-training/page.js","app/industries/[slug]/page.js","app/industries/page.js","app/page.js","app/services/page.js","app/training/[slug]/page.js","components/TrainingFinder.js","components/w27/content.js","content/en/course-seo.js","content/en/enquiry.js","content/en/privacy.js","content/en/scaffolding.js","content/en/training.js","content/ms/enquiry.js","content/ms/privacy.js","content/ms/training.js","content/ms/w27.js"]);
const d6HistoricalInput = (file: string, current: string) => priorInputs.has(file) ? d5(file, current) : current;
const read = (path: string) => revertW27D1(path, d6HistoricalInput(path, readFileSync(new URL(path, root), "utf8")).replace(/\r\n/g, "\n"));
const atHead = (path: string) => execFileSync("git", ["show", `${CONTRACT_BASE}:${path}`], { cwd: rootPath, encoding: "utf8" }).replace(/\r\n/g, "\n");
let failures = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); console.log(`LULUS ${name}`); } catch (error) { failures += 1; console.log(`GAGAL ${name} -> ${(error as Error).message.split("\n")[0]}`); }
};

const footer = read("components/premium/PremiumFooter.js");
const css = read("components/premium/footer.module.css");
const content = read("content/en/footer.js");
// W27 P2-a (OWNER GO, approved B-5 decisions; local until a separate GO-GIT): "/" now renders the W27 footer
// (components/w27/W27Footer.js, checked at the end of this contract), so app/page.js leaves APPROVED.
const APPROVED = ["app/training/page.js", "app/training/[slug]/page.js", "app/training/scaffolding-competency/page.js", "app/calendar/page.js", "app/about/page.js", "app/services/page.js", "app/corporate-training/page.js", "app/services/scaffolding/page.js", "app/industries/page.js", "app/industries/[slug]/page.js", "app/resources/page.js", "app/faq/page.js", "app/gallery/page.js", "app/stories/page.js", "app/search/page.js", "app/contact/page.js", "app/request-proposal/page.js", "app/insights/page.js",
  // S5B-1B Round 1 (owner-approved): the article page, the proposal success page and the 404 page.
  "app/insights/[slug]/page.js", "app/request-proposal/success/page.js", "app/not-found.js",
  // S5B-1B Round 2: the local-only draft legal pages (gated by TERAS_LEGAL_DRAFTS, noindex).
  "app/privacy/[[...lang]]/page.js", "app/terms/[[...part]]/page.js",
  // S6: the local-preview eBook landing page (gated by TERAS_EBOOK_PREVIEW, noindex).
  "app/ebook/[[...ebook]]/page.js",
  // W9-G3 (owner-approved): the eBook email verification page (exists only when TERAS_EBOOK_PUBLIC is "on", noindex).
  "app/ebook/verify/[[...verify]]/page.js"];
const LEGACY = ["app/registration/[scheduleId]/page.tsx", "app/verify/page.js"];

check("logo: the official white vector from the logo pack, whole, at its intrinsic ratio, served as is", () => {
  assert.match(footer, /const LOGO_SRC = "\/brand\/teras-universal-logo-white\.svg";/);
  assert.match(footer, /<Image src=\{LOGO_SRC\} alt=\{text\.logoAlt\} width=\{1184\} height=\{847\} unoptimized \/>/);
  assert.equal(footerContent.logoAlt, "TERAS UNIVERSAL");
  assert.match(read("scripts/premium-header-contract.mts"), /teras-universal-logo-white\.svg/);
  assert.match(css, /\.logo img \{[^}]*height: 96px; width: auto; max-width: none; object-fit: contain;/);
  assert.doesNotMatch(css, /\.logo img \{[^}]*\bwidth: \d/);
});
check("server component: no client JavaScript added", () => assert.doesNotMatch(footer, /["']use client["']|useState|useEffect/));
check("identity: company name and slogan match the verified company profile", () => {
  assert.equal(footerContent.company, companyProfile.name);
  assert.equal(footerContent.slogan, brand.tagline);
  assert.equal(footerContent.slogan, "Building Competence. Creating Opportunities.");
});
check("contact: owner-confirmed email, phone and website; email and tel: number from the shared contact source", () => {
  assert.equal(publicContact.email, "admin@terasuniversal.com.my");
  assert.match(footer, /href=\{`mailto:\$\{email\}`\}/);
  assert.match(footer, /const tel = phone\.replace\(\/\[\^\+\\d\]\/g, ""\);/);
  assert.equal(publicContact.phone.replace(/[^+\d]/g, ""), "+60195193834");
  assert.equal(footerContent.contact.phoneDisplay, "019-519 3834");
  assert.equal(footerContent.contact.website, "www.terasuniversal.com.my");
  assert.ok(!footer.includes("training@") && !content.includes("training@"), "no training@ literal");
});
check("links: every footer destination is an existing route (and every #anchor exists on its page)", () => {
  const hrefs = [...footerContent.groups.flatMap((group) => group.links.map(([, href]) => href))];
  assert.ok(hrefs.length >= 10);
  for (const href of hrefs) {
    const [path, hash] = href.split("#");
    const page = path === "/" ? "app/page.js" : `app${path}/page.js`;
    assert.ok(existsSync(new URL(page, root)) || existsSync(new URL(page.replace(/\.js$/, ".tsx"), root)), `${href}: no route`);
    if (hash) assert.match(read(page), new RegExp(`\\["${hash}", `), `${href}: anchor id not found`);
  }
  assert.equal(new Set(hrefs).size, hrefs.length, "duplicate destination");
  assert.equal(footerContent.actions.whatsapp.href, "https://wa.me/60195193834");
});
check("links: no policy, eBook, placeholder or invented destination (apart from the gated W2 Privacy Notice link)", () => {
  // Code only: the comments in these files document that no other policy page is linked. W2 Phase 1 adds exactly one
  // link, undone here by revertW2Privacy and proved below to render only once the Privacy Notice is published.
  const code = (revertW2Privacy("content/en/footer.js", content) + revertW2Privacy("components/premium/PremiumFooter.js", footer)).replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(code, /privacy|terms|policy|pdpa|cookie|\/ebook|href="#"|href: "#"|"#"\]/i);
});
check("W2 Phase 1: the Privacy Notice link is the same-tab /privacy link and renders only while privacyPublished", () => {
  assert.deepEqual(footerContent.privacyLink, { label: "Privacy Notice", href: "/privacy" });
  assert.match(footer, /^import \{ privacyPublished \} from "\.\.\/\.\.\/lib\/privacy-publication";$/m);
  assert.equal((footer.match(/privacyLink/g) ?? []).length, 2);
  assert.match(footer, /\{privacyPublished && <p><a className=\{styles\.legal\} href=\{text\.privacyLink\.href\}>\{text\.privacyLink\.label\}<\/a><\/p>\}/);
  assert.doesNotMatch((footer + content).replace(/^\s*\/\/.*$/gm, ""), /\/terms|\/ebook|target="_blank"[^>]*privacy/i);
  assert.match(css, /\.bottomRow \.legal \{[^}]*min-height: 32px;/);
});
check("statements: only the existing copyright and AI-imagery note, no new legal or compliance claim", () => {
  const before = atHead("components/Footer.js");
  assert.ok(before.includes("&copy; 2026 TERAS UNIVERSAL SDN. BHD. All rights reserved."));
  // S5B-1B Round 1: same wording, year supplied at render time (Malaysia time) instead of hard-coded.
  assert.equal(typeof footerContent.copyright, "function");
  assert.equal(footerContent.copyright("2026"), "© 2026 TERAS UNIVERSAL SDN. BHD. All rights reserved.");
  assert.match(footer, /timeZone: "Asia\/Kuala_Lumpur"/);
  assert.match(footer, /\{text\.copyright\(year\)\}/);
  assert.doesNotMatch(footer, /"use client"/);
  assert.ok(read("components/Footer.js").includes(footerContent.aiNote));
  assert.doesNotMatch(content, /DOSH|JKKP|CIDB|NIOSH|HRD ?Corp|accredit|certified|approved by|ISO \d/i);
});
check("accessibility: labelled navigation groups with headings, an address element, new-tab notice, no extra <main>", () => {
  assert.match(footer, /<nav className=\{styles\.group\} aria-labelledby=\{group\.id\}/);
  assert.match(footer, /<h2 id=\{group\.id\}/);
  assert.match(footer, /<address className=\{styles\.contact\}>/);
  assert.match(footer, /target="_blank" rel="noreferrer"[\s\S]*?className="sr-only"/);
  assert.doesNotMatch(footer, /<main\b/);
  assert.match(css, /\.footer a:focus-visible \{ outline: 3px solid var\(--px-white\)/);
});
check("visibility: the footer link groups override the legacy global nav rule that hides every <nav> below 921px", () => {
  assert.match(read("app/globals.css"), /@media \(max-width: ?920px\)\s*\{[^}]*\bnav\s*\{\s*display:\s*none/);
  assert.match(css, /^\.grid \.group \{ display: block;/m);
  assert.doesNotMatch(css, /@media[^{]*\{[^}]*\.grid \.group \{[^}]*display: none/);
});
check("scope: the approved informational routes use PremiumFooter exactly once and no longer import the shared footer", () => {
  const out = execFileSync("git", ["grep", "-l", "--untracked", "components/premium/PremiumFooter", "--", "app", "components"], { cwd: rootPath, encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").sort(), [...APPROVED].sort());
  for (const path of APPROVED) {
    const page = read(path);
    assert.equal((page.match(/<PremiumFooter \/>/g) ?? []).length, 1, path);
    assert.doesNotMatch(page, /components\/Footer"|<Footer \/>/, path);
  }
});
check("landmarks (S5B-1B Round 2): on every approved route the footer sits after </main>, never inside it", () => {
  for (const path of APPROVED) {
    const page = read(path);
    assert.match(page, /<\/main>\s*<PremiumFooter \/>/, path);
    // Comments may mention <main>, and a page may have an early "not found" return with its own <main>; each render
    // still has exactly one.
    const code = page.replace(/^\s*\/\/.*$/gm, "").replace(/^\s*if \([^)]*\) return <main[\s\S]*?<\/main>;$/gm, "");
    assert.equal((code.match(/<main\b/g) ?? []).length, 1, `${path}: one <main>`);
  }
});
check("scope: registration and the dead verify page keep the shared footer and are unchanged against HEAD", () => {
  const out = execFileSync("git", ["grep", "-l", "--untracked", 'components/Footer"', "--", "app"], { cwd: rootPath, encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").sort(), [...LEGACY].sort());
  // Public-First launch fixes (owner-approved): revertPublicFirst() undoes only those named edits (scripts/public-first-approved.mts),
  // so this check still proves everything else is exactly what it approved; scripts/public-first-launch-contract.mts covers the fixes.
  for (const path of LEGACY) assert.equal(revertPublicFirst(path, read(path)), atHead(path), path);
});
check("the shared footer is untouched by this phase (blob hash recorded in the S4D-2A/2D preflight)", () => {
  // W2-A (owner-approved): the address edit is undone first (scripts/w2a-address-approved.mts); everything else is pinned.
  const reverted = revertPublicFirst("components/Footer.js", revertW27D1("components/Footer.js", readFileSync(new URL("components/Footer.js", root), "utf8")));
  assert.equal(execFileSync("git", ["hash-object", "--stdin", "--path=components/Footer.js"], { cwd: rootPath, encoding: "utf8", input: reverted }).trim(), "7b63674a24674cfec55cba90e02645658e35ee5d");
});

// ---- W27 P2-a: the Website 2027 footer on "/" and the homepage anchors other pages link to -----------------------
const w27Home = read("app/page.js");
const w27Footer = read("components/w27/W27Footer.js");
const routeFile = (path: string) => ["page.js", "page.tsx"].some((file) => existsSync(new URL(`app${path === "/" ? "" : path}/${file}`, root)));
check("W27: \"/\" renders W27Footer exactly once, after </main>; no PremiumFooter or shared footer on \"/\"", () => {
  assert.equal((w27Home.match(/<W27Footer \/>/g) ?? []).length, 1);
  assert.match(w27Home, /<\/main>\s*<W27Footer \/>/);
  assert.doesNotMatch(w27Home, /PremiumFooter|components\/Footer"|<Footer \/>/);
  assert.match(w27Footer, /<footer className=/);
});
check("W27: every W27 footer link is an existing route (and every #anchor exists on its page)", () => {
  const hrefs = [...w27Footer.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 12, `links: ${hrefs.length}`);
  for (const href of hrefs) {
    const [path, hash] = href.split("#");
    const course = /^\/training\/([a-z0-9-]+)$/.exec(path);
    assert.ok(routeFile(path) || (course && read("data/courseCatalog.js").includes(`slug: "${course[1]}"`)), `${href}: no route`);
    if (hash) assert.ok(read(`app${path}/page.js`).includes(hash), `${href}: anchor not found`);
  }
});
check("W27: no policy, eBook, placeholder or invented destination in the W27 footer (apart from the gated Privacy link)", () => {
  // W27 P2-c: the one allowed legal link is removed here (exactly as written, proved below) before the ban is checked.
  const gated = "{privacyPublished && <a className={s.ftrLegal} href={footerContent.privacyLink.href}>{footerContent.privacyLink.label}</a>}";
  assert.equal(w27Footer.split(gated).length, 2, "the gated Privacy link appears exactly once");
  const code = w27Footer.replace(gated, "").replace(/^import \{ (footerContent|privacyPublished) \} from "[^"]+";$/gm, "")
    .replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(code, /privacy|terms|policy|pdpa|cookie|\/ebook|href="#"|href: "#"/i);
  assert.doesNotMatch(code, /training@/);
});
check("W27 P2-c: the W27 Privacy link is the shared same-tab /privacy link and renders only while privacyPublished", () => {
  assert.deepEqual(footerContent.privacyLink, { label: "Privacy Notice", href: "/privacy" });
  assert.match(w27Footer, /^import \{ privacyPublished \} from "\.\.\/\.\.\/lib\/privacy-publication";$/m);
  assert.match(w27Footer, /^import \{ footerContent \} from "\.\.\/\.\.\/content\/en\/footer";$/m);
  const w27Code = w27Footer.replace(/^\s*\/\/.*$/gm, "");
  assert.equal((w27Code.match(/privacyLink/g) ?? []).length, 2, "label and href of the one link");
  assert.equal((w27Code.match(/privacyPublished/g) ?? []).length, 2, "the import and the one gate");
  assert.doesNotMatch(w27Footer.replace(/^\s*\/\/.*$/gm, ""), /\/terms|\/ebook|target="_blank"|PrivacyNoticeLink/);
  // The link sits in the bottom row of the footer, after the copyright line, as in PremiumFooter.
  assert.match(w27Footer, /<div className=\{`\$\{s\.wrap\} \$\{s\.ftrBase\}`\}><span>© [^<]+<\/span>\{privacyPublished && /);
});
check("W27: every \"/#anchor\" linked from another page exists on \"/\" or is redirected by a legacy-anchor map", () => {
  const legacy = read("components/home/LegacyAnchors.js") + read("components/w27/W27LegacyAnchors.js");
  const redirected = new Set([...legacy.matchAll(/^\s{2}"?([a-z-]+)"?: "[^"]+",$/gm)].map((m) => m[1]));
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "app", "components", "lib", "content", "data"], { cwd: rootPath, encoding: "utf8" })
    .split("\n").filter((path) => /\.(js|jsx|ts|tsx)$/.test(path) && !path.startsWith("components/home/") && !path.startsWith("components/w27/") && path !== "app/page.js");
  const inbound = new Set(files.flatMap((path) => [...read(path).matchAll(/["'`]\/#([a-z][a-z0-9-]*)["'`]/g)].map((m) => m[1])));
  assert.ok(inbound.has("contact") && inbound.has("faq"), `inbound anchors: ${[...inbound].join(", ")}`);
  for (const id of inbound) assert.ok(new RegExp(`\\bid="${id}"`).test(w27Home) || redirected.has(id), `/#${id} lands nowhere on "/"`);
  for (const id of ["faq", "newsletter", "delivery", "training", "services", "home"]) assert.ok(redirected.has(id), `legacy #${id} not redirected`);
});

console.log(failures ? `\n${failures} semakan GAGAL` : "\nSemua semakan LULUS");
process.exit(failures ? 1 : 0);
