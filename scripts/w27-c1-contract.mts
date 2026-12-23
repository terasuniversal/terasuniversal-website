/**
 * W27 Phase C-1 contract (OWNER GO "W27 PHASE C-1 APPROVED WITH AMENDMENTS", 23 Dec 2026).
 *  - Enquiry: individuals WhatsApp first and email second (email optional); companies email first and WhatsApp second
 *    (email mandatory). Email is a prefilled draft in the visitor's own app, offered only for a confirmed recipient. The
 *    form never calls an API, stores nothing and creates no CRM lead.
 *  - Pages: released TERAS photographs instead of AI illustrations; no internal wording shown to visitors.
 *  - Accessibility, language, certificate error text, session label and the four approved sitemap entries.
 * Synthetic data only: no real recipient, network, database or page rendering.
 * Run: node --experimental-transform-types scripts/w27-c1-contract.mts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emailRecipients, enquiryChannels, prepareEnquiry } from "../components/w27/enquiry/enquiry.js";
import { enquiry as en } from "../content/en/enquiry.js";
import { enquiry as ms } from "../content/ms/enquiry.js";
import { formatSessionVenue } from "../lib/session-display.ts";
import { W27_PIN, revertW27 } from "./w27-approved.mts";

const root = new URL("../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
let failures = 0;
const check = (name: string, run: () => void) => {
  try { run(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.error(`FAIL ${name}: ${(error as Error).message}`); }
};

const TEST = { individual: "individu@example.invalid", corporate: "syarikat@example.invalid" };
const courses = [{ slug: "basic", title: "Basic Course" }];
const person = { name: "Ujian Satu", phone: "0123456789", course: "basic" };
const company = { ...person, email: "pic@example.invalid", company: "Syarikat Ujian", participants: "11-25", location: "site", timeframe: "March" };
const prepare = (type: string, draft: object, over: object = {}) => prepareEnquiry({ draft, type, courses, copy: en, privacyAvailable: true, recipients: TEST, ...over } as never);

check("recipients: email stays off until the Owner confirms an address (both null), so only WhatsApp is offered", () => {
  assert.deepEqual(emailRecipients, { individual: null, corporate: null });
  for (const type of ["individual", "corporate"]) {
    assert.deepEqual(enquiryChannels(type), ["whatsapp"], type);
    const r = prepareEnquiry({ draft: company, type, courses, copy: en, privacyAvailable: true } as never);
    assert.deepEqual([r.errors, r.email], [{}, null], type);
    assert.match(String(r.href), /^https:\/\/wa\.me\/60195193834\?text=/, type);
  }
});
check("order: individual WhatsApp then email; corporate email then WhatsApp; each recipient is gated on its own", () => {
  assert.deepEqual(enquiryChannels("individual", TEST), ["whatsapp", "email"]);
  assert.deepEqual(enquiryChannels("corporate", TEST), ["email", "whatsapp"]);
  assert.deepEqual(enquiryChannels("corporate", { individual: TEST.individual, corporate: null } as never), ["whatsapp"]);
});
check("email field: optional for individuals, mandatory for companies, and checked when given", () => {
  assert.deepEqual(prepare("individual", person).errors, {});
  assert.deepEqual(prepare("individual", { ...person, email: "salah" }).errors, { email: "email" });
  assert.deepEqual(prepare("corporate", { ...company, email: "" }).errors, { email: "required" });
  assert.deepEqual(prepare("corporate", { ...company, email: " " }).email, null);
});
check("draft: right recipient, subject and body in both languages; the same words as WhatsApp; line breaks as CRLF", () => {
  for (const copy of [en, ms]) for (const [type, draft] of [["individual", person], ["corporate", company]] as const) {
    const { email, href } = prepare(type, draft, { copy });
    const url = new URL(email!.href!);
    assert.equal(url.protocol + url.pathname, `mailto:${TEST[type]}`);
    assert.equal(url.searchParams.get("subject"), `${copy.titles[type]}: Basic Course`);
    assert.equal(url.searchParams.get("body")!.replace(/\r\n/g, "\n"), email!.text);
    assert.equal(email!.text, new URL(href!).searchParams.get("text"));
    assert.deepEqual([...url.searchParams.keys()], ["subject", "body"], "no cc, bcc or other header");
  }
});
check("draft: visitor text cannot add a header, a line or a link parameter; a long message is offered for copying, never cut", () => {
  const { email } = prepare("individual", { ...person, question: "a\r\nbcc: x@example.invalid&cc=y@example.invalid?to=z" });
  const url = new URL(email!.href!);
  assert.deepEqual([...url.searchParams.keys()], ["subject", "body"]);
  assert.equal(email!.text.split("\n").filter((l) => /^bcc/i.test(l)).length, 0);
  const long = prepare("individual", { ...person, question: "é".repeat(500) }).email!;
  assert.equal(long.href, null);
  assert.ok(long.text.includes("é".repeat(500)));
});
check("privacy: no Privacy Notice, no message on either channel", () => {
  for (const privacyAvailable of [false, undefined, "true"]) for (const type of ["individual", "corporate"]) {
    const r = prepare(type, company, { privacyAvailable });
    assert.deepEqual([r.href, r.email], [null, null], `${type} ${privacyAvailable}`);
  }
  assert.match(read("components/w27/enquiry/EnquiryPage.js"), /privacyAvailable=\{privacyPublished\}/);
});
check("no CRM ingestion: the enquiry form makes no request, stores nothing and never names an API route", () => {
  for (const p of ["components/w27/enquiry/enquiry.js", "components/w27/enquiry/EnquiryForm.js", "components/w27/enquiry/EnquiryPage.js", "app/enquiry/page.js", "app/ms/enquiry/page.js"]) {
    assert.doesNotMatch(code(p), /\bfetch\(|XMLHttpRequest|sendBeacon|\/api\/|request-proposal|supabase|"use server"|action=\{|localStorage|sessionStorage|document\.cookie/, p);
  }
});

const RELEASED: Record<string, string> = {
  "course-card-scaffolding-T095.webp": "app/about/page.js",
  "course-card-wah-T495.webp": "content/en/training.js",
  "course-card-inspector-T234.webp": "data/trainingGallery.js",
};
check("imagery: /about, /training and /gallery show only released TERAS photographs, unchanged since the pin", () => {
  for (const [file, page] of Object.entries(RELEASED)) assert.ok(read(page).includes(`/images/v2/${file}`), page);
  for (const p of ["app/about/page.js", "app/training/page.js", "app/gallery/page.js", "content/en/training.js", "data/trainingGallery.js", "components/premium/PremiumFooter.js"]) {
    assert.doesNotMatch(code(p), /male-branded|ai-classroom|hero-(?:v3r2|r1-3)|AI-generated|\baiNote\b/, p);
  }
  const listed = [...read("data/trainingGallery.js").matchAll(/"\/images\/v2\/([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(listed, Object.keys(RELEASED).sort());
});
check("no internal wording on the homepages: no release, consent or placeholder text in the sources that render them", () => {
  for (const p of ["app/page.js", "app/ms/page.js", "content/ms/w27.js", "components/w27/content.js", "components/w27/media.js", "components/w27/W27Hero.js", "components/w27/W27Testimonial.js", "components/w27/W27Photo.js"]) {
    assert.doesNotMatch(code(p), /photo to come|pending owner|\bplaceholder\b|written consent is recorded|gambar akan datang|menunggu kelulusan|persetujuan bertulis/i, p);
  }
});
check("accessibility: header strip in a landmark, visible words in the button name, distinct table region, focusable tables", () => {
  const header = read("components/premium/PremiumHeader.js");
  assert.match(header, /role="region" aria-label="Company information"/);
  assert.doesNotMatch(header, /aria-label=\{registerCta/);
  assert.match(read("components/TrainingComparison.js"), /tabIndex=\{0\} role="region" aria-label="Programme comparison table"/);
  assert.match(read("components/legal/LegalDocument.js"), /tabIndex=\{0\} role="group" aria-label=\{title\}/);
});
check("certificate: the two error sentences have a real apostrophe, and nothing else in the file changed", () => {
  const p = "app/verify/VerificationResult.tsx", now = read(p);
  assert.doesNotMatch(now, /&apos;t/);
  assert.equal(now.replace(/couldn’t/g, "couldn&apos;t"), revertW27(p, now));
});
check("sessions: the stored value \"public\" gets visitor wording in each language; other values stay as recorded", () => {
  assert.equal(formatSessionVenue({ delivery_mode: "public", venue: "Jitra" }), "Public class · Jitra");
  assert.equal(formatSessionVenue({ delivery_mode: "public", venue: null }, "ms-MY"), "Kelas awam");
  assert.equal(formatSessionVenue({ delivery_mode: "Public", venue: null }), "Public");
});
check("sitemap: exactly the four approved entries are added; the Malay calendar stays out and noindex", () => {
  const paths = (t: string) => [...t.matchAll(/\["([^"]*)", "(?:weekly|monthly)"/g)].map((m) => m[1]);
  const now = read("app/sitemap.js"), before = paths(revertW27("app/sitemap.js", now));
  assert.deepEqual(paths(now), [...before, "/ms", "/ms/training", "/enquiry", "/ms/enquiry"]);
  assert.match(read("app/ms/calendar/page.js"), /robots: \{ index: false, follow: false \}/);
  for (const p of ["app/enquiry/page.js", "app/ms/enquiry/page.js", "app/ms/page.js", "app/ms/training/page.js"]) assert.doesNotMatch(read(p), /index: false/, p);
});
check("the pin is the released main this phase is built on", () => assert.equal(W27_PIN, "10ba180c7e5ccfe0528c6fb188a064d372d67a8c"));

if (failures) { console.error(`${failures} failed`); process.exit(1); }
