// D-6 direct source checks. No historical text may be used to render these pages.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { assertC4, c4, courses8, d5, topics2, verifyD6Scope } from "./w27-d6-layer.mts";

verifyD6Scope(process.argv[2]);
const req = createRequire(import.meta.url);
const ts = req("typescript");
const { renderToStaticMarkup } = req("react-dom/server");
const { parse } = req("next/dist/compiled/node-html-parser");
const read = (p: string) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const actual = new Set([
  "app/training/[slug]/page", "app/sitemap", "content/ms/training", "content/en/training",
  "content/en/enquiry", "content/en/course-seo", "data/courseCatalog", "data/industries", "data/publicContact",
  "components/public/WhatsAppLink", "components/public/PrimaryCtaGroup", "components/w27/enquiry/enquiry",
  "components/w27/calendar/approved", "components/w27/calendar/year-model", "components/w27/calendar/owner-approval",
  "components/w27/calendar-ms/calendar-model", "lib/my-phone", "lib/session-display", "lib/social-metadata",
  "lib/working-at-height-programme", "lib/canonical-origin", "lib/privacy-publication"
]);
const forbidden = () => { throw Error("unexpected call on topic path"); };
const stubs = new Set(["components/public/BreadcrumbJsonLd", "components/course/CourseSessions",
  "components/course/CourseFaq", "components/course/CourseEnquiryPaths", "content/en/course",
  "lib/course-photos", "data/insights", "lib/public-content", "lib/course-session-map"]);
const detail = "app/training/[slug]/page";
function loader(withNotice: boolean) {
  const cache = new Map<string, any>();
  function load(id: string): any {
    if (cache.has(id)) return cache.get(id);
    if (id === "node:crypto" || id === "react/jsx-runtime") return req(id);
    if (id === "next/navigation") return { notFound: () => { throw Error("404"); } };
    if (id === "components/premium/PremiumHeader" || id === "components/premium/PremiumFooter") return () => null;
    if (id === "components/premium/fonts") return { publicBody: { variable: "" } };
    if (id.endsWith(".module.css")) return {};
    if (id === "components/w27/calendar/schedules") return { getPublishedSchedulesWithState: forbidden };
    if (id === "next/image" || stubs.has(id)) return new Proxy(forbidden, { get: (_, k) => k === "__esModule" ? false : forbidden });
    assert.ok(actual.has(id), "unapproved offline import " + id);
    const fileName = id + (["lib/working-at-height-programme", "lib/session-display"].includes(id) ? ".ts" : ".js");
    const code = ts.transpileModule(read(fileName), { fileName, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText;
    const mod = { exports: {} as any };
    cache.set(id, mod.exports);
    new Function("require", "module", "exports", "fetch", code)((spec: string) => {
      const dep = spec.startsWith(".") ? posix.join(posix.dirname(id), spec).replace(/[.](js|ts)$/, "") : spec;
      return load(dep);
    }, mod, mod.exports, forbidden);
    if (id === "lib/privacy-publication") {
      assert.equal(mod.exports.privacyPublished, true);
      if (!withNotice) mod.exports.privacyPublished = false; // isolated in-memory negative control
    }
    return mod.exports;
  }
  return load;
}
const load = loader(true);
const off = loader(false);
const modules = load("data/courseCatalog");
const { groups } = load("content/ms/training");
const { publicContact } = load("data/publicContact");
const approved = load("components/w27/calendar/approved");
const model = load("components/w27/calendar/year-model");
const scheduleText = read("data/training-calendar-2027.json");
const schedule = JSON.parse(scheduleText);
const topicCopy = [
  ["Safety Passport enquiries", "Tell TERAS what your site requires for access. We will let you know whether we can help."],
  ["Lifting Awareness enquiries", "Describe the lifting tasks and the skills your team needs. Ask TERAS what options are available."],
];
function exactCatalog(slugs: string[], paths: string[]) {
  assert.deepEqual(slugs, courses8);
  assert.deepEqual([...paths].sort(), [...courses8, ...topics2].sort());
  assert.equal(new Set(paths).size, 10);
}
function barsOf(rows: any[]) {
  return model.yearMonths({ year: 2027, sessions: rows }).flatMap((m: any) => m.bars.map((b: any) =>
    [b.row.id, m.month, b.from, b.to, b.continued].join("/"))).sort();
}
function expectedBars() {
  const spans: string[] = [];
  for (const r of schedule.sessions) {
    const a = Number(r.start_date.slice(5, 7)), b = Number(r.end_date.slice(5, 7));
    for (let m = a; m <= b; m++) spans.push([r.id, m, m === a ? +r.start_date.slice(-2) : 1,
      m === b ? +r.end_date.slice(-2) : new Date(Date.UTC(2027, m, 0)).getUTCDate(), m !== a].join("/"));
  }
  return spans.sort();
}
function verifyCalendar(rows: any[], bars: string[]) {
  assert.equal(rows.length, 66);
  assert.equal(new Set(rows.map(r => r.id)).size, 66);
  assert.equal(bars.length, 67);
  assert.deepEqual(bars, expectedBars());
  const levels = new Map([["BSS", "Basic"], ["ISS", "Intermediate"], ["ASS", "Advanced"]]);
  for (const code of levels.keys()) assert.equal(schedule.sessions.filter((r: any) => r.programme === code).length, 4);
  assert.equal(rows.filter(r => r.track === "supervisor").length, 12);
  const routes: Record<string, string> = { BSE: courses8[2], BSEF: courses8[2], ISE: courses8[3], ASE: courses8[4], BSI: courses8[5], ISI: courses8[6], ASI: courses8[7] };
  for (const raw of schedule.sessions) {
    const r = rows.find(item => item.id === raw.id);
    assert.ok(r, raw.id);
    assert.deepEqual([r.start, r.end], [raw.start_date, raw.end_date]);
    if (levels.has(raw.programme)) {
      assert.deepEqual([r.track, r.slug, r.days, r.title], ["supervisor", null, 2, "Scaffolding Supervisor (" + levels.get(raw.programme) + ")"]);
    } else {
      assert.ok(courses8.includes(r.slug) && !topics2.includes(r.slug));
      assert.equal(r.slug, routes[raw.programme]);
      assert.equal(r.title, modules.findCourse(r.slug).title + (raw.programme === "BSEF" ? ", Foreigner" : ""));
    }
  }
}
function checkTopic(html: string, index: number, visible: boolean) {
  const main = parse(html).querySelector("main");
  assert.ok(main);
  const [title, description] = topicCopy[index];
  assert.equal(main.querySelector("h1")?.text, title);
  assert.equal(main.querySelectorAll("h1").length, 1);
  assert.equal(main.querySelectorAll("script,form,input,select,time,table,dl").length, 0);
  const labels = visible ? ["Contact TERAS on WhatsApp", "Email admin@terasuniversal.com.my", "Corporate enquiry", "View courses"] : ["View courses"];
  const targets = visible ? ["https://wa.me/60195193834", "mailto:admin@terasuniversal.com.my", "/enquiry?type=corporate&source=direct", "/training"] : ["/training"];
  const links = main.querySelectorAll("a");
  assert.deepEqual(links.map((a: any) => a.getAttribute("href").replaceAll("&amp;", "&")), targets);
  const expected = [title, description, "Enquiry topic only. No course or registration is offered on this page."];
  if (!visible) expected.push(load("content/en/enquiry").enquiry.privacyUnavailable);
  assert.deepEqual(links.map((a: any) => a.text.trim()), labels);
  assert.equal(main.text.replace(/\s+/g, ""), [...expected, ...labels].join("").replace(/\s+/g, ""));
}
function topicMeta(meta: any, index: number) {
  const [name, description] = topicCopy[index], title = name + " | TERAS UNIVERSAL";
  const path = "/training/" + topics2[index];
  assert.deepEqual(meta, { title: { absolute: title }, description, alternates: { canonical: path },
    robots: { index: false, follow: true }, ...load("lib/social-metadata").socialMetadata({ title, description, path }) });
  assert.equal(meta.openGraph.url, path);
  assert.equal(meta.twitter.title, title);
}
let failures = 0;
async function test(id: string, fn: () => unknown) {
  try { await fn(); console.log("PASS " + id); }
  catch (e) { failures++; console.error("FAIL " + id, e); }
}
await test("D6-01", () => {
  assertC4(groups, [], publicContact);
  const otherGroup = groups.find((g: any) => g.id !== "keselamatan");
  assert.ok(otherGroup);
  const misplaced = groups.map((g: any) => g === otherGroup ? { ...g, text: (g.text ?? "") + " admin@terasuniversal.com.my" } : g);
  assert.throws(() => assertC4(misplaced, [], publicContact), /terasuniversal/i);
  const mutate = (text: string) => groups.map((g: any) => g.id === "keselamatan" ? { ...g, text } : g);
  for (const bad of [c4.replace("admin@", "other@"), c4.replace(".com.my", ".com"), c4 + " admin@terasuniversal.com.my",
     c4.replace("3834", "3835"), c4 + " 2 hari", c4 + " Sijil", c4 + " 2027-01-01", c4 + " RM50"])
    assert.throws(() => assertC4(mutate(bad), [], publicContact));
  for (const s of ["ADMIN@TERASUNIVERSAL.COM.MY", "admin@terasuniversal.com.my", "RM 1", "2027-01-01"])
    assert.throws(() => assertC4(groups, [s], publicContact));
  assert.throws(() => assertC4([...groups, { id: "keselamatan", text: c4 }], [], publicContact));
  assert.throws(() => assertC4(groups.filter((g: any) => g.id !== "keselamatan"), [], publicContact));
});
await test("D6-02", async () => {
  assert.equal(load("lib/canonical-origin").CANONICAL_ORIGIN, "https://terasuniversal.com.my");
  const page = load(detail);
  const paths = page.generateStaticParams().map((p: any) => p.slug);
  const slugs = modules.courseCatalog.map((c: any) => c.slug);
  exactCatalog(slugs, paths);
  assert.equal(page.dynamicParams, false);
  assert.throws(() => exactCatalog(slugs.concat(topics2[0]), paths));
  assert.throws(() => exactCatalog(slugs, [...paths.slice(0,-1), paths[0]]));
  assert.throws(() => exactCatalog(slugs, paths.slice(1)));
  await assert.rejects(page.default({ params: { slug: "not-a-w27-course" } }), /404/);
  const urls = load("app/sitemap").default().map((x: any) => new URL(x.url).pathname);
  assert.deepEqual(Object.keys(load("content/en/course-seo").courseSeoDescriptions).sort(), [...courses8].sort());
  for (const slug of courses8) {
    assert.equal(urls.filter((s: string) => s === "/training/" + slug).length, 1);
    const m = await page.generateMetadata({ params: { slug } });
    assert.equal(m.alternates.canonical, "/training/" + slug);
    assert.equal(m.title.absolute, modules.findCourse(slug).title + " Training | TERAS UNIVERSAL");
  }
  for (const path of ["components/TrainingFinder.js", "app/services/page.js"]) {
    assert.doesNotMatch(read(path), /Safety Passport|Lifting Awareness/i);
  }
  assert.match(read("components/w27/enquiry/EnquiryPage.js"), /courses = courseCatalog\.map/);
  assert.deepEqual(groups.find((g: any) => g.id === "penyelia").slugs, []);
  for (const slug of topics2) {
    assert.equal(modules.findCourse(slug), undefined);
    assert.ok(!urls.includes("/training/" + slug));
    const q = load("components/w27/enquiry/enquiry").enquiryPrefill({ course: slug, session: "2027-02-11" }, modules.courseCatalog, []);
    assert.deepEqual([q.course, q.session], ["", ""]);
  }
  for (const item of load("data/industries").industries) for (const slug of item.relevantCourseSlugs) assert.ok(courses8.includes(slug));
  for (const c of modules.courseCatalog) for (const ref of c.related ?? []) assert.ok(![...topics2, "Safety Passport", "Lifting Awareness"].includes(ref));
});
for (const [index, slug] of topics2.entries()) await test("D6-0" + (index+3), async () => {
  const params = { slug };
  const meta = await load(detail).generateMetadata({ params });
  topicMeta(meta, index);
  assert.throws(() => topicMeta({ ...meta, description: "Training for 2 days" }, index));
  assert.throws(() => topicMeta({ ...meta, robots: { index: true } }, index));
  for (const visible of [true, false]) {
    const page = (visible ? load : off)(detail);
    const html = renderToStaticMarkup(await page.default({ params }));
    checkTopic(html, index, visible);
    for (const extra of ["2 days", "Certificate", "Entry requirements", "Register", "<script type='application/ld+json'>Course</script>", "<a href='/registration/1'>Open</a>"])
      assert.throws(() => checkTopic(html.replace("</main>", extra + "</main>"), index, visible));
  }
});
await test("D6-05", () => {
  assert.equal(createHash("sha256").update(scheduleText).digest("hex"), "8fd600c91e0bcb2ccd03232bdf2d6738f4f0e488ea8e821feac47013a9789ed8");
  assert.equal(approved.scheduleProblem(schedule), "");
  const result = approved.approvedSchedule(schedule);
  assert.equal(result.refused, false);
  const rows = model.createYearModel(result.sessions, 2027, "2027-01-01").sessions;
  const bars = barsOf(rows);
  verifyCalendar(rows, bars);
  assert.throws(() => verifyCalendar(rows.slice(1), bars));
  assert.throws(() => verifyCalendar(rows, bars.slice(1)));
  assert.throws(() => verifyCalendar(rows, [bars[1], ...bars.slice(1)]));
  assert.throws(() => verifyCalendar(rows.map((r: any) => r.track === "supervisor" ? { ...r, slug: topics2[0] } : r), bars));
  const altered = structuredClone(schedule);
  altered.sessions[0].start_date = "2027-01-01";
  assert.notEqual(approved.scheduleProblem(altered), "");
});
await test("D6-06", () => {
  const s6Path = "scripts/s6-content-contract.mts";
  const s6 = read(s6Path);
  assert.equal(createHash("sha256").update(s6).digest("hex"), "a4bc876427f18eccdc8bf44bb076bd1bf2baf7ca5a97f52f5bcf4fa79de32567");
  assert.notEqual(s6, d5(s6Path, s6));
  assert.throws(() => d5(s6Path, s6 + " "));
  assert.ok(s6.includes("assert.deepEqual(slugs, courses8)") && s6.includes("assert.equal(related.length, 13)"));
  // Direct checks alongside the historic projections. Do not depend on legacy regex boundaries.
  for (const [path, prefix] of [["app/page.js", ""], ["app/ms/page.js", "/ms"]]) {
    const now = read(path);
    for (const suffix of ["?source=direct", "?type=corporate&source=direct"]) {
      assert.ok(now.includes('href="' + prefix + '/enquiry' + suffix + '"'));
    }
  }
  const allLinks = (src: string) => {
    const ast = ts.createSourceFile("page.jsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
    assert.equal(ast.parseDiagnostics.length, 0);
    const values: string[] = [];
    const visit = (node: any) => {
      if (ts.isJsxAttribute(node) && node.name.getText(ast) === "href") values.push(node.initializer.getText(ast));
      ts.forEachChild(node, visit);
    };
    visit(ast);
    return values;
  };
  const now = read("app/page.js");
  const oldLinks = allLinks(d5("app/page.js", now));
  assert.equal(oldLinks.length, 23);
  const sameLinks = (src: string) => assert.deepEqual(allLinks(src), oldLinks);
  sameLinks(now);
  assert.throws(() => sameLinks(now.replace('href="/verify"', 'href="/verify-x"')));
  assert.throws(() => sameLinks(now.replace('href={p.href}', 'href={p.other}')));
  assert.throws(() => sameLinks(now.replace('href="/verify"', '')));
  const current = load("content/en/training").trainingContent;
  assert.equal(current.hero.secondary.href, "/enquiry?type=corporate&source=training-hero");
  assert.equal(current.corporate.primary.href, "/enquiry?type=corporate&source=training-corporate");
  assert.equal(current.hero.image.src, "/images/w27/card-T495-960.webp");
  assert.ok(read("components/training/CourseCatalogue.js").includes('enquiryHref({ type: "corporate", source: text.custom.source })'));
  const checkImports = (file: string, source: string) => {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    assert.equal(ast.parseDiagnostics.length, 0);
    for (const stmt of ast.statements) if (ts.isImportDeclaration(stmt)) {
      const spec = stmt.moduleSpecifier.text;
      assert.doesNotMatch(spec, /(?:^|\/)(?:CourseCard|CourseFactList|RelatedIndustries|CourseScheduleOptions|public-phase-one[.]module[.]css)(?:[.][jt]sx?)?$/);
      if (/(?:^|\/)PrimaryCtaGroup(?:[.]js)?$/.test(spec)) assert.ok(!stmt.importClause?.name);
    }
  };
  for (const file of ["app/training/page.js", "components/training/CourseCatalogue.js",
    "app/training/[slug]/page.js", "components/course/CourseSessions.tsx"]) checkImports(file, read(file));
  for (const name of ["CourseCard", "CourseFactList", "RelatedIndustries", "CourseScheduleOptions", "public-phase-one.module.css", "PrimaryCtaGroup"])
    assert.throws(() => checkImports("control.tsx", 'import X from "./' + name + '";'));
  for (const file of ["app/page.js", "app/about/page.js", "content/en/training.js"]) {
    const current = read(file);
    assert.notEqual(d5(file, current), current);
    for (const invalid of [current + " ", current.slice(1), current.replaceAll("\n", "\r\n")])
      assert.throws(() => d5(file, invalid));
  }
  assert.throws(() => d5("data/faq.js", read("data/faq.js")));
});
if (failures) process.exitCode = 1;
