/**
 * W27 Phase C-1 contract (OWNER GO "W27 PHASE C-1 APPROVED WITH AMENDMENTS", 23 Dec 2026).
 *  - Enquiry: individuals WhatsApp first and email second (email optional); companies email first and WhatsApp second
 *    (email mandatory). Email is a prefilled draft in the visitor's own app, offered only for a confirmed recipient. The
 *    form never calls an API, stores nothing and creates no CRM lead.
 *  - C-1A (24 Dec 2026): both recipients confirmed; W27 corporate and Contact links open this form, not the old CRM-lead forms.
 *  - C-4A (24 Dec 2026): a language change keeps the chosen type, course and date, never personal details; no email link without a Privacy Notice.
 *  - Pages: released TERAS photographs instead of AI illustrations; no internal wording shown to visitors.
 *  - Accessibility, language, certificate error text, session label and the four approved sitemap entries.
 *  - C-4B (24 Dec 2026): the page's own address follows the form, so Back and reload keep the same choices; no control works before the form is running.
 *  - C-4C (24 Dec 2026): the form, both language links and the address change in the same event as the choice, not in a later effect; a dated draft names that exact date.
 *  - C4DA-01 (24 Dec 2026): the old sticky bar is also absent when Vercel renders the homepage under its internal path "/index".
 * Synthetic visitor data only; nothing is sent: no network, database or page rendering (C4DA-01 renders the one bar component on its own).
 * Run: node --experimental-transform-types scripts/w27-c1-contract.mts
 */
import { d5 } from "./w27-d6-layer.mts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { emailRecipients, enquiryChannels, enquiryPrefill, enquirySearch, prepareEnquiry, toEnquiryForm } from "../components/w27/enquiry/enquiry.js";
import { enquiry as en } from "../content/en/enquiry.js";
import { enquiry as ms } from "../content/ms/enquiry.js";
import { formatSessionVenue } from "../lib/session-display.ts";
import { W27_PIN, revertW27 } from "./w27-approved.mts";
import { revertW27D1, w27D1ContentApproved } from "./w27-d1-approved.mts"; // W27 D-1 is later: the named checks below run on the files before it; what D-1 changed is proven in w27-d1-contract.mts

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

check("recipients: the two addresses the Owner confirmed (C-1A), each only in the To field of a draft; null still turns email off", () => {
  assert.deepEqual(emailRecipients, { individual: "admin@terasuniversal.com.my", corporate: "training@terasuniversal.com.my" });
  assert.deepEqual([enquiryChannels("individual"), enquiryChannels("corporate")], [["whatsapp", "email"], ["email", "whatsapp"]]);
  for (const type of ["individual", "corporate"] as const) {
    const on = prepareEnquiry({ draft: company, type, courses, copy: en, privacyAvailable: true } as never);
    assert.deepEqual(on.errors, {}, type);
    assert.ok(String(on.email?.href).startsWith(`mailto:${emailRecipients[type]}?subject=`), type);
    assert.match(String(on.href), /^https:\/\/wa\.me\/60195193834\?text=/, type);
    const off = { individual: null, corporate: null };
    assert.deepEqual(enquiryChannels(type, off as never), ["whatsapp"], type);
    assert.equal(prepareEnquiry({ draft: company, type, courses, copy: en, privacyAvailable: true, recipients: off } as never).email, null, type);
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
check("draft: a typed training area cannot add a header, line or parameter; the length limit is exact and the copy text is complete", () => {
  const typed = { ...company, course: "", area: "Rigging\r\nbcc: x@example.invalid\u2028&cc=y@example.invalid?to=z#a" };
  const { email } = prepare("corporate", typed);
  const url = new URL(email!.href!);
  assert.deepEqual([url.pathname, url.hash, [...url.searchParams.keys()]], [TEST.corporate, "", ["subject", "body"]]);
  assert.equal(url.searchParams.get("subject"), `${en.titles.corporate}: Rigging bcc: x@example.invalid &cc=y@example.invalid?to=z#a`);
  assert.equal(email!.text.split("\n").filter((l) => /^bcc/i.test(l)).length, 0);
  const at = (n: number) => prepare("corporate", { ...typed, area: "Rigging", requirements: "%".repeat(n) }).email!;
  let n = 1;
  while (at(n + 1).href) n += 1;
  assert.ok(at(n).href!.length <= 1900 && at(n).href!.length > 1897, String(at(n).href!.length));
  assert.equal(at(n + 1).href, null);
  assert.ok(at(n + 1).text.endsWith("%".repeat(n + 1)));
});
check("privacy: no Privacy Notice, no message on either channel", () => {
  for (const privacyAvailable of [false, undefined, "true"]) for (const type of ["individual", "corporate"]) {
    const r = prepare(type, company, { privacyAvailable });
    assert.deepEqual([r.href, r.email], [null, null], `${type} ${privacyAvailable}`);
  }
  assert.match(read("components/w27/enquiry/EnquiryPage.js"), /privacyAvailable=\{privacyPublished\}/);
});
check("no CRM ingestion: the enquiry form makes no request, stores nothing and never names an API route", () => {
  for (const p of ["components/w27/enquiry/enquiry.js", "components/w27/enquiry/EnquiryForm.js", "components/w27/enquiry/EnquiryPage.js", "components/w27/enquiry/EnquiryView.js", "app/enquiry/page.js", "app/ms/enquiry/page.js"]) {
    assert.doesNotMatch(code(p), /\bfetch\(|XMLHttpRequest|sendBeacon|\/api\/|request-proposal|supabase|"use server"|action=\{|localStorage|sessionStorage|document\.cookie/, p);
  }
});

// Every source that renders a W27 page. The old forms (/request-proposal and /contact) stay online for the rest of the site, but
// both create a CRM lead, so no W27 page may link to them (C-1A).
const W27_PAGES = ["app/page.js", "app/ms/page.js", "app/ms/training/page.js", "app/ms/calendar/page.js", "app/enquiry/page.js", "app/ms/enquiry/page.js",
  "components/w27/content.js", "components/w27/W27Header.js", "components/w27/W27StickyCta.js", "components/w27/W27Footer.js", "components/w27/W27FooterMs.js",
  "components/w27/W27Hero.js", "components/w27/calendar-ms/CalendarMs.js", "components/w27/enquiry/EnquiryPage.js", "components/w27/enquiry/EnquiryView.js", "components/w27/enquiry/EnquiryForm.js",
  "content/ms/w27.js", "content/ms/training.js", "content/ms/calendar-w27.js", "content/en/enquiry.js", "content/ms/enquiry.js"];
// W27 D-1 (KV-5, KV-6): only these two page files may differ, only by their approved named edits (links and one graphic). The forms and APIs may not.
const D1_LEGACY = ["app/contact/page.js", "app/request-proposal/page.js", "app/request-proposal/success/page.js", "components/ProposalWizard.js"];
check("links: no W27 page leads to a form that creates a CRM lead; those forms and their APIs are unchanged since the pin", () => {
  for (const p of W27_PAGES) assert.doesNotMatch(code(p), /\/request-proposal|["'`]\/contact\b/, p);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: fileURLToPath(root), encoding: "utf8" });
  assert.equal(git("diff", "--name-only", W27_PIN, "--", "app/request-proposal", "app/contact", "app/api", "components/ProposalWizard.js", "components/ContactEnquiryForm.js").trim().split("\n").filter((p) => !(D1_LEGACY.includes(p) && w27D1ContentApproved(p, read(p)) && revertW27(p, read(p)) === git("-c", "core.autocrlf=false", "show", `${W27_PIN}:${p}`))).join(), "");
});
check("links: every corporate button opens the company form in the page's own language", () => {
  const corporate = "/enquiry?type=corporate&source=direct";
  const count = (p: string, href: string) => read(p).split(`"${href}"`).length - 1;
  assert.deepEqual(["app/page.js", "components/w27/W27Header.js", "components/w27/W27StickyCta.js"].map((p) => count(p, corporate)), [2, 1, 1]);
  assert.deepEqual(["app/ms/page.js", "app/ms/training/page.js", "content/ms/w27.js"].map((p) => count(p, `/ms${corporate}`)), [2, 2, 2]);
  for (const p of ["app/ms/page.js", "app/ms/training/page.js", "content/ms/w27.js"]) assert.equal(count(p, corporate), 0, p);
  for (const p of ["components/w27/W27Header.js", "components/w27/W27StickyCta.js"]) assert.match(read(p), /href=\{t\.proposalHref\}/, p);
});
check("links: session rows open the enquiry form with the course and date; the old sticky bar stays off every W27 page", () => {
  assert.equal(toEnquiryForm("/request-proposal?course=basic&session=2027-06-07&source=calendar", "/ms"), "/ms/enquiry?course=basic&session=2027-06-07&source=calendar");
  assert.equal(toEnquiryForm("/request-proposal?source=calendar"), "/enquiry?source=calendar");
  assert.match(read("app/page.js"), /: toEnquiryForm\(enquiryHref\(\{ [^}]*source: "calendar" \}\)\);/);
  assert.match(read("app/ms/page.js"), /: toEnquiryForm\(enquiryHref\(\{ [^}]*source: "calendar" \}\), "\/ms"\),/);
  for (const path of ['"/"', '"/ms"', '"/enquiry"']) assert.ok(read("components/StickyCta.js").includes(`pathname === ${path}`), path);
  assert.match(read("components/StickyCta.js"), /pathname\?\.startsWith\("\/ms\/"\)/);
});
check("C4DA-01: the real old sticky bar renders nothing on the homepage as \"/\" and as \"/index\" (Vercel), and is unchanged on every other page", () => {
  const require = createRequire(import.meta.url);
  const ts = require("typescript");
  const { createElement } = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { PathnameContext } = require("next/dist/shared/lib/hooks-client-context.shared-runtime");
  const js = ts.transpileModule(revertW27D1("components/StickyCta.js", read("components/StickyCta.js")), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const bar = { exports: {} as { default: () => unknown } };
  new Function("require", "module", "exports", js)(require, bar, bar.exports);
  const html = (path: string) => renderToStaticMarkup(createElement(PathnameContext.Provider, { value: path }, createElement(bar.exports.default)));
  for (const path of ["/", "/index", "/ms", "/ms/training", "/ms/enquiry", "/ms/calendar", "/enquiry", "/verify", "/verify/UJIAN", "/w27-preview"]) assert.equal(html(path), "", path);
  const old = '<aside class="sticky-cta is-hidden" aria-label="Quick contact options" inert=""><a class="sticky-cta-proposal" href="/request-proposal">Request Proposal</a></aside>';
  for (const path of ["/about", "/services", "/training", "/training/working-at-height", "/calendar", "/contact", "/request-proposal", "/privacy", "/privacy/ms", "/indexes", "/index/about", "/training/index"]) assert.equal(html(path), old, path);
});
check("links: ?type accepts exactly \"corporate\"; anything else opens the individual form", () => {
  assert.equal(enquiryPrefill({ type: "corporate" }, courses, []).type, "corporate");
  for (const type of [undefined, "", "Corporate", "individual", "admin", ["corporate", "x"]]) assert.equal(enquiryPrefill({ type } as never, courses, []).type, "individual", String(type));
  assert.match(read("components/w27/enquiry/EnquiryPage.js"), /initialType=\{type\}/);
});
check("language: the EN/BM links carry the current type, course, date and source, and nothing a visitor typed", () => {
  const sessions = [{ course: "basic", start_date: "2027-06-07" }];
  const chosen = { type: "corporate", course: "basic", session: "2027-06-07", source: "calendar" };
  const search = enquirySearch(chosen, courses, sessions);
  assert.equal(search, "?type=corporate&course=basic&session=2027-06-07&source=calendar");
  assert.deepEqual(enquiryPrefill(Object.fromEntries(new URLSearchParams(search)), courses, sessions), chosen, "the other language reads back the same choices");
  assert.equal(enquirySearch({ type: "individual", course: "", session: "", source: "" }, courses, sessions), "");
  assert.equal(enquirySearch({ type: "individual", course: "basic", session: "2027-06-08" }, courses, sessions), "?course=basic", "an unlisted date is dropped");
  assert.equal(enquirySearch({ ...company, type: "corporate", role: "PIC", area: "bebas", question: "bebas", requirements: "bebas" } as never, courses, sessions), "?type=corporate&course=basic");
  assert.equal(enquirySearch({ type: "corporate", course: company.phone, session: company.email, source: company.name }, courses, sessions), "?type=corporate", "free text in an accepted key is dropped");
  const view = read("components/w27/enquiry/EnquiryView.js"), form = read("components/w27/enquiry/EnquiryForm.js");
  assert.match(view, /enHref=\{`\/enquiry\$\{search\}`\} msHref=\{`\/ms\/enquiry\$\{search\}`\}/);
  assert.match(view, /onSelection=\{select\}/);
  for (const call of ["onSelection?.({ type: kind, course: draft.course, session: draft.session });", 'if (field === "course") onSelection?.({ type, course: value, session: "" });', 'if (field === "session") onSelection?.({ type, course: draft.course, session: value });']) assert.equal(form.split(call).length - 1, 1, call);
  assert.equal(form.split("onSelection").length - 1, 4, "one prop and three reports: type, course and date");
});
check("selection: Back and reload reopen the same choices; the address is replaced, never added to, and holds only the four checked values", () => {
  const sessions = [{ course: "basic", start_date: "2027-06-07" }];
  for (const type of ["individual", "corporate"]) for (const course of ["", "basic"]) for (const session of course ? ["", "2027-06-07"] : [""]) for (const source of ["", "calendar", "course-enquire", "direct"]) {
    const chosen = { type, course, session, source }, search = enquirySearch(chosen, courses, sessions);
    assert.deepEqual(enquiryPrefill(Object.fromEntries(new URLSearchParams(search)), courses, sessions), chosen, search);
    assert.ok([...new URLSearchParams(search).keys()].every((key) => ["type", "course", "session", "source"].includes(key)), search);
  }
  // GO D-1B adds the industry page to the kept choices: this check reads the form as C-4B left it, w27-d1-contract.mts the current one.
  const view = revertW27D1("components/w27/enquiry/EnquiryView.js", read("components/w27/enquiry/EnquiryView.js")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(view, /const searchFor = \(chosen\) => enquirySearch\(\{ \.\.\.chosen, source \}, form\.courses, form\.sessions\);\n  const search = searchFor\(selection\);/);
  assert.match(view, /function select\(chosen\) \{\n    setSelection\(chosen\);\n    window\.history\.replaceState\(null, "", window\.location\.pathname \+ searchFor\(chosen\)\);[^\n]*\n  \}/, "links and address change together, in the event itself");
  assert.doesNotMatch(view, /useEffect|useLayoutEffect|useTransition|startTransition|setTimeout|useRef/, "nothing defers the update");
  assert.equal(view.split("window.history.").length - 1, 1);
  assert.doesNotMatch(view, /pushState|location\.(?:href|search|hash|assign|replace)/);
});
check("selection: no control works before the form is running, and the browser restores no old choice into it", () => {
  const form = code("components/w27/enquiry/EnquiryForm.js");
  assert.match(form, /const \[ready, setReady\] = useState\(false\);/);
  assert.match(form, /return \(\n\s*<fieldset role="presentation" className=\{styles\.panel\} disabled=\{!ready\}>[\s\S]*<\/form>\n    <\/fieldset>\n  \);\n\}\n$/, "one disabled fieldset holds the type buttons and the whole form");
  assert.match(form, /<input type="radio" form=\{`\$\{id\}-form`\}/);
  assert.match(form, /<form id=\{`\$\{id\}-form`\} ref=\{formRef\} noValidate autoComplete="off"/);
});
check("selection: one state decides the shown type, required email, channels, recipient and draft", () => {
  const form = code("components/w27/enquiry/EnquiryForm.js");
  assert.equal(form.split("useState(initialType)").length - 1, 1);
  for (const use of ['const corporate = type === "corporate";', "const channels = enquiryChannels(type);", "checked={type === kind}", 'field("email", { type: "email", required: corporate })', "prepareEnquiry({ draft, type,", "emailRecipients[type]"]) assert.ok(form.includes(use), use);
  for (const type of ["individual", "corporate"] as const) {
    const { email, href } = prepareEnquiry({ draft: company, type, courses, copy: en, privacyAvailable: true } as never);
    assert.equal(email!.to, emailRecipients[type]);
    assert.ok(email!.text.startsWith(en.titles[type]) && new URL(href!).searchParams.get("text") === email!.text, type);
  }
});
check("draft: a chosen date is written exactly, in both languages and both channels, and is refused for another course", () => {
  const sessions = [{ course: "basic", start_date: "2027-07-05" }, { course: "other", start_date: "2027-06-14" }];
  for (const [copy, line] of [[en, "Session: 5 July 2027"], [ms, "Sesi: 5 Julai 2027"]] as const) for (const type of ["individual", "corporate"]) {
    const run = (session: string) => prepare(type, { ...company, timeframe: "Jun 2027", session }, { copy, sessions });
    const dated = run("2027-07-05");
    const bodies = [new URL(dated.email!.href!).searchParams.get("body")!.split("\r\n"), new URL(dated.href!).searchParams.get("text")!.split("\n")];
    for (const lines of bodies) assert.deepEqual(lines.filter((text) => text.startsWith(`${copy.labels.session}:`)), [line], type);
    assert.ok(!run("").email!.text.includes(`${copy.labels.session}:`), "no date chosen, no date line");
    for (const wrong of ["2027-06-14", "2027-07-06"]) assert.deepEqual(run(wrong), { errors: { session: "session" }, href: null, email: null }, wrong);
  }
});
check("privacy: without a Privacy Notice both buttons are disabled and the address is plain text, not an email link", () => {
  const form = read("components/w27/enquiry/EnquiryForm.js");
  assert.match(form, /const canOpen = \(channel\) => ready && privacyAvailable === true &&/);
  assert.equal(form.split("disabled={!canOpen(").length - 1, 2);
  assert.equal(form.split("mailto:").length - 1, 1);
  assert.match(form, /privacyAvailable === true\n\s+\? <a href=\{`mailto:\$\{emailRecipients\[type\]\}`\}>\{emailRecipients\[type\]\}<\/a>\n\s+: emailRecipients\[type\]\}/);
});
// CTA-B HOLD: the Malay calendar has no official schedule yet. The menu and footer may lead to it (N-3, GO C-1); the buttons that
// promise a course and date keep opening the English calendar, marked hreflang="en", until CTA-B is approved.
check("calendar: Malay menu and footer open /ms/calendar; the Malay calendar buttons stay on /calendar while CTA-B is on hold", () => {
  assert.equal(read("content/ms/w27.js").split('"Kalendar latihan", "/ms/calendar"').length - 1, 2);
  for (const [p, n] of [["app/ms/page.js", 3], ["app/ms/training/page.js", 1]] as const) {
    assert.equal(read(p).split('href="/calendar" hrefLang="en"').length - 1, n, p);
    assert.doesNotMatch(read(p), /href="\/ms\/calendar"/, p);
  }
  assert.match(revertW27D1("components/w27/W27Header.js", read("components/w27/W27Header.js")), /href="\/calendar" hrefLang=\{toEnglish\}>\{t\.findCourse\}/);
  assert.match(read("components/w27/W27StickyCta.js"), /href="\/calendar" hrefLang=\{hrefLang\}>\{t\.findCourse\}/);
});

const RELEASED: Record<string, string> = {
  "course-card-scaffolding-T095.webp": "app/about/page.js",
  "course-card-wah-T495.webp": "content/en/training.js",
  "course-card-inspector-T234.webp": "data/trainingGallery.js",
};
check("imagery: /about, /training and /gallery show only released TERAS photographs, unchanged since the pin", () => {
  for (const [file, page] of Object.entries(RELEASED)) {
    const live = read(page);
    const old = page === "app/about/page.js" || page === "content/en/training.js" ? d5(page, live) : live;
    assert.ok(revertW27D1(page, old).includes("/images/v2/" + file), page);
    const asset = /-(T[0-9]{3})[.]webp$/.exec(file);
    assert.ok(asset && live.includes("/images/w27/card-" + asset[1] + "-960.webp"), page + " live photo");
  }
  for (const p of ["app/about/page.js", "app/training/page.js", "app/gallery/page.js", "content/en/training.js", "data/trainingGallery.js", "components/premium/PremiumFooter.js"]) {
    assert.doesNotMatch(code(p), /male-branded|ai-classroom|hero-(?:v3r2|r1-3)|AI-generated|\baiNote\b/, p);
  }
  const listed = [...revertW27D1("data/trainingGallery.js", read("data/trainingGallery.js")).matchAll(/"\/images\/v2\/([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(listed, Object.keys(RELEASED).sort());
});
check("no internal wording on the homepages: no release, consent or placeholder text in the sources that render them", () => {
  for (const p of ["app/page.js", "app/ms/page.js", "content/ms/w27.js", "components/w27/content.js", "components/w27/media.js", "components/w27/W27Hero.js", "components/w27/W27Testimonial.js", "components/w27/W27Photo.js"]) {
    assert.doesNotMatch(code(p), /photo to come|pending owner|\bplaceholder\b|written consent is recorded|gambar akan datang|menunggu kelulusan|persetujuan bertulis/i, p);
  }
});
check("accessibility: header strip in a landmark, visible words in the button name, distinct table region, focusable tables", () => {
  const header = revertW27D1("components/premium/PremiumHeader.js", read("components/premium/PremiumHeader.js"));
  assert.match(header, /role="region" aria-label="Company information"/);
  assert.doesNotMatch(header, /aria-label=\{registerCta/);
  assert.match(read("components/TrainingComparison.js"), /tabIndex=\{0\} role="region" aria-label="Programme comparison table"/);
  assert.match(read("components/legal/LegalDocument.js"), /tabIndex=\{0\} role="group" aria-label=\{title\}/);
});
check("certificate: the two error sentences have a real apostrophe, and nothing else in the file changed", () => {
  const p = "app/verify/VerificationResult.tsx", now = revertW27D1(p, read(p));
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
  // GO D-5A (D5-01): the Owner has since opened the Malay calendar to search engines. These assertions stay, on the files before D-1; the state now is proven in w27-d1-contract.mts.
  const now = revertW27D1("app/sitemap.js", read("app/sitemap.js")), before = paths(revertW27("app/sitemap.js", now));
  assert.deepEqual(paths(now), [...before, "/ms", "/ms/training", "/enquiry", "/ms/enquiry"]);
  assert.match(revertW27D1("app/ms/calendar/page.js", read("app/ms/calendar/page.js")), /robots: \{ index: false, follow: false \}/);
  for (const p of ["app/enquiry/page.js", "app/ms/enquiry/page.js", "app/ms/page.js", "app/ms/training/page.js"]) assert.doesNotMatch(read(p), /index: false/, p);
});
check("the pin is the released main this phase is built on", () => assert.equal(W27_PIN, "10ba180c7e5ccfe0528c6fb188a064d372d67a8c"));

if (failures) { console.error(`${failures} failed`); process.exit(1); }
