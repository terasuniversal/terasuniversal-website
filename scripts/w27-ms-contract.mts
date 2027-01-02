/**
 * W27 P2-f contract (OWNER GO "GO-W27-P2F-BILINGUAL-LOCAL"): the Bahasa Melayu pages stay a faithful version of the English ones.
 *  - English is the default: "/" renders the W27 components without language props and the switch is two plain links;
 *  - /ms has the same sections, in the same order, and the same destinations as "/";
 *  - no new facts: every number in the Malay homepage text also appears in the English source, unknown values stay unknown, and
 *    /ms/training matches data/courseCatalog.js course by course (slugs, durations, number of items in every list);
 *  - official names and the exact JKKP scope are kept; suspended claims (CIDB, MOF) do not come back through the translation;
 *  - dates, fees and seats come from the CRM through the shared session policy, whose decisions are only relabelled;
 *  - no unreleased media path, transcript or environment switch appears in the Malay files.
 * Run: node --experimental-transform-types scripts/w27-ms-contract.mts
 */
import { assertC4, d5 } from "./w27-d6-layer.mts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as ms from "../content/ms/w27.js";
import { courses, groups, page } from "../content/ms/training.js";
import { malayDuration, malaySessionLabels } from "../components/w27/sessionsMs.js";
import { describeSession } from "../lib/session-display.ts";
import { workingAtHeightProgrammes } from "../lib/working-at-height-programme.ts";
import { revertW27D1 } from "./w27-d1-approved.mts"; // W27 D-1 is later; the current header and links are proven in w27-d1-contract.mts
import { publicContact } from "../data/publicContact.js";

const root = new URL("../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
let failures = 0;
const check = (name: string, run: () => void) => {
  try { run(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.error(`FAIL ${name}: ${(error as Error).message}`); }
};
// Plain Node cannot resolve the extensionless imports of these two modules, so they are loaded as text with their imports bound.
const load = (path: string, bind: Record<string, unknown>) => {
  const names: string[] = [];
  const code = read(path).replace(/^import .*$/gm, "").replace(/^export const (\w+)/gm, (_m, n) => { names.push(n); return `const ${n}`; });
  return new Function(...Object.keys(bind), `${code}\nreturn { ${names.join(", ")} };`)(...Object.values(bind));
};
const en = load("components/w27/content.js", { publicContact: { email: "", phone: "", businessAddress: {} } });
const { courseCatalog } = load("data/courseCatalog.js", { workingAtHeightProgrammes });
const enPage = read("app/page.js");
const msPage = read("app/ms/page.js");
const header = read("components/w27/W27Header.js");
const before = (p: string) => revertW27D1(p, p === "app/page.js" ? d5(p, read(p)) : read(p));

check("English is the default: \"/\" passes no language props; the switch is two links, without script, cookie or redirect", () => {
  for (const tag of ["<W27Header />", "<W27Hero />", "<W27Testimonial />", "<W27Footer />", "<W27StickyCta />"]) assert.ok(enPage.includes(tag), tag);
  assert.match(before("components/w27/W27Header.js"), /export default function W27Header\(\{ t = EN, enHref = "\/", msHref = "\/ms" \}\)/);
  assert.match(header, /<a href=\{enHref\} lang="en" hrefLang="en"/);
  assert.match(header, /<a href=\{msHref\} lang="ms" hrefLang="ms"/);
  assert.doesNotMatch(header, /not yet available|navigator\.language|document\.cookie/);
});
check("client components never import the Malay content (no extra JavaScript on the English page)", () => {
  for (const name of ["w27/W27Header", "w27/W27StickyCta", "w27/W27HeroVideo", "w27/W27TestimonialPlayer", "HtmlLang"]) {
    const source = read(`components/${name}.js`);
    assert.match(source, /^"use client";/, name);
    assert.doesNotMatch(source, /(?:from|import)\s*\(?\s*["'][^"']*content\/ms/, name);
  }
});
check("server HTML language: the root layout's <html> is HtmlLang, which writes lang=\"ms\" only under /ms and on /privacy/ms, and \"en\" everywhere else", () => {
  const layout = read("app/layout.js");
  const htmlLang = read("components/HtmlLang.js");
  assert.match(layout, /^import HtmlLang from "\.\.\/components\/HtmlLang";$/m);
  assert.match(layout, /<HtmlLang className=\{montserrat\.variable \+ " " \+ poppins\.variable\}>/);
  assert.doesNotMatch(layout, /<html[\s>]/, "the layout no longer writes <html> itself");
  assert.match(htmlLang, /const \[first, second\] = useSelectedLayoutSegments\(\);\n  const malay = first === "ms" \|\| \(first === "privacy" && second === "ms"\);/); // C-1: exactly /privacy/ms is added
  assert.match(htmlLang, /<html lang=\{malay \? "ms" : "en"\} className=\{className\}>/);
  assert.doesNotMatch(htmlLang, /usePathname|headers\(|cookies\(|navigator|document\./, "no request data, so every page stays static");
  for (const path of ["app/ms/page.js", "app/ms/training/page.js"]) assert.match(read(path), /className=\{`\$\{s\.w27\} \$\{w27Body\.variable\}`\} lang="ms"/, path);
});
check("/ms has the sections of \"/\" in the same order", () => {
  const sections = (source: string) => [...source.matchAll(/<section className=\{[^>]*?\}(?: id="([\w-]+)")? aria-labelledby="([\w-]+)"/g)].map((m) => `${m[1] ?? ""}|${m[2]}`);
  assert.ok(sections(enPage).length >= 11);
  assert.deepEqual(sections(msPage), sections(enPage));
});
check("/ms links to the same destinations as \"/\" (programme information goes to /ms/training)", () => {
  const enPage = before("app/page.js"), msPage = before("app/ms/page.js");
  const hrefs = (source: string) => [...source.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]);
  const currentEn = read("app/page.js");
  assert.deepEqual(hrefs(currentEn), hrefs(d5("app/page.js", currentEn)), "MS05: every English literal route in order, including duplicates");
  // CTA-A: the enquiry buttons keep the page's own language; both exact links are required, and only these pairs are mapped.
  // C-1A adds the company button (the same form, opened for companies) and the Contact link.
  const enquiries = ["/enquiry?source=direct", "/enquiry?type=corporate&source=direct"];
  for (const enquiry of enquiries) {
    assert.ok(hrefs(enPage).includes(enquiry) && !hrefs(enPage).includes(`/ms${enquiry}`), `/ keeps the English ${enquiry}`);
    assert.ok(hrefs(msPage).includes(`/ms${enquiry}`) && !hrefs(msPage).includes(enquiry), `/ms keeps the Malay ${enquiry}`);
  }
  const own = [...enquiries, "/enquiry"];
  const programme = (href: string) => (/^\/(ms\/)?training/.test(href) ? "/training" : own.find((enquiry) => href === `/ms${enquiry}`) ?? href);
  assert.deepEqual([...new Set(hrefs(msPage).map(programme))].sort(), [...new Set(hrefs(enPage).map(programme))].sort());
  // C-1: the Malay menu opens the Malay calendar; only that exact pair is mapped.
  assert.deepEqual(ms.nav.map(([, href]) => (href === "/ms/calendar" ? "/calendar" : programme(href))), en.nav.map(([, href]: string[]) => href));
  assert.ok(ms.nav.some(([, href]) => href === "/ms/calendar") && !ms.nav.some(([, href]) => href === "/calendar"));
  assert.ok(ms.nav.some(([, href]) => href === "/ms/enquiry") && !ms.nav.some(([, href]) => href === "/enquiry"));
  assert.deepEqual(ms.hero.routes.map((r) => r.href), en.hero.routes.map((r: { href: string }) => r.href));
  assert.deepEqual(ms.industries.map((i) => i[2]), en.industries.map((i: string[]) => i[2]));
});
check("same structure: programmes, tracks, steps, reasons and industries have the same items", () => {
  const shape = (list: { image?: string | null; open?: boolean; rows: string[][] }[]) => list.map((p) => [p.image, p.open ?? false, p.rows.length]);
  assert.deepEqual(shape(ms.programmes), shape(en.programmes));
  assert.deepEqual(ms.programmes.map((p) => p.official), en.programmes.map((p: { name: string }) => p.name));
  assert.deepEqual(ms.programmes.map((p) => p.rows.map((r) => r[0])), en.programmes.map((p: { rows: string[][] }) => p.rows.map((r) => r[0])), "official course names kept");
  assert.deepEqual(ms.tracks.map((t) => t.levels), en.tracks.map((t: { levels: string[][] }) => t.levels));
  assert.equal(ms.journeys.corporate.steps.length, en.corporateSteps.length);
  assert.equal(ms.journeys.individual.steps.length, en.individualSteps.length);
  assert.equal(ms.why.items.length, en.why.length);
  assert.deepEqual(ms.hero.lines.map((l) => l[1]), en.hero.lines.map((l: unknown[]) => l[1]));
});
const valueMs = (value: string) => value.replace(/^(\d+) days$/i, "$1 hari").replace(/^To be confirmed$/, "Akan disahkan").replace(/^By scope$/, "Mengikut skop");
check("durations match, and unknown values stay unknown", () => {
  en.programmes.forEach((p: { rows: string[][] }, i: number) => assert.deepEqual(ms.programmes[i].rows.map((r) => r[1]), p.rows.map((r) => valueMs(r[1]))));
  assert.match(ms.tracks[2].sub, /akan disahkan/);
  assert.equal(ms.programmes[2].image, null, "the Supervisor card keeps its placeholder");
});
const strings = (value: unknown): string[] => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []);
check("no new numbers in the Malay homepage text", () => {
  const source = [enPage, read("components/w27/content.js"), read("components/w27/media.js"), read("components/w27/W27Footer.js")].join("\n");
  for (const text of strings(ms)) for (const n of text.replace(/^([/#]|w27-).*$/, "").match(/\d+/g) ?? []) assert.match(source, new RegExp(`\\b${n}\\b`), `${n} in "${text}"`);
});
check("official names and the exact JKKP scope; no suspended or unsupported claim", () => {
  const all = [...strings(ms), ...strings(courses), ...strings(page), ...strings(groups)].join("\n");
  assert.ok(all.includes("TERAS UNIVERSAL Sdn. Bhd.") && all.includes("HRD Corp") && all.includes("JKKP (DOSH)"));
  assert.equal(ms.OFFICIAL_SLOGAN, "Building Competence. Creating Opportunities.");
  assert.equal(ms.credentials.jkkpText.scope, "Perancah tiub: pemasang, pemeriksa dan penyelia.");
  assert.doesNotMatch(all, /CIDB|MOF\b|ISO ?\d|terbaik di|No\. ?1|dijamin|jaminan|100% lulus/i);
  assert.doesNotMatch(all, /RM ?\d|\b20\d\d-\d\d-\d\d\b/);
  assertC4(groups, [...strings(ms), ...strings(courses), ...strings(page)], publicContact);
});
check("/ms/training covers every catalogue course once, with the same durations and list lengths", () => {
  const slugs = courseCatalog.map((course: { slug: string }) => course.slug);
  assert.deepEqual(Object.keys(courses).sort(), [...slugs].sort());
  assert.deepEqual(groups.flatMap((g) => g.slugs).sort(), [...slugs].sort());
  for (const course of courseCatalog) {
    const t = (courses as Record<string, Record<string, string & string[]>>)[course.slug];
    assert.equal(t.duration, /^\d+ Days$/.test(course.duration) ? course.duration.replace(" Days", " hari") : "Tempoh kursus akan disahkan mengikut skop", `${course.slug}: duration`);
    for (const [key, source] of [["audience", course.audience], ["modules", course.modules], ["objectives", course.objectives], ["entry", course.entryRequirements]] as const) assert.equal(t[key]?.length, source?.length, `${course.slug}: ${key}`);
    for (const [key, source] of [["assessment", course.assessment], ["delivery", course.deliveryMode], ["completion", course.completion]] as const) assert.equal(Boolean(t[key]), Boolean(source), `${course.slug}: ${key} only when the catalogue states it`);
    assert.equal(t.assessment?.split(", ").length, course.assessment?.split(", ").length, `${course.slug}: assessment methods`);
  }
});
check("sessions: the shared policy decides, Malay only relabels", () => {
  const base = { id: "x", start_date: "2026-12-02", end_date: "2026-12-04", start_time: null, venue: "", delivery_mode: "", status: "published", capacity: 10, available_seats: 5, fee: 1500, registration_available: true };
  const label = (over: object) => { const view = describeSession({ ...base, ...over } as never, { locale: "ms-MY" }); return { view, text: malaySessionLabels(view, ms.calendar.session) }; };
  const open = label({});
  assert.equal(open.view.dateText, "2–4 Dis 2026");
  assert.deepEqual([open.text.actionText, open.text.feeShort, open.text.feeUnit, open.text.venueText], ["Daftar", "RM 1,500", "setiap peserta", "Tempat akan disahkan"]);
  assert.equal(label({ registration_available: false }).text.actionText, "Tanya", "never Register without the server flag");
  assert.equal(label({ fee: null }).text.feeShort, "Akan disahkan", "no invented price");
  assert.equal(label({ status: "full" }).text.actionText, "Tanya tarikh seterusnya");
  assert.equal(label({ venue: "Jitra" }).text.venueText, "Jitra", "recorded data is not rewritten");
  for (const [short, full] of Object.values(ms.calendar.session.actions)) assert.ok(full.includes(short), "visible label is part of the accessible name");
  assert.equal(malayDuration("10 Days", "hari"), "10 hari");
  assert.equal(malayDuration(null, "hari"), null);
});
check("SEO: own canonical per page, one reciprocal hreflang set on both homepages, English x-default", () => {
  assert.match(msPage, /alternates: \{ canonical: "\/ms" \}/);
  assert.match(read("app/ms/training/page.js"), /alternates: \{ canonical: "\/ms\/training" \}/);
  const alternates = read("components/w27/W27Alternates.js");
  for (const pair of [/hrefLang="en-MY" href=\{en\}/, /hrefLang="ms-MY" href=\{`\$\{CANONICAL_ORIGIN\}\/ms`\}/, /hrefLang="x-default" href=\{en\}/]) assert.match(alternates, pair);
  assert.match(read("components/w27/W27Hero.js"), /<W27Alternates \/>/);
  for (const path of ["app/ms/page.js", "app/ms/training/page.js"]) assert.match(read(path), /w27Body\.variable\}`\} lang="ms">/, `${path}: lang="ms" in the server HTML`);
});
check("footer: the Malay Privacy Notice behind the publication switch only; Terms and the eBook are never linked", () => {
  const footer = read("components/w27/W27FooterMs.js");
  assert.match(footer, /\{privacyPublished && <a className=\{s\.ftrLegal\} href=\{footer\.privacyLink\.href\}>/);
  assert.deepEqual(ms.footer.privacyLink, { label: "Notis Privasi", href: "/privacy/ms" });
  assert.doesNotMatch(JSON.stringify(ms) + JSON.stringify(page) + msPage, /\/terms|\/ebook/);
});
check("no unreleased media path, transcript text or review switch in the Malay files", () => {
  for (const path of ["content/ms/w27.js", "content/ms/training.js", "app/ms/page.js", "app/ms/training/page.js", "components/w27/W27FooterMs.js"]) assert.doesNotMatch(read(path), /w27-review|TERAS_W27|process\.env|\.mp4|\.webp|\.avif/, path);
});

console.log(failures ? `\n${failures} semakan GAGAL` : "\nSemua semakan LULUS");
process.exit(failures ? 1 : 0);
