import { d5, courses8, topics2 } from "./w27-d6-layer.mts";
/**
 * W27 Phase D-1 contract (OWNER GO "W27 PHASE D-1 APPROVED", 24 Dec 2026; decisions KV-1 to KV-7). It proves what the public site
 * shows after D-1. Earlier contracts keep their own assertions on the files before D-1 (scripts/w27-d1-approved.mts).
 * GO D-1B (25 Dec 2026, Astra findings D1A-01 to D1A-20): whole public pages are rendered from the current files too, with the Privacy
 * Notice published and not published, so nothing here rests on a rebuilt older version.
 * Everything is rendered in memory with synthetic data: no network, database, browser or sending.
 * Run: node --experimental-transform-types scripts/w27-d1-contract.mts
 */
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { hostname } from "node:os";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { mock } from "node:test";
import { courseContent } from "../content/en/course.js";
import { scaffoldingContent } from "../content/en/scaffolding.js";
import { trainingContent } from "../content/en/training.js";
import { W27_PIN } from "./w27-approved.mts";
import { revertW27D1, undoW27D1Range, w27D1Approved, W27_D1_ADDED, W27_D1_BASE, W27_D1_ENTRIES } from "./w27-d1-approved.mts";

const rootPath = fileURLToPath(new URL("../", import.meta.url));
const at = (p: string) => posix.join(rootPath.replace(/\\/g, "/"), p);
const read = (p: string) => readFileSync(at(p), "utf8").replace(/\r\n/g, "\n");
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const git = (...args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: rootPath, encoding: "utf8", maxBuffer: 1 << 28 });
let failures = 0;
const check = (name: string, run: () => void) => {
  try { run(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.error(`FAIL ${name}: ${(error as Error).message}`); }
};

const checkAsync = async (name: string, run: () => Promise<void>) => {
  try { await run(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.error(`FAIL ${name}: ${(error as Error).message}`); }
};
// Tracked, staged, committed and not yet tracked files alike (ignored files are not part of the site).
const files = (...paths: string[]) => git("ls-files", "--cached", "--others", "--exclude-standard", "--", ...paths).trim().split("\n").filter((p) => p && existsSync(at(p)));

// Loads a source module with its local imports (JSX and extensionless paths included). Styles become their class names, fonts a stub.
// `replace` swaps a module (local path or package name) for a synthetic one.
const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { PathnameContext, SearchParamsContext } = require("next/dist/shared/lib/hooks-client-context.shared-runtime");
const { AppRouterContext, LayoutRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime");
const styles = new Proxy({}, { get: (_, key) => (key === "__esModule" ? false : String(key)) });
const EXT = ["js", "ts", "tsx"];
// The repository path that an import opens: relative, or from the root through the tsconfig alias "@/". A package name stays as written.
const local = (from: string, spec: string) => (spec.startsWith("@/") ? posix.normalize(spec.slice(2)) : spec.startsWith(".") ? posix.join(posix.dirname(from), spec) : spec);
function loader(replace: Record<string, unknown> = {}, previousHome = false) {
  const cache = new Map<string, { exports: any }>();
  const loadIn = (path: string): any => {
    if (path in replace) return replace[path];
    if (cache.has(path)) return cache.get(path)!.exports;
    const mod = { exports: {} as any };
    cache.set(path, mod);
    if (path.endsWith(".json")) return (mod.exports = JSON.parse(read(path)));
    const bytes = previousHome && ["app/about/page.js","app/corporate-training/page.js","app/industries/[slug]/page.js","app/industries/page.js","app/page.js","app/services/page.js","app/training/[slug]/page.js","components/TrainingFinder.js","components/w27/content.js","content/en/course-seo.js","content/en/enquiry.js","content/en/privacy.js","content/en/scaffolding.js","content/en/training.js","content/ms/enquiry.js","content/ms/privacy.js","content/ms/training.js","content/ms/w27.js","data/courseCatalog.js","data/industries.js"].includes(path) ? d5(path, read(path)) : read(path);
    const js = ts.transpileModule(bytes, { fileName: path, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    new Function("require", "module", "exports", js)((spec: string) => {
      if (spec in replace) return replace[spec];
      if (spec === "server-only") return {};
      if (spec === "next/font/local") return { __esModule: true, default: () => ({ variable: "font", className: "font" }) };
      if (!/^(\.|@\/)/.test(spec)) return require(spec);
      const base = local(path, spec);
      if (base.endsWith(".css")) return styles;
      const file = [base, ...EXT.map((e) => `${base}.${e}`), ...EXT.map((e) => `${base}/index.${e}`)].find((p) => /\.(js|tsx?|json)$/.test(p) && existsSync(at(p)));
      if (!file) throw new Error(`${path} imports ${spec}`);
      return loadIn(file);
    }, mod, mod.exports);
    return mod.exports;
  };
  return loadIn;
}
const load = loader();
const ROUTER = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };
const html = (element: unknown, path: string, query = "") => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: ROUTER },
  createElement(PathnameContext.Provider, { value: path }, createElement(SearchParamsContext.Provider, { value: new URLSearchParams(query) }, element)))) as string;
const render = (component: unknown, path = "/about", props: object = {}, query = "") => html(createElement(component, props), path, query);
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
const LEGACY = /^\/(?:request-proposal|contact)(?:[/?#]|$)/;

check("layer: every D-1 file is exactly the approved content; undoing the named edits restores fc001756; any change is refused", () => {
  assert.ok(W27_D1_ENTRIES.length > 0);
  const priorFiles = new Set(["app/about/page.js","app/corporate-training/page.js","app/industries/[slug]/page.js","app/industries/page.js","app/page.js","app/services/page.js","app/training/[slug]/page.js","components/TrainingFinder.js","components/w27/content.js","content/en/enquiry.js","content/en/scaffolding.js","content/en/training.js","content/ms/enquiry.js","content/ms/training.js","content/ms/w27.js","scripts/ft1a-course-page-contract.mts","scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/scaffolding-category-contract.mts","scripts/training-catalogue-contract.mts","scripts/w27-c1-contract.mts","scripts/w27-layer-order.test.mts","scripts/w27-legacy-unreferenced-contract.mts","scripts/w27-ms-contract.mts","scripts/w3-public-content-contract.mts","scripts/w6seo-a1-contract.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts"]);
  assert.deepEqual(W27_D1_ENTRIES.filter(e => priorFiles.has(e.path)).map(e => e.path).sort(), [...priorFiles].sort());
  for (const e of W27_D1_ENTRIES) {
    const now = priorFiles.has(e.path) ? d5(e.path, read(e.path)) : read(e.path), before = git("show", `${W27_D1_BASE}:${e.path}`);
    assert.ok(w27D1Approved(e.path, now) && now !== before, `${e.path}: not the approved content, or put back to before D-1`);
    assert.equal(revertW27D1(e.path, now), before, e.path);
    assert.equal(revertW27D1(e.path, now.replace(/\n/g, "\r\n")), before.replace(/\n/g, "\r\n"), `${e.path} (CRLF)`);
    assert.equal(revertW27D1(e.path, before), before, `${e.path}: already before D-1`);
    for (const bad of [now + "\n", now.slice(1), before + " "]) { assert.equal(w27D1Approved(e.path, bad), false, e.path); assert.throws(() => revertW27D1(e.path, bad), /^Error: W27: .* is not the approved content/); }
  }
  assert.equal(revertW27D1("app/not-in-this-layer.js", "x"), "x", "unlisted path");
});
check("layer: a missing, extra-status or changed D-1 row in the changed-file list is reported", () => {
  const e = W27_D1_ENTRIES.find((x) => x.main)!, added = Object.keys(W27_D1_ADDED)[0], layer = "1".repeat(40);
  const rows = [...W27_D1_ENTRIES.map((x) => `M\t${x.path}`), ...Object.keys(W27_D1_ADDED).map((p) => `A\t${p}`), "A\tscripts/w27-d1-approved.mts"];
  const blobs = new Map<string, string>([...W27_D1_ENTRIES.map((x) => [x.path, x.approved_blob] as const), ...Object.entries(W27_D1_ADDED), ["scripts/w27-d1-approved.mts", layer]]);
  const problems = (list: string[], over: Record<string, string> = {}) => undoW27D1Range(list, (p) => over[p] ?? blobs.get(p) ?? null, layer).problems;
  assert.deepEqual(problems(rows), []);
  assert.deepEqual(problems(rows.filter((r) => !r.endsWith(`\t${e.path}`))), [`D-1: missing path: ${e.path}`]);
  assert.deepEqual(problems(rows, { [added]: "0".repeat(40) }), [`D-1: different content: ${added}`]);
  assert.deepEqual(problems(rows, { [e.path]: e.before_blob }), [`D-1: different content: ${e.path}`]);
  assert.deepEqual(problems(rows, { "scripts/w27-d1-approved.mts": "2".repeat(40) }), ["D-1: different content: scripts/w27-d1-approved.mts"]);
  assert.deepEqual(problems(rows.map((r) => (r === `A\t${added}` ? `M\t${added}` : r))), [`D-1: wrong status: M\t${added}`]);
  assert.deepEqual(undoW27D1Range([...rows, "M\tapp/other.js"], (p) => blobs.get(p) ?? null, layer).lines.at(-1), "M\tapp/other.js", "other files stay in the list");
});

const W27_IMAGES = "public/images/w27";
const PHOTO_SLOTS = ["hero-T095-4x3-800", "hero-T095-4x3-1200", "hero-T095-4x5-480", "hero-T095-4x5-756", "hero-T095-16x9-1120", "hero-T095-16x9-1600", "card-T095-480", "card-T095-960", "card-T234-480", "card-T234-960",
  "card-T495-480", "card-T495-960", "panel-T234-480", "panel-T234-960", "yard-T234-560", "yard-T234-960", "portrait-T495-320", "portrait-T495-640", "journey-T234-480", "journey-T234-960", "journey-T495-480", "journey-T495-960"];
const DRONE_POSTERS = ["hero-0003-poster-1280", "hero-0003-poster-1600", "hero-0003-poster-1920"];
const DRONE_VIDEOS = ["1080p.av1", "1080p.h264", "720p.av1", "720p.h264"].map((n) => `public/media/w27/hero-0003-${n}.mp4`);
check("D-1A, Option A: the desktop hero is drone video 0003 with its own poster; tablets and phones keep photograph T095", () => {
  const { heroMedia } = load("components/w27/media.js");
  assert.match(heroMedia.desktopPoster.src, /^\/images\/w27\/hero-0003-poster-1920\.webp$/);
  assert.match(heroMedia.tablet.src, /^\/images\/w27\/hero-T095-4x3-1200\.webp$/);
  assert.match(heroMedia.phone.src, /^\/images\/w27\/hero-T095-4x5-756\.webp$/);
  assert.deepEqual([heroMedia.desktopVideo.hd.av1, heroMedia.desktopVideo.hd.h264, heroMedia.desktopVideo.sd.av1, heroMedia.desktopVideo.sd.h264].map((u: string) => `public${u}`), DRONE_VIDEOS);
  assert.deepEqual([heroMedia.photoHero, heroMedia.tabletPhoto], [false, true]);
  assert.match(heroMedia.alt, /Jitra, Kedah/);
  const register = read("components/w27/media.js");
  assert.match(register, /const HERO_VIDEO_STATUS = "L";/);
  assert.match(register, /const TABLET_STATUS = "I"; \/\/ drone still 0006/);
  assert.match(register, /\?\? still\("L", "hero-T095-16x9"/, "Option B stays as the fallback");
  for (const status of ['"I", "about-yard-D0006"', '"A", "about-trainer-T475"', '"B", "journey-corporate-T674"', '"A", "journey-individual-T367"', '"P", "facility-aerial-D0002"', '"P", "cta-yard-D0014"']) assert.ok(register.includes(`still(${status}`), status);
});
check("K-20 (V3): the hero video is muted, plays once and holds its last frame, says what it really does in both languages, and is never requested with reduced motion, data saving or a small screen", () => {
  const video = code("components/w27/W27HeroVideo.js");
  assert.match(video, /<video\b[^>]*\smuted\b/, "the video element is muted"); assert.doesNotMatch(video, /<video\b[^>]*\sloop\b/, "the video element does not loop");
  assert.match(video, /<video ref=\{video\} muted playsInline preload="none" aria-hidden="true"/);
  assert.doesNotMatch(video, /\bloop\b|\.loop|currentTime|playbackRate/, "no loop, no seeking, no reversed playback");
  assert.match(video, /const allowed = \(\) => desktop\.matches && !calm\.matches && !saveData\(\);/);
  assert.match(video, /if \(!allowed\(\)\) \{ unload\(\); return; \}/, "a change of motion, data or screen size detaches the files");
  assert.match(video, /const signals = \[desktop, calm, lessData, conn\]/);
  assert.match(video, /const mine = \+\+attempt;\s+el\.play\(\)\.catch\(\(\) => \{ if \(mine === attempt\) show\("paused"\); \}\);/, "a refused play() offers Play; a late answer of an older one is ignored");
  assert.equal(video.match(/show\("playing"\)/g)?.length, 1); assert.match(video, /playing: \(\) => \{ if \(!loaded \|\| el\.paused\) return; .*show\("playing"\); \}/, "Pause is offered only once the video reports that it plays");
  assert.match(video, /last\?\.addEventListener\("error", \(\) => \{ if \(last\.parentNode === el\) fail\(\); \}\);/, "no playable file: the button goes away");
  assert.match(video, /\{\{ playing: t\.pause, paused: t\.play, ended: t\.replay \}\[state\]\}/);
  assert.match(video, /EN = \{ play: "Play background video", pause: "Pause background video", replay: "Replay background video" \}/);
  assert.match(read("content/ms/w27.js"), /video: \{ play: "Mainkan video latar", pause: "Jeda video latar", replay: "Main semula video latar" \}/);
  const button = render(load("components/w27/W27HeroVideo.js").default, "/ms", { hd: {}, sd: {}, t: load("content/ms/w27.js").video ?? { play: "Mainkan video latar", pause: "Jeda video latar", replay: "Main semula video latar" } });
  assert.match(button, /<button class="motion" type="button">.*<span>Mainkan video latar<\/span><\/button>/, "before anything has played the button never says Pause");
  assert.match(read("components/w27/w27.module.css"), /\.motion \{[^}]*display: none;[\s\S]*\.hero\.hasVideo \.motion \{ display: inline-flex; \}/, "and it is hidden until the video plays or is refused");
  for (const [name, codec] of [["hd.av1", "av01.0.08M.08"], ["hd.h264", "avc1.640028"], ["sd.av1", "av01.0.05M.08"], ["sd.h264", "avc1.640020"]]) assert.ok(video.includes(`[${name}, 'video/mp4; codecs="${codec}"']`), name);
  const limit: Record<string, number> = { "1080p.av1": 1_600_000, "1080p.h264": 2_200_000, "720p.av1": 1_000_000, "720p.h264": 1_000_000 };
  for (const [name, max] of Object.entries(limit)) assert.ok(statSync(at(`public/media/w27/hero-0003-${name}.mp4`)).size < max, name);
});
check("KV-2, D-1A: only photographs T095, T234, T495 and drone video 0003 were added, and the released files are unchanged", () => {
  const images = [...PHOTO_SLOTS, ...DRONE_POSTERS].flatMap((n) => [`${W27_IMAGES}/${n}.avif`, `${W27_IMAGES}/${n}.webp`]);
  assert.deepEqual(Object.keys(W27_D1_ADDED).filter((p) => p.startsWith("public/")).sort(), [...images, ...DRONE_VIDEOS].sort());
  for (const f of images) assert.ok(statSync(at(f)).size < (f.includes("1920") ? 460_000 : 350_000), f);
  // The whole of public/, by content: fc001756's files plus exactly the approved ones. The same whether these are untracked, staged or committed.
  const expected = new Map([...git("ls-tree", "-r", W27_D1_BASE, "--", "public").trim().split("\n").map((l) => l.split(/\s+/)).map(([, , blob, ...name]) => [name.join(" "), blob] as const),
    ...Object.entries(W27_D1_ADDED).filter(([p]) => p.startsWith("public/"))]);
  const now = files("public");
  assert.deepEqual([...now].sort(), [...expected.keys()].sort(), "files in public");
  const blobs = execFileSync("git", ["-c", "core.autocrlf=false", "hash-object", "--stdin-paths"], { cwd: rootPath, encoding: "utf8", input: now.join("\n") }).trim().split("\n");
  assert.deepEqual(now.filter((p, i) => blobs[i] !== expected.get(p)), [], "changed content in public");
});
check("D-1A: course photographs, gallery, /training and /about use the graded version of the same photograph", () => {
  const swap = (s: string) => s.replace(/\/images\/v2\/course-card-(?:scaffolding|inspector|wah)-(T\d{3})\.webp/g, "/images/w27/card-$1-960.webp");
  for (const p of ["data/trainingGallery.js", "content/en/training.js", "app/about/page.js", "lib/course-photos.js"]) {
    const urls = (s: string) => [...s.matchAll(/"(\/images\/[^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(urls(read(p)).filter((u) => u.includes("/w27/")), urls(swap(revertW27D1(p, ["content/en/training.js", "app/about/page.js"].includes(p) ? d5(p, read(p)) : read(p)))).filter((u) => u.includes("/w27/")), p);
    assert.doesNotMatch(read(p), /images\/v2\/course-card-/, p);
  }
});
check("D-1A: homepage photographs carry a description of T234 or T495 in both languages, and no place that is not confirmed", () => {
  const { homeImages, assistImage } = load("components/w27/media.js"); const { images, about } = load("content/ms/w27.js");
  for (const [slot, photo] of [["aboutYard", "T234"], ["corporate", "T234"], ["aboutTrainer", "T495"], ["individual", "T495"]]) {
    assert.equal(homeImages[slot].msAlt, photo); assert.ok(homeImages[slot].src.includes(photo)); assert.ok(homeImages[slot].alt.length > 40);
    assert.ok(images[photo].length > 40); assert.doesNotMatch(homeImages[slot].alt + images[photo], /Jitra|certified|approved|bertauliah/i);
  }
  assert.match(read("app/ms/page.js"), /alt: ms\.images\[image\.msAlt \?\? key\]/);
  assert.doesNotMatch(about.caption, /Jitra/);
  assert.match(assistImage.src, /panel-T234-960/);
});
check("KV-3: the approved homepage text, in English and Malay", () => {
  assert.match(d5("components/w27/content.js", read("components/w27/content.js")), /copy: "Hands-on scaffolding and industrial safety training at our own yard in Jitra, Kedah, for individuals and companies\."/);
  assert.ok(read("components/w27/content.js").includes("copy: \"Hands-on scaffolding and industrial safety training in Jitra, Kedah, for individuals and companies.\""));
  assert.match(d5("content/ms/w27.js", read("content/ms/w27.js")), /copy: "Latihan amali perancah dan keselamatan industri di kawasan latihan kami sendiri di Jitra, Kedah, untuk individu dan syarikat\."/);
  assert.ok(read("content/ms/w27.js").includes("copy: \"Latihan amali perancah dan keselamatan industri di Jitra, Kedah, untuk individu dan syarikat.\""));
});
check("Supervisor: two training days per level in both languages; entry requirements stay to be confirmed", () => {
  assert.match(read("components/w27/content.js"), /\["Basic", "2 days"\], \["Intermediate", "2 days"\], \["Advanced", "2 days"\]\], note: "Entry requirements to be confirmed\."/);
  assert.match(read("content/ms/w27.js"), /\["Basic", "2 hari"\], \["Intermediate", "2 hari"\], \["Advanced", "2 hari"\]\], note: "Syarat kemasukan akan disahkan\."/);
});

const PremiumHeader = load("components/premium/PremiumHeader.js").default;
const PremiumFooter = load("components/premium/PremiumFooter.js").default;
const FRAMED: [string, string][] = [["/about", "/ms"], ["/training", "/ms/training"], ["/training/working-at-height", "/ms/training"], ["/calendar", "/ms/calendar"], ["/privacy", "/privacy/ms"], ["/contact", "/ms/enquiry"], ["/services", "/ms"]];
check("KV-4: the shared pages show the W27 header with a language switch that keeps the page where a Malay one exists", () => {
  for (const [path, malay] of FRAMED) {
    const html = render(PremiumHeader, path);
    const links = hrefs(html);
    assert.ok(links.includes(malay), `${path} -> ${malay}`);
    assert.ok(links.includes("/enquiry?type=corporate&source=direct"), `${path}: corporate`);
    assert.ok(links.includes("/verify"), `${path}: certificate`);
    assert.deepEqual(links.filter((h) => LEGACY.test(h) && h !== path), [], path);
  }
  assert.match(render(PremiumHeader, "/privacy/ms"), /lang="ms"/);
});
check("KV-4: the five pages without a menu entry stay reachable from the footer, in both languages", () => {
  for (const path of ["/about", "/privacy/ms"]) {
    const links = hrefs(render(PremiumFooter, path));
    for (const href of ["/search", "/services", "/insights", "/stories", "/gallery"]) assert.ok(links.includes(href), `${path}: ${href}`);
    assert.deepEqual(links.filter((h) => LEGACY.test(h)), [], path);
  }
});
check("KV-4: every public page file of fc001756 still exists", () => {
  const before = git("ls-tree", "-r", "--name-only", W27_D1_BASE, "--", "app", "public").trim().split("\n");
  assert.deepEqual(before.filter((p) => !existsSync(at(p))), []);
});

// The only sources that may still name the older forms, and why.
const OLD_LINKS: Record<string, string> = {
  "app/calendar/loading.js": "text for visitors without JavaScript; CE-1 pins this file byte for byte",
  "app/contact/layout.js": "the page's own address", "app/request-proposal/layout.js": "the page's own address", "app/sitemap.js": "both pages stay public",
  "app/payments/toyyibpay/return/page.tsx": "payment page, outside D-1 (ToyyibPay OFF)", "app/program-tajaan-ypm/route.js": "D1 Sponsorship file",
  "data/insights.js": "article data; the article page sends these links to the new form", "app/insights/[slug]/page.js": "the one place that does so",
  "app/w27-preview/page.js": "internal review page, not public", "components/Analytics.js": "reads the success page address",
  "components/ProposalForm.js": "the old form itself", "components/ProposalWizard.js": "the old form itself", "components/w27/frame/FrameHeader.js": "maps the two pages to their Malay address",
  "components/Footer.js": "no page uses it", "components/MegaNav.js": "no page uses it", "components/MobileNav.js": "no page uses it", "content/en/footer.js": "no page uses it", "content/en/home.js": "legacy homepage, kept for rollback",
  "components/home/HomeContact.js": "legacy homepage, kept for rollback",
};
check("KV-5: no other public source links to the old enquiry forms; the forms, their fields and their APIs are unchanged", () => {
  const sources = files("app", "components", "content", "data", "lib").filter((p) => /\.(js|tsx?)$/.test(p) && !/^app\/(api|admin)\//.test(p));
  const found = sources.filter((p) => /\/request-proposal(?![\w/-])|["'`]\/contact(?![\w/-])/.test(code(p)));
  assert.deepEqual(found.filter((p) => !OLD_LINKS[p]), []);
  assert.equal(git("diff", "--name-only", W27_D1_BASE, "--", "app/api", "components/ProposalForm.js", "components/ContactEnquiryForm.js", "components/ContactForm.js", "components/proposal", "lib", ":!lib/course-photos.js", "supabase", "middleware.ts", "next.config.mjs", "package.json", "package-lock.json", "app/admin").trim(), "");
  assert.equal(git("ls-files", "--others", "--exclude-standard", "--", "app", "lib", "supabase").trim(), "");
  // The old form itself changed in one place only: its WhatsApp link obeys the Privacy Notice (GO D-1B).
  const form = "components/ProposalWizard.js", now = read(form).split("\n"), was = git("show", `${W27_D1_BASE}:${form}`).split("\n");
  assert.deepEqual(now.filter((l) => !was.includes(l)).map((l) => /import WhatsAppLink from|<WhatsAppLink instead=\{text\.aside\.whatsapp\.label\}/.test(l)), [true, true]);
  assert.equal(was.filter((l) => !now.includes(l)).length, 1);
});
check("KV-5: course, category, catalogue and article links open the new form on the right side", () => {
  const corporate = "/enquiry?type=corporate&source=direct";
  const course = (hasRegistration: boolean, registerHref: string) => hrefs(render(load("components/course/CourseEnquiryPaths.js").default, "/training/basic", { course: { slug: "basic", title: "Basic" }, hasRegistration, registerHref }));
  const paths = course(false, "/calendar");
  assert.ok(paths.includes("/calendar") && !paths.some((h) => /registration/.test(h)), "registration closed: upcoming sessions only");
  assert.ok(course(true, "/registration/S1").includes("/registration/S1"), "registration open: the address the page decided on");
  assert.doesNotMatch(code("components/course/CourseEnquiryPaths.js"), /["'`]\/registration|publicRegistrationEnabled/, "the component never decides or builds a registration address");
  assert.ok(paths.includes("/enquiry?course=basic&source=course-enquire"), `individual: ${paths}`);
  assert.ok(paths.some((h) => /^\/enquiry\?/.test(h) && h.includes("type=corporate") && h.includes("course=basic")), `company: ${paths}`);
  assert.deepEqual(paths.filter((h) => LEGACY.test(h)), []);
  assert.doesNotMatch(JSON.stringify(courseContent), /request-proposal|"\/contact/);
  assert.equal(scaffoldingContent.corporate.primary.href, corporate);
  assert.match(trainingContent.hero.secondary.href, /^\/enquiry\?type=corporate/);
  assert.match(trainingContent.corporate.primary.href, /^\/enquiry\?type=corporate/);
  assert.match(read("app/insights/[slug]/page.js"), /const enquiryLink = \(href\) => \(href === "\/request-proposal" \? CORPORATE_ENQUIRY : href\);/);
  assert.match(read("app/insights/[slug]/page.js"), /const CORPORATE_ENQUIRY = "\/enquiry\?type=corporate&source=direct";/);
  assert.match(read("app/insights/[slug]/page.js"), /href=\{enquiryLink\(item\.ctaHref\) \|\|/);
  assert.match(read("app/insights/[slug]/page.js"), /relatedIndustries \|\| \[\]\)\]\.map\(enquiryLink\)/);
  const Sticky = load("components/StickyCta.js").default;
  const bar = `<aside class="sticky-cta is-hidden" aria-label="Quick contact options" inert=""><a class="sticky-cta-proposal" href="${corporate.replace("&", "&amp;")}">Request Proposal</a></aside>`;
  for (const path of ["/", "/index", "/ms", "/ms/training", "/ms/enquiry", "/ms/calendar", "/enquiry", "/verify", "/verify/UJIAN", "/w27-preview"]) assert.equal(render(Sticky, path), "", path);
  for (const path of ["/about", "/services", "/training", "/training/working-at-height", "/calendar", "/contact", "/request-proposal", "/privacy", "/privacy/ms", "/indexes", "/index/about", "/training/index"]) assert.equal(render(Sticky, path), bar, path);
});
check("assistance panel: same channels and recipient as the form; email and WhatsApp are links only with a Privacy Notice", () => {
  const Panel = load("components/w27/enquiry/AssistPanel.js").default;
  for (const [file, name] of [["content/en/enquiry.js", "enquiryEn"], ["content/ms/enquiry.js", "enquiryMs"]]) {
    const module = load(file) as Record<string, any>; const copy = module[name] ?? Object.values(module).find((v: any) => v?.assist);
    for (const [type, email] of [["individual", "admin@terasuniversal.com.my"], ["corporate", "training@terasuniversal.com.my"]]) {
      const links = (privacyAvailable: unknown) => hrefs(render(Panel, "/enquiry", { copy, type, photo: null, privacyAvailable }));
      const wa = "https://wa.me/60195193834", mail = `mailto:${email}`;
      assert.deepEqual(links(true), [...(type === "corporate" ? [mail, wa] : [wa, mail]), "tel:+60195193834"], `${file} ${type}`);
      for (const none of [false, null, undefined, "true"]) assert.deepEqual(links(none), ["tel:+60195193834"], `${file} ${type} without a notice`);
      assert.ok(render(Panel, "/enquiry", { copy, type, photo: null, privacyAvailable: false }).includes(email), "the address stays readable");
    }
  }
});
check("KV-6: no public page shows a generic course graphic", () => {
  const sources = files("app", "components", "content").filter((p) => /\.(js|tsx?)$/.test(p) && !p.startsWith("components/home/") && p !== "content/en/home.js" && p !== "app/w27-preview/page.js");
  assert.deepEqual(sources.filter((p) => /panel-[a-z0-9-]*\.svg|course\.image/.test(code(p))), []);
});

// ---- certificate pages: both real readers, with a counted synthetic lookup ----------------------------------------
const NUMBER = "TU/AWA/2026/0001";
const FOUND = { found: true, certificate_number: NUMBER, holder_name: "PESERTA UJIAN", participant_code_masked: "TU-***-01", company: "SYARIKAT UJIAN", course_title: "Kursus Ujian",
  training_start_date: "2026-03-02", training_end_date: "2026-03-04", issue_date: "2026-04-05", expiry_date: "2028-05-04", status: "valid", is_valid: true, verified_at: "2026-12-25T18:30:00Z" };
const PRIVATE = { ic_number: "SULIT-IC", phone: "SULIT-TEL", email: "SULIT-EMEL", id: "SULIT-ID", participant_code: "SULIT-KOD" };
async function certificate(page: "search" | "qr", value: string, answer: { data?: unknown; error?: { message: string } | null }, lang = "") {
  const calls: unknown[][] = [];
  const logged: string[] = [];
  const loadIn = loader({
    "next/headers": { headers: async () => new Map([["x-forwarded-for", "203.0.113.7, 10.0.0.1"], ["user-agent", "UJIAN"]]) },
    "lib/supabase/server.ts": { createSupabaseServerClient: async () => ({ rpc: async (...args: unknown[]) => { calls.push(args); return { data: null, error: null, ...answer }; } }) },
  });
  const file = page === "search" ? "app/verify/page.tsx" : "app/verify/[token]/page.tsx";
  const module = loadIn(file), query = `${page === "search" && value ? `q=${encodeURIComponent(value)}&` : ""}${lang && `lang=${lang}`}`;
  const error = console.error; console.error = (...args: unknown[]) => { logged.push(JSON.stringify(args)); };
  try {
    const element = await module.default(page === "search" ? { searchParams: Promise.resolve({ q: value || undefined }) } : { params: Promise.resolve({ token: value }) });
    return { calls, logged, module, out: html(element, page === "search" ? "/verify" : `/verify/${value}`, query) };
  } finally { console.error = error; }
}
await checkAsync("certificate: each page makes exactly one lookup with the same arguments, also in Malay; an empty search makes none", async () => {
  assert.equal(git("diff", "--name-only", W27_D1_BASE, "--", ":(literal)app/verify/[token]/page.tsx", "lib/public-verification-rpc.ts", "lib/public-verification-training.ts").trim(), "", "QR page, normalisation and dates");
  assert.equal(git("ls-files", "--", ":(literal)app/verify/[token]/page.tsx").trim(), "app/verify/[token]/page.tsx", "the literal path is really compared");
  const want = [["verify_and_log", { p_query: NUMBER, p_method: "auto", p_ip: "203.0.113.7", p_ua: "UJIAN" }]];
  for (const lang of ["", "ms"]) {
    assert.deepEqual((await certificate("search", NUMBER, { data: [FOUND] }, lang)).calls, want);
    assert.deepEqual((await certificate("qr", encodeURIComponent(NUMBER), { data: [FOUND] }, lang)).calls, want);
    assert.deepEqual((await certificate("search", "", {}, lang)).calls, []);
  }
  assert.deepEqual((await certificate("search", `  ${NUMBER} `, { data: [FOUND] })).calls, want, "trimmed");
  assert.equal(((await certificate("qr", "%E0%A4%A", { data: [] })).calls[0][1] as { p_query: string }).p_query, "%E0%A4%A", "a damaged address is looked up as it is");
  for (const p of ["components/w27/verify/VerifyFrame.js", "app/verify/VerificationResult.tsx"]) assert.doesNotMatch(code(p), /\.rpc\(|fetch\(|router\.|useRouter|supabase/i, `${p}: changing the language makes no request`);
});
await checkAsync("certificate: every status, a missing one, a failed lookup and an unexpected answer are told apart, in both languages", async () => {
  const cases: [string, object, string, string][] = [
    ["valid", { data: [FOUND] }, "Valid certificate", "Sijil sah"],
    ["one row as an object", { data: FOUND }, "Valid certificate", "Sijil sah"],
    ["revoked", { data: [{ ...FOUND, status: "revoked", is_valid: false }] }, "Certificate revoked", "Sijil telah dibatalkan"],
    ["expired", { data: [{ ...FOUND, status: "expired", is_valid: false }] }, "Certificate expired", "Sijil telah tamat tempoh"],
    ["another status", { data: [{ ...FOUND, status: "suspended", is_valid: false }] }, "Certificate suspended", "Status sijil: suspended"],
    ["not found", { data: [] }, "Certificate not found", "Sijil tidak ditemui"],
    ["found: false", { data: [{ found: false }] }, "Certificate not found", "Sijil tidak ditemui"],
    ["failed lookup", { data: null, error: { message: "SULIT-DB" } }, "Verification temporarily unavailable", "Semakan tidak dapat dibuat buat sementara waktu"],
    ["two rows", { data: [FOUND, FOUND] }, "Verification temporarily unavailable", "Semakan tidak dapat dibuat buat sementara waktu"],
    ["wrong shape", { data: [{ status: "valid" }] }, "Verification temporarily unavailable", "Semakan tidak dapat dibuat buat sementara waktu"],
  ];
  for (const [name, answer, en, ms] of cases) for (const page of ["search", "qr"] as const) for (const [lang, title] of [["", en], ["ms", ms]]) {
    const { out, logged } = await certificate(page, NUMBER, answer, lang);
    const results = [...out.matchAll(/role="status"><div class="head">.*?<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
    assert.deepEqual(results, [title], `${name} ${page} ${lang || "en"}`);
    assert.equal(/Valid certificate|Sijil sah/.test(results[0]), Boolean((answer as { data: any }).data?.[0]?.is_valid ?? (answer as { data: any }).data?.is_valid) && !/two rows/.test(name), `${name}: only a valid certificate is called valid`);
    assert.doesNotMatch(out, /SULIT-DB/);
    assert.equal(logged.length, /failed|two rows|wrong/.test(name) ? 1 : 0, `${name}: logged`);
    assert.ok(!logged.join().includes(NUMBER), "the submitted number is not logged");
  }
});
await checkAsync("certificate: only the public fields are shown, the participant ID masked; dates agree in both languages; results are never indexed", async () => {
  const facts = (out: string) => [...out.matchAll(/<dt>([^<]*)<\/dt><dd>([^<]*)<\/dd>/g)].map((m) => [m[1], m[2]]);
  for (const page of ["search", "qr"] as const) {
    const en = await certificate(page, NUMBER, { data: [{ ...FOUND, ...PRIVATE }] }), ms = await certificate(page, NUMBER, { data: [{ ...FOUND, ...PRIVATE }] }, "ms");
    for (const { out } of [en, ms]) assert.doesNotMatch(out, /SULIT/, "a private field that the database might return is not shown");
    // Written out by hand from FOUND: every date is in another month, and the time is Malaysian (18:30 UTC is 2:30 the next day).
    assert.deepEqual(facts(en.out), [["Certificate no.", NUMBER], ["Participant", "PESERTA UJIAN"], ["Participant ID", "TU-***-01"], ["Company", "SYARIKAT UJIAN"], ["Course", "Kursus Ujian"],
      ["Training Period", "2 March 2026 – 4 March 2026"], ["Issue date", "5 April 2026"], ["Expiry date", "4 May 2028"], ["Verified", "26/12/2026, 2:30:00 am"]]);
    assert.deepEqual(facts(ms.out), [["No. sijil", NUMBER], ["Peserta", "PESERTA UJIAN"], ["ID peserta", "TU-***-01"], ["Syarikat", "SYARIKAT UJIAN"], ["Kursus", "Kursus Ujian"],
      ["Tempoh latihan", "2 Mac 2026 – 4 Mac 2026"], ["Tarikh dikeluarkan", "5 April 2026"], ["Tarikh luput", "4 Mei 2028"], ["Disemak pada", "26/12/2026, 2:30:00 PG"]]);
    const bare = await certificate(page, NUMBER, { data: [{ ...FOUND, participant_code_masked: null, company: null, expiry_date: null, training_start_date: null, training_end_date: null }] });
    assert.deepEqual(facts(bare.out).map(([k]) => k), ["Certificate no.", "Participant", "Course", "Issue date", "Verified"], "empty fields are left out");
  }
  const search = (await certificate("search", "", {})).module, qr = (await certificate("qr", "X", { data: [] })).module;
  assert.deepEqual((await search.generateMetadata({ searchParams: Promise.resolve({ q: "X" }) })).robots, { index: false, follow: false });
  assert.deepEqual((await search.generateMetadata({ searchParams: Promise.resolve({}) })).robots, { index: true, follow: true });
  assert.deepEqual(qr.metadata.robots, { index: false, follow: false });
  const { verifyText: verify } = load("content/verify.js");
  const shape = (v: unknown): unknown => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v);
  assert.deepEqual(shape(verify.ms), shape(verify.en), "same keys in both languages");
});

const model = load("components/w27/calendar/year-model.js");
const row = (over: object = {}) => ({ id: "U-1", programme: "BSS", start_date: "2027-03-02", end_date: "2027-03-03", publicDisplay: true, hold: false, ...over });
const shown = (...rows: object[]) => model.createYearModel(rows, 2027, "2027-01-01").sessions.length;
check("calendar: only approved sessions that are not on hold and have the right number of days are shown", () => {
  assert.equal(shown(row()), 1);
  for (const over of [{ hold: true }, { hold: undefined }, { hold: "false" }, { publicDisplay: false }, { publicDisplay: "yes" }, { publicDisplay: undefined }, { end_date: "2027-03-04" }, { end_date: "2027-03-02" }, { programme: "XXX" }, { id: "" }, { start_date: "2027-02-30" }, { start_date: "2028-03-02", end_date: "2028-03-03" }]) assert.equal(shown(row(over)), 0, JSON.stringify(over));
  assert.equal(shown(row(), row()), 0, "a repeated id is not trusted");
  for (const code of ["BSS", "ISS", "ASS"]) assert.equal(model.PROGRAMMES[code].days, 2, code);
  assert.deepEqual(Object.values(model.PROGRAMMES).map((p: any) => p.days), [10, 10, 10, 2, 2, 2, 2, 2, 2, 10], "GO D-4 (Owner, 29 Dec 2026), named change: BSEF, the Level 1 course for foreign participants, is added last");
});
// GO D-4 (Owner, 29 Dec 2026, P1-113), named change: the site now holds the schedule that the Owner approved. The checks of the empty state below keep
// their words and run with nothing approved (EMPTY); next to each one stands the same check with the files of this repository.
const EMPTY = { "data/training-calendar-2027.json": { year: 2027, approval: null, sessions: [] }, "components/w27/calendar/owner-approval.js": { OWNER_APPROVAL: null } };
const HERE = { TERAS_W27_CALENDAR_SAMPLE: `local:${hostname()}` }; // the switch, naming this computer
check("calendar: with nothing approved no schedule is in the site, else exactly the approved one; the invented sample appears only on a computer that names itself, never on Vercel", () => {
  const { getYearCalendar } = loader(EMPTY)("components/w27/calendar/source.js"), current = load("components/w27/calendar/source.js").getYearCalendar, approvedIds = load("data/training-calendar-2027.json").sessions.map((s: { id: string }) => s.id).sort();
  const none = (env: object) => {
    const { sessions, sample } = getYearCalendar(env); assert.deepEqual([sessions.length, sample], [0, false], JSON.stringify(env));
    const now = current(env); assert.deepEqual([now.sessions.map((s: { id: string }) => s.id).sort(), now.sample], [approvedIds, false], `${JSON.stringify(env)}: the approved schedule, nothing invented`);
  };
  none({});
  for (const value of ["on", "true", "1", "local", "local:", `local:${hostname()}x`, "local:another-computer", ` local:${hostname()}`]) none({ TERAS_W27_CALENDAR_SAMPLE: value });
  for (const VERCEL_ENV of ["production", "preview", "development", "staging"]) none({ ...HERE, VERCEL_ENV });
  none({ ...HERE, VERCEL: "1" });
  const sample = getYearCalendar(HERE);
  assert.equal(sample.sample, true);
  assert.equal(sample.sessions.length, 31, "the three must-never-show rows are left out");
  assert.ok(sample.sessions.every((s: { id: string }) => s.id.startsWith("SAMPLE-")));
  assert.deepEqual(files("app", "components", "lib", ".").filter((p) => /\.(js|tsx?|mjs|json|env.*)$/.test(p) && !p.startsWith("scripts/") && /TERAS_W27_CALENDAR_SAMPLE/.test(read(p))), ["components/w27/calendar/source.js"], "one reader, and no file sets it");
});
await checkAsync("calendar: with the sample on, both pages wait for the request, so no build can store the invented sessions; with it off they never do", async () => {
  const name = "TERAS_W27_CALENDAR_SAMPLE", before = process.env[name], open = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };
  try {
    for (const [value, asked] of [[HERE[name], true], ["", false], ["local:another-computer", false]] as const) for (const [path, file] of [["/calendar", "app/calendar/page.js"], ["/ms/calendar", "app/ms/calendar/page.js"]]) {
      let waited = 0; process.env[name] = value;
      const page = loader({ ...EMPTY, "next/server": { connection: async () => { waited += 1; } }, "lib/public-content.ts": { ...load("lib/public-content.ts"), getPublishedSchedulesWithState: async () => ({ schedules: [], error: false }) } })(file).default;
      const out = html(await page(open), path);
      assert.deepEqual([waited, out.includes(load("content/calendar-year.js").calendarYear?.[path === "/calendar" ? "en" : "ms"]?.sample ?? "role=\"note\"")], [asked ? 1 : 0, asked], `${path} ${value || "off"}`);
      // GO D-4: with the approved schedule both pages wait whatever the switch says, and the sample note still follows the switch alone.
      waited = 0; const now = html(await loader({ "next/server": { connection: async () => { waited += 1; } } })(file).default(open), path);
      assert.deepEqual([waited, now.includes(load("content/calendar-year.js").calendarYear[path === "/calendar" ? "en" : "ms"].sample), now.includes("SAMPLE-")], [1, asked, false], `${path} ${value || "off"}: approved schedule`);
    }
  } finally { if (before === undefined) delete process.env[name]; else process.env[name] = before; }
  assert.match(code("components/w27/calendar/source.js"), /if \(sampleHere\(process\.env\) \|\| approved\.sessions\.length > 0\) await connection\(\);\n  return getYearCalendar\(\);/, "the switch is read again after the request arrives");
  for (const p of ["app/enquiry/page.js", "app/ms/enquiry/page.js"]) assert.match(code(p), /await searchParams/, `${p}: made for each request, so its dates follow the switch too`);
});
// ---- GO D-2: the approved schedule of the site ------------------------------------------------------------------------
// GO D-4 (Owner directive "training calendar only", 29 Dec 2026), named change: the public calendar shows training sessions only. A schedule file has
// no list of holidays any more (it had one, shown when confirmed); one that brings a holiday, right fingerprint or not, is refused as a whole.
const HOLIDAY = { date: "2027-08-31", name: "Test holiday", publicDisplay: true, confirmed: true };
const approval = load("components/w27/calendar/approved.js"), FILE = "data/training-calendar-2027.json", RECORD = "components/w27/calendar/owner-approval.js";
const invented = (over: object = {}) => { // invented rows only: no draft session of TERAS may be in the repository
  const file = { year: 2027, sessions: [["BSE", "2027-02-01", "2027-02-10"], ["BSI", "2027-03-02", "2027-03-03"], ["BSS", "2027-04-06", "2027-04-07"], ["ISE", "2027-05-03", "2027-05-12"], ["BSE", "2027-06-07", "2027-06-16"]].map(([programme, start_date, end_date], i) => ({ id: `TEST-${i + 1}`, programme, start_date, end_date, publicDisplay: true, hold: false })), ...over };
  return { ...file, approval: { reference: "P1-999", date: "2026-12-27", sessions: file.sessions.length, sha256: approval.scheduleFingerprint(file) } };
};
const mute = <T,>(run: () => T): T => { const was = console.error; console.error = () => {}; try { return run(); } finally { console.error = was; } };
const SOURCES_OF_RECORD = () => files("app", "components", "content", "data", "lib").filter((p) => /\.(js|tsx?)$/.test(p) && p !== RECORD && /OWNER_APPROVAL|owner-approval/.test(read(p)));
// GO D-4 (P1-113), named change: this check said that the file is empty and that nothing is approved, until the Owner's decision was written in RECORD
// and here. The decision below is copied from the Owner's words. No date is repeated here: the fingerprint covers every session.
const DECISION = { reference: "P1-113", date: "2026-12-29", sessions: 66, sha256: "9dccb954c8ad15da34f05ae90091c811a739a9ea09d9344b3adf391b1a54481f" };
check("approved schedule: the file in the repository is exactly the 66 sessions of the Owner's decision P1-113, and a session reference is in no other public source", () => {
  const file = JSON.parse(read(FILE));
  assert.deepEqual(load(RECORD).OWNER_APPROVAL, DECISION, "the recorded decision"); assert.deepEqual(file.approval, DECISION, "the approval in the file");
  assert.deepEqual(Object.keys(file), ["year", "approval", "sessions"]); assert.equal(file.year, 2027);
  assert.equal(createHash("sha256").update(JSON.stringify([file.year, file.sessions])).digest("hex"), DECISION.sha256, "counted here, not by the site");
  assert.equal(approval.scheduleProblem(file), ""); assert.deepEqual([load("components/w27/calendar/source.js").getYearCalendar({}).sessions.length, load("components/w27/calendar/source.js").scheduleRefused], [66, false]);
  assert.deepEqual(files("app", "components", "content", "data", "lib", "public").filter((p) => /\.(js|tsx?|mts|json|csv|md|txt)$/.test(p) && /X27-\d/.test(read(p))), [FILE]);
  assert.deepEqual(loader(EMPTY)("components/w27/calendar/source.js").approvedUpcoming(), [], "GO D-3 (K-35), named change: no approved schedule is an empty list; it was null, which opened the CRM list");
  assert.deepEqual(SOURCES_OF_RECORD(), ["components/w27/calendar/approved.js"], "one reader of the recorded approval");
});
check("approved schedule: it is shown only when it is exactly what was approved; one wrong row refuses the whole file", () => {
  const shown = (file: any, record: any = file?.approval ?? invented().approval) => mute(() => approval.approvedSchedule(file, record).sessions.length), again = (file: any, edit: (f: any) => void) => { const f = structuredClone(file); edit(f); f.approval.sessions = f.sessions.length; f.approval.sha256 = approval.scheduleFingerprint(f); return f; };
  const good = invented(); assert.equal(approval.scheduleProblem(good, good.approval), ""); assert.equal(shown(good), 5);
  // changed after the approval
  for (const edit of [(f: any) => f.sessions.pop(), (f: any) => { f.sessions[0].start_date = "2027-02-02"; }, (f: any) => { f.sessions[1].programme = "ISI"; }, (f: any) => f.sessions.push({ ...f.sessions[0], id: "TEST-9" }), (f: any) => { f.holidays = []; }, (f: any) => f.sessions.reverse(), (f: any) => { f.approval = null; }, (f: any) => { delete f.approval; }, (f: any) => { f.approval.reference = "yes"; }, (f: any) => { f.approval.reference = ""; }, (f: any) => { f.approval.date = "2026-02-30"; }, (f: any) => { f.approval.sessions = 4; }, (f: any) => { f.approval.sha256 = "0".repeat(64); }, (f: any) => { f.sessions = null; }, (f: any) => { f.year = "2027"; }]) { const f = structuredClone(good); edit(f); assert.equal(shown(f, good.approval), 0, String(edit)); assert.equal(shown(f), 0, String(edit)); }
  // approved with a right fingerprint, but a row that must never be shown
  for (const edit of [(f: any) => { f.sessions[2].hold = true; }, (f: any) => { delete f.sessions[2].hold; }, (f: any) => { f.sessions[2].publicDisplay = false; }, (f: any) => { f.sessions[2].end_date = "2027-04-08"; }, (f: any) => { f.sessions[2].id = "TEST-1"; }, (f: any) => { f.sessions[2].programme = "XXX"; }, (f: any) => { f.holidays = [HOLIDAY]; }, (f: any) => { f.events = []; }]) assert.equal(shown(again(good, edit)), 0, String(edit));
  assert.equal(shown(again(good, () => {})), 5);
  for (const bad of [undefined, null, {}, [], { year: 2027, approval: null, sessions: good.sessions, holidays: [] }]) assert.equal(shown(bad), 0);
});
// GO D-2A (D2A-01): a file that agrees with itself is not an approval. It is compared with the Owner's decision, recorded in another file.
check("approved schedule: a consistent file is refused unless the Owner's recorded decision names exactly that content", () => {
  const good = invented(), refused = (record: any, file: any = good) => mute(() => approval.approvedSchedule(file, record));
  assert.deepEqual([refused(good.approval).sessions.length, refused(good.approval).refused], [5, false]);
  assert.deepEqual(mute(() => approval.approvedSchedule(good)), { sessions: [], refused: true }, "the record of this repository: another schedule is approved");
  for (const record of [null, {}, ...[{ reference: "P1-998" }, { date: "2026-12-28" }, { sessions: 4 }, { sha256: "0".repeat(64) }].map((over) => ({ ...good.approval, ...over }))]) assert.deepEqual(refused(record), { sessions: [], refused: true }, JSON.stringify(record));
  const other = invented({ sessions: good.sessions.slice(1) }); assert.equal(refused(good.approval, other).refused, true, "another consistent file under the same register entry");
  const empty = { year: 2027, approval: null, sessions: [] };
  assert.equal(refused(good.approval, empty).refused, true, "an approved schedule that has gone missing");
  assert.equal(refused(null, empty).refused, false, "nothing approved, nothing claimed: the normal empty state");
});
// Every public page that shows training dates, with one schedule file and one recorded decision, and a counter on both CRM readers. `day` fixes the date, so these checks never expire.
const PAGES = [["/", "app/page.js"], ["/ms", "app/ms/page.js"], ["/training/basic-scaffolder-level-1", "app/training/[slug]/page.js"], ["/calendar", "app/calendar/page.js"], ["/ms/calendar", "app/ms/calendar/page.js"], ["/enquiry", "app/enquiry/page.js"], ["/ms/enquiry", "app/ms/enquiry/page.js"]] as const;
async function pagesWith(file: any, record: any, day: string, former = false) { // former: the page lists as they were before GO D-3, to prove that the counter counts
  const seen = { crm: 0, waited: {} as Record<string, number>, html: {} as Record<string, string>, by: {} as Record<string, number> };
  const crm = async () => { seen.crm += 1; return []; };
  mock.timers.enable({ apis: ["Date"], now: new Date(`${day}T04:00:00Z`) });
  const was = console.error; console.error = () => {};
  try {
    let now = "";
    const loadIn = loader({ [FILE]: file, [RECORD]: { OWNER_APPROVAL: record }, "next/headers": { headers: async () => new Map(), cookies: async () => ({ get() {}, getAll: () => [] }) }, "next/server": { connection: async () => { seen.waited[now] += 1; } },
      "lib/public-content.ts": { ...load("lib/public-content.ts"), getUpcomingSchedules: crm, getPublishedSchedulesWithState: async () => ({ schedules: await crm(), error: false }) },
      ...(former ? { "components/w27/calendar/schedules.js": { getUpcomingSchedules: crm, getPublishedSchedulesWithState: async () => ({ schedules: await crm(), error: false }) } } : {}) });
    for (const [path, source] of PAGES) {
      now = path; seen.waited[path] = 0; const before = seen.crm;
      const query = /enquiry$/.test(path) ? { course: "basic-scaffolder-level-1" } : {};
      seen.html[path] = html(await loadIn(source).default({ params: Promise.resolve(path.startsWith("/training/") ? { slug: "basic-scaffolder-level-1" } : {}), searchParams: Promise.resolve(query) }), path);
      seen.by[path] = seen.crm - before;
    }
  } finally { console.error = was; mock.timers.reset(); }
  return seen;
}
await checkAsync("approved schedule: the calendar, homepages, course pages and forms show the same approved sessions, for enquiry only, and never ask the CRM", async () => {
  const file = invented(), early = await pagesWith(file, file.approval, "2027-01-15"), later = await pagesWith(file, file.approval, "2027-03-02");
  // GO D-2B (D2B-01): the page checks of the version reviewed in A20, word for word, on a fixed date. A date in a form is not a link to a session.
  for (const [path, dates] of [["/", ["2027-02-01", "2027-03-02", "2027-05-03"]], ["/ms", ["2027-02-01", "2027-03-02", "2027-05-03"]]] as const) { const out = early.html[path]; for (const d of dates) assert.ok(out.includes(`session=${d}`), `${path} ${d}`); assert.ok(!out.includes("2027-06-07"), "three sessions at most"); assert.doesNotMatch(out, /\/registration\//, path); }
  const course = early.html["/training/basic-scaffolder-level-1"];
  for (const d of ["2027-02-01", "2027-06-07"]) assert.ok(course.includes(`session=${d}`), d); assert.ok(!course.includes("2027-05-03"), "another course"); assert.doesNotMatch(course, /\/registration\//);
  // Then exactly: every link to a session (its course, date and source) and every date offered in a form, in the order of the page, on both days.
  const L1 = "basic-scaffolder-level-1", rows = [[L1, "2027-02-01"], ["scaffolding-inspector-basic", "2027-03-02"], ["intermediate-scaffolder-level-2", "2027-05-03"], [L1, "2027-06-07"]];
  const links = (out: string) => [...out.matchAll(/href="([^"]*session=[^"]*)"/g)].map((m) => m[1].replaceAll("&amp;", "&")), options = (out: string) => [...out.matchAll(/<option [^>]*value="(\d{4}-[^"]*)"/g)].map((m) => m[1]);
  const link = (pre: string, source: string, some: string[][]) => some.map(([slug, date]) => `${pre}/enquiry?course=${slug}&session=${date}&source=${source}`), dates = (some: string[][]) => some.map(([, date]) => date);
  for (const [seen, open] of [[early, rows], [later, rows.slice(2)]] as const) {
    const own = open.filter(([slug]) => slug === L1);
    for (const [pre, home, calendar, form] of [["", "/", "/calendar", "/enquiry"], ["/ms", "/ms", "/ms/calendar", "/ms/enquiry"]]) {
      assert.deepEqual([links(seen.html[home]), options(seen.html[home])], [link(pre, "calendar", open.slice(0, 3)), []], `${home}: the three nearest, nearest first; a session that has started, and a Supervisor level without a course page, are left out`);
      assert.deepEqual([links(seen.html[calendar]), options(seen.html[calendar])], [[...link(pre, "calendar", open), ...link(pre, "calendar", open)], []], `${calendar}: every session still open, in order, in the year view and in the list`);
      assert.deepEqual([links(seen.html[form]), options(seen.html[form])], [[], dates(own)], `${form}: the sessions of the chosen course that have not started`);
    }
    assert.deepEqual([links(seen.html["/training/" + L1]), options(seen.html["/training/" + L1])], [link("", "course-schedule", own), []], "the course page: its own sessions that have not started");
  }
  for (const p of ["/calendar", "/ms/calendar"]) for (const seen of [early, later]) {
    assert.equal(seen.waited[p], 1, `${p}: made for each request`);
    assert.ok(seen.html[p].includes("Basic (L1)"), p); assert.doesNotMatch(seen.html[p], /holiday|\bcuti\b/i, `${p}: training sessions only`); assert.ok(!seen.html[p].includes(load("content/calendar-year.js").calendarYear[p === "/calendar" ? "en" : "ms"].sample), p);
  }
  for (const seen of [early, later]) for (const [p] of PAGES) { assert.doesNotMatch(seen.html[p], /SAMPLE-|P1-999|\/registration\//, p); if (!/calendar$/.test(p)) assert.equal(seen.waited[p], 0, `${p}: no wait for the schedule`); }
  for (const p of ["app/page.js", "app/ms/page.js", "app/training/[slug]/page.js"]) assert.match(code(p), /^export const revalidate = 60;/m, p);
  assert.deepEqual([early.by, later.by], [1, 2].map(() => Object.fromEntries(PAGES.map(([p]) => [p, 0]))), "the CRM is not asked by any page");
  const lists = loader({ [FILE]: file, [RECORD]: { OWNER_APPROVAL: file.approval } }), source = lists("components/w27/calendar/source.js"), schedules = lists("components/w27/calendar/schedules.js"), ids = (some: any[]) => some.map((r) => r.id);
  const upcoming = source.approvedUpcoming(undefined, "2027-03-02");
  assert.deepEqual(upcoming.map((r: any) => r.id), ["TEST-4", "TEST-5"], "a session that has started, and a Supervisor level without a course page, are not on the homepage or course pages");
  assert.ok(upcoming.every((r: any) => r.registration_available === false && r.fee === null && r.venue === null && r.available_seats === 0));
  assert.deepEqual(ids(source.getYearCalendar().sessions), ["TEST-1", "TEST-2", "TEST-3", "TEST-4", "TEST-5"], "the calendar: every approved session, in order");
  for (const [day, home, all] of [["2027-01-15", ["TEST-1", "TEST-2", "TEST-4"], ["TEST-1", "TEST-2", "TEST-4", "TEST-5"]], ["2027-03-02", ["TEST-4", "TEST-5"], ["TEST-4", "TEST-5"]]] as const) {
    mock.timers.enable({ apis: ["Date"], now: new Date(`${day}T04:00:00Z`) });
    try { const course = await schedules.getPublishedSchedulesWithState(); assert.deepEqual([ids(await schedules.getUpcomingSchedules()), ids(course.schedules), course.error], [home, all, false], `${day}: the lists of the homepages and of the course pages`); } finally { mock.timers.reset(); }
  }
});
// GO D-2A (D2A-02): "refused" is not "none yet".
await checkAsync("refused schedule: a corrupted, changed, unapproved or missing schedule shows no date on any page and never falls back to the CRM", async () => {
  const good = invented(), edit = (run: (f: any) => void) => { const f = structuredClone(good); run(f); return f; };
  const cases: [string, any, any][] = [["changed after approval", edit((f) => { f.sessions[0].start_date = "2027-02-02"; }), good.approval], ["no recorded decision", good, null], ["a decision about other content", good, { ...good.approval, sha256: "0".repeat(64) }],
    ["one row removed", edit((f) => f.sessions.pop()), good.approval], ["incomplete file", {}, good.approval], ["incomplete file, nothing approved", { year: 2027, approval: null, sessions: null }, null], ["sessions without an approval, nothing approved", { ...good, approval: null }, null], ["emptied after approval", { year: 2027, approval: null, sessions: [] }, good.approval], ["a holiday added to approved sessions", { ...good, holidays: [HOLIDAY] }, good.approval]];
  const unavailable = { "/calendar": load("content/en/calendar.js"), "/training/basic-scaffolder-level-1": load("content/en/course.js"), "/ms/calendar": null };
  for (const [name, file, record] of cases) {
    const seen = await pagesWith(file, record, "2027-01-15");
    assert.deepEqual(seen.by, Object.fromEntries(PAGES.map(([p]) => [p, 0])), `${name}: the CRM is not asked`);
    for (const [p] of PAGES) assert.doesNotMatch(seen.html[p], /2027-0[2-6]-\d\d|Test holiday|P1-999/, `${name} ${p}: no date`);
    for (const p of Object.keys(unavailable)) assert.match(seen.html[p], p === "/ms/calendar" ? /role="alert"/ : /Training dates are temporarily unavailable\./, `${name} ${p}: says that the dates are unavailable`);
  }
  // GO D-3 (K-35), named change: with nothing approved the CRM is not asked either (it was, once by each of four pages). No page shows a
  // date or says that something is wrong, and each page that would show dates offers a way to ask in its own language.
  const none = await pagesWith({ year: 2027, approval: null, sessions: [] }, null, "2027-01-15");
  assert.deepEqual(none.by, Object.fromEntries(PAGES.map(([p]) => [p, 0])), "nothing approved yet: the CRM is not asked");
  for (const [p] of PAGES) { assert.doesNotMatch(none.html[p], /2027-\d\d-\d\d|session=/, `${p}: no date`); assert.doesNotMatch(none.html[p], /live TERAS training calendar|TERAS training records|diambil terus daripada kalendar/, `${p}: no claim of a live source`); }
  for (const [p, id, href] of [["/", "upcoming-training", "/enquiry?source=direct"], ["/ms", "upcoming-training", "/ms/enquiry?source=direct"], ["/calendar", "calendar-sessions", "/enquiry?source=direct"]]) assert.ok(hrefs(none.html[p].split(`id="${id}"`)[1].split("</section>")[0]).includes(href), `${p}: a way to ask where the dates would be`);
  assert.ok(hrefs(none.html["/ms/calendar"]).some((h) => h.startsWith("/ms/enquiry")) && hrefs(none.html["/training/basic-scaffolder-level-1"]).some((h) => h.startsWith("/enquiry?")), "the Malay calendar and the course page: a way to ask");
  // The counter itself: with the page lists as they were before GO D-3, the same four pages are counted, once each.
  const former = await pagesWith({ year: 2027, approval: null, sessions: [] }, null, "2027-01-15", true);
  assert.deepEqual(former.by, { "/": 1, "/ms": 1, "/training/basic-scaffolder-level-1": 1, "/calendar": 1, "/ms/calendar": 0, "/enquiry": 0, "/ms/enquiry": 0 }, "control: the counter counts");
  for (const p of Object.keys(unavailable)) assert.doesNotMatch(none.html[p], /role="alert"|temporarily unavailable/, p);
});
check("GO D-4: no public calendar source names, styles or carries a holiday, festival or other event; every name on the calendar is a TERAS programme", () => {
  const sources = files("components/w27/calendar", "components/w27/calendar-ms", "components/calendar", "app/calendar", "app/ms/calendar", "content/calendar-year.js", "content/en/calendar.js", "content/ms/calendar-w27.js", "data/training-calendar-2027.json").concat("components/TrainingCalendar.js");
  assert.ok(sources.length >= 15);
  assert.deepEqual(sources.filter((p) => /holiday|\bcuti\b|festiv|perayaan/i.test(read(p))), []);
  assert.deepEqual(Object.keys(model.createYearModel(invented().sessions, 2027, "2027-01-01")).sort(), ["sessions", "year"]);
  assert.ok(Object.values(model.PROGRAMMES).every((row: any) => /^Scaffolding Supervisor \((Basic|Intermediate|Advanced)\)$/.test(row.title ?? "") || load("data/courseCatalog.js").findCourse(row.slug)), "a title comes from the programme, never from the file");
});
await checkAsync("GO D-4: the session for foreign participants says so on every page, in the form and in the message; no other session does", async () => {
  const file = invented({ sessions: [["BSEF", "2027-02-08", "2027-02-17"], ["BSE", "2027-06-07", "2027-06-16"]].map(([programme, start_date, end_date], i) => ({ id: `TEST-${i + 1}`, programme, start_date, end_date, publicDisplay: true, hold: false })) });
  const seen = await pagesWith(file, file.approval, "2027-01-15"), text = (p: string) => seen.html[p].replaceAll("<!-- -->", ""), count = (s: string) => s.split("Foreigner").length - 1;
  for (const p of ["/", "/ms"]) { const rows = text(p).split('id="upcoming-training"')[1].split("</section>")[0].split('role="row"').slice(2); assert.deepEqual([rows.length, /<b>Basic Scaffolder \(Level 1\), Foreigner<\/b>/.test(rows[0]), count(rows[1])], [2, true, 0], p); }
  for (const p of ["/calendar", "/ms/calendar"]) { const [a, b] = text(p).split("<h3").slice(1); assert.match(a, /^[^>]*>Basic Scaffolder \(Level 1\), Foreigner<\/h3>/, p); assert.match(b, /^[^>]*>Basic Scaffolder \(Level 1\)<\/h3>/, p); }
  const cards = text("/training/basic-scaffolder-level-1").split('id="course-sessions"')[1].split("<article").slice(1); assert.deepEqual([cards.length, /<span>[^<]*Feb[^<]*, Foreigner<\/span>/.test(cards[0]), count(cards[1])], [2, true, 0], "the course page, in the visible date");
  for (const p of ["/enquiry", "/ms/enquiry"]) { const o = [...text(p).matchAll(/<option [^>]*value="(2027-[^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[1], /, Foreigner$/.test(m[2])]); assert.deepEqual(o, [["2027-02-08", true], ["2027-06-07", false]], p); }
  const { sessionLabel } = load("components/w27/enquiry/enquiry.js"), list = [{ course: "a", start_date: "2027-02-08", note: "Foreigner" }, { course: "b", start_date: "2027-02-08" }];
  assert.deepEqual(["a", "b"].map((c) => /, Foreigner$/.test(sessionLabel("2027-02-08", "en", list, c))), [true, false], "the message names it for its own course only");
  const { prepareEnquiry } = load("components/w27/enquiry/enquiry.js"), { courseCatalog } = load("data/courseCatalog.js"), course = "basic-scaffolder-level-1";
  for (const lang of ["en", "ms"]) for (const [session, foreign] of [["2027-02-08", true], ["2027-06-07", false]]) {
    const r = prepareEnquiry({ draft: { name: "UJIAN", phone: "0123456789", course, session }, type: "individual", courses: courseCatalog, sessions: [{ course, start_date: "2027-02-08", note: "Foreigner" }, { course, start_date: "2027-06-07" }], copy: load(`content/${lang}/enquiry.js`).enquiry, privacyAvailable: true });
    assert.deepEqual([r.errors, ...[new URL(r.href).searchParams.get("text"), r.email.text].map((m: string) => /2027, Foreigner(\r?\n|$)/.test(m))], [{}, foreign, foreign], `${lang}: the message to TERAS, ${session}`);
  }
});
await checkAsync("GO D-4: a session that ends early in the next month keeps a label that fits there", async () => {
  const file = invented({ sessions: [{ id: "TEST-1", programme: "ASE", start_date: "2027-04-24", end_date: "2027-05-03", publicDisplay: true, hold: false }] });
  const seen = await pagesWith(file, file.approval, "2027-01-15");
  for (const p of ["/calendar", "/ms/calendar"]) assert.deepEqual([...seen.html[p].matchAll(/<a class="[^"]*bar[^"]*"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1]), ["Advanced (L3)", "L3"], p);
});
check("GO D-4 (KAL-01): wherever the headings of the homepage schedule are shown, the columns do not depend on what is in a row", () => {
  const css = read("components/w27/w27.module.css"), widths = (from: string, to = "") => { const at = css.indexOf(from); assert.ok(at >= 0, from); const part = css.slice(at, to ? css.indexOf(to, at) : at + 600); return [...part.matchAll(/\.calRowFee \{ grid-template-columns: ([^;]+);/g)].map((m) => m[1])[0]; };
  assert.match(css.slice(css.lastIndexOf("@media", css.indexOf(".calHead { display: none; }")), css.indexOf(".calHead { display: none; }")), /^@media \(max-width: 760px\)/, "below 761 px there are no headings");
  for (const columns of [widths(".calRowFee {"), widths("@media (min-width: 761px) and (max-width: 900px) {\n  .calRowFee")]) { assert.equal(columns.match(/minmax\(0, [\d.]+fr\)/g)?.length, 5, columns); assert.match(columns, / \d+px$/, columns); assert.doesNotMatch(columns, /auto|content/, columns); }
});
// GO D-5A (K-54): the invented sessions of 2027 are read on a fixed day, so these checks do not expire during 2027.
const onDay = (day: string, run: () => void) => { mock.timers.enable({ apis: ["Date"], now: new Date(`${day}T04:00:00Z`) }); try { run(); } finally { mock.timers.reset(); } };
check("calendar: Supervisor sessions offer WhatsApp only with a Privacy Notice; without one, the telephone number", () => onDay("2027-01-01", () => {
  for (const published of [true, false]) for (const lang of ["en", "ms"]) {
    const loadIn = loader({ ...EMPTY, "lib/privacy-publication.js": { ...load("lib/privacy-publication.js"), privacyPublished: published } });
    const out = render(loadIn("components/w27/calendar/YearCalendar.js").default, "/calendar", { lang, ...loadIn("components/w27/calendar/source.js").getYearCalendar(HERE) });
    const links = hrefs(out), wa = links.filter((h) => /wa\.me/.test(h)).length, tel = links.filter((h) => h.startsWith("tel:")).length;
    assert.ok(published ? wa > 0 && tel === 0 : wa === 0 && tel > 0, `${lang} notice ${published}: WhatsApp ${wa}, telephone ${tel}`);
    assert.equal(links.filter((h) => h.startsWith("mailto:")).length, 0);
  }
}));
check("calendar: the spoken name of every bar starts with its visible text (WCAG 2.5.3)", () => onDay("2027-01-01", () => {
  const { getYearCalendar } = loader(EMPTY)("components/w27/calendar/source.js");
  const html = render(load("components/w27/calendar/YearCalendar.js").default, "/calendar", { lang: "en", ...getYearCalendar(HERE) });
  const bars = [...html.matchAll(/<a [^>]*aria-label="([^"]*)"[^>]*>([^<]*)<\/a>/g)].filter((m) => /class=/.test(m[0]));
  assert.ok(bars.length > 20, String(bars.length));
  for (const [, name, text] of bars) assert.ok(name.startsWith(`${text}, `), `${text}: ${name}`);
}));
check("GO D-5A (K-54): as the year passes, a session that has started keeps its bar and its row but offers no link; after the last one, no session link is left", () => {
  const { getYearCalendar } = loader(EMPTY)("components/w27/calendar/source.js"), Year = load("components/w27/calendar/YearCalendar.js").default, open: number[] = [];
  for (const day of ["2027-01-01", "2027-06-15", "2027-12-31", "2028-01-02"]) for (const lang of ["en", "ms"]) onDay(day, () => {
    const { sessions } = getYearCalendar(HERE), left = sessions.filter((row: any) => row.start > day).length, out = render(Year, "/calendar", { lang, ...getYearCalendar(HERE) }), list = out.slice(out.indexOf('<div class="list">'));
    const bars = out.match(/<(?:a|span) class="bar \w+"/g)?.length ?? 0, started = out.match(/<span class="bar \w+"/g)?.length ?? 0;
    assert.deepEqual([(list.match(/<li>/g) ?? []).length, (list.match(/<a /g) ?? []).length], [31, left], `${day} ${lang}: every row stays; one link for each session still to come`);
    assert.ok(bars >= 31 && (left > 0 ? started < bars : started === bars), `${day} ${lang}: ${started} of ${bars} bars without a link`); open.push(left);
  });
  assert.ok(open[0] === 31 && open[2] > 0 && open[2] < 31 && open[4] === 0 && open[6] === 0, open.join());
});
check("calendar: a session keeps to its month rows, across a month end, without overlapping bars", () => {
  const { getYearCalendar } = loader(EMPTY)("components/w27/calendar/source.js");
  const months = model.yearMonths(getYearCalendar(HERE));
  assert.equal(months.length, 12);
  assert.equal(months.reduce((n: number, m: any) => n + m.starting.length, 0), 31);
  for (const m of months) for (const a of m.bars) for (const b of m.bars) if (a !== b && a.lane === b.lane) assert.ok(a.to < b.from || b.to < a.from, `${m.first}: ${a.row.id} ${b.row.id}`);
});
check("styles: only the frame style sheet reaches outside its own components, and only into the page after the W27 header", () => {
  const css = Object.keys(W27_D1_ADDED).filter((p) => p.endsWith(".css"));
  assert.deepEqual(css.sort(), ["components/w27/calendar/year.module.css", "components/w27/frame/frame.module.css", "components/w27/verify/verify.module.css"]);
  for (const p of css) {
    const text = read(p).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(text, /@import|@font-face|url\(/, p);
    if (!p.includes("/frame/")) assert.doesNotMatch(text, /:global/, p);
    for (const line of text.split(/[{}]/).filter((part, i, all) => /:global/.test(part) && i < all.length - 1)) for (const selector of line.split(/,(?![^(]*\))/)) if (/:global/.test(selector)) assert.match(selector.trim(), /^\.top ~ main /, selector);
  }
});
// The same three folders and file types as public-design-foundation-contract.mts; every import is resolved to the file it opens.
const SOURCES = files("app", "components", "lib").filter((p) => /\.(jsx?|tsx?|css)$/.test(p));
const importsOf = (p: string) => [...read(p).matchAll(/(?:from\s*|import\s*|import\(\s*|require\(\s*|@import\s+(?:url\()?)["'`]([^"'`]+)["'`]/g)].map((m) => local(p, m[1]));
const KIT = /^components\/premium(\/|$)/, W27 = /^components\/w27(\/|$)/;
// How a file can reach lib/public-content, from its syntax tree: the names of each plain named import, and everything else that could open it or a module chosen at run time.
const moduleLoads = (p: string, source: string) => {
  const named: string[] = [], other: string[] = [], tree = ts.createSourceFile(p, source, ts.ScriptTarget.Latest, true);
  if (tree.parseDiagnostics.length) other.push("does not parse");
  const literal = (n: any) => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n), LOADER = /^(?:require|createRequire|eval)$/;
  const visit = (n: any): void => {
    if (literal(n) && /(?:^|\/)public-content(?:\.\w+)?$/.test(n.text)) {
      const clause = ts.isImportDeclaration(n.parent) && n.parent.importClause;
      if (clause && !clause.name && clause.namedBindings && ts.isNamedImports(clause.namedBindings)) named.push(`${clause.isTypeOnly ? "type " : ""}${clause.namedBindings.elements.map((e: any) => e.getText()).join(", ")}`);
      else other.push(n.parent.getText().slice(0, 120));
    }
    if ((ts.isIdentifier(n) || literal(n)) && LOADER.test(n.text)) other.push(n.parent.getText().slice(0, 120));
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && !(n.arguments[0] && literal(n.arguments[0]))) other.push(n.getText().slice(0, 120));
    if ((ts.isNewExpression(n) || ts.isCallExpression(n)) && ts.isIdentifier(n.expression) && n.expression.text === "Function") other.push(n.getText().slice(0, 120));
    ts.forEachChild(n, visit);
  };
  visit(tree);
  return { named, other };
};
check("K-35: outside registration and the CRM, no page or component can open a CRM schedule list", () => {
  // Every import of lib/public-content, by the names it takes. A course page may take the pure helper courseIdentityFromSchedules; nobody takes a list reader, the whole module or a re-export.
  const taken = SOURCES.filter((p) => importsOf(p).includes("lib/public-content")).map((p) => [p, [...code(p).matchAll(/(?:import|export)\s+([^;]*?)\s+from\s*["'][^"']*\/public-content["']/g)].map((m) => m[1]).join(" ")] as const);
  assert.ok(taken.length > 0 && taken.every(([, names]) => names !== ""), JSON.stringify(taken));
  assert.deepEqual(taken.filter(([, names]) => /\*|getUpcomingSchedules|getPublishedSchedulesWithState/.test(names)), []);
  // GO D-3A (D3A-04) and D-3B (D3B-04): read by the TypeScript parser, so escapes such as "\x2d", brackets and comments make no difference. Every string that
  // names the module, in any folder a page can import from, must be the source of a plain named import, and these are all of them.
  const loads = files("app", "components", "content", "data", "lib").filter((p) => /\.[cm]?[jt]sx?$/.test(p)).map((p) => [p, moduleLoads(p, read(p))] as const);
  assert.ok(loads.length > 500 && loads.some(([, x]) => x.named.length), "the parser reads the site");
  assert.deepEqual(loads.flatMap(([p, x]) => x.other.map((t) => `${p}: ${t}`)), []);
  assert.deepEqual(loads.filter(([, x]) => x.named.length).map(([p, x]) => `${p}: ${x.named.join("; ")}`).sort(), ["app/registration/[scheduleId]/page.tsx: getPublicRegistrationSchedule", "app/training/[slug]/page.js: courseIdentityFromSchedules",
    "components/course/CourseSessions.tsx: type PublicSchedule", "components/public/PublicRegistrationFlow.tsx: type PublicRegistrationSchedule", "lib/session-display.ts: type PublicSchedule"]);
  // The parser itself, on made-up code: what must be refused is refused, and ordinary code is not.
  const refused = (code: string) => moduleLoads("made-up.js", code).other.length > 0;
  for (const code of ['import("../lib/public\\x2dcontent")', 'import(`../lib/public-content`)', 'import("../lib/public-" + "content")', '(require)(path)', 'const r = require; r(path)', 'module["require"](path)', 'globalThis.require(path)', 'import { createRequire } from "node:module"',
    'export { a } from "../lib/public-content"', 'import * as a from "../lib/public-content"', 'import a from "../lib/public-content"', 'const path = "@/lib/public-content"', 'eval(text)', 'new Function(text)']) assert.ok(refused(code), code);
  for (const code of ['import { a } from "../lib/public-content"', 'import("./chart")', 'const label = "public content"', 'const text = "We require PPE"', '// require("../lib/public-content")']) assert.ok(!refused(code), code);
  assert.deepEqual(importsOf("components/w27/calendar/schedules.js"), ["components/w27/calendar/source"]);
  assert.deepEqual(SOURCES.filter((p) => importsOf(p).includes("components/w27/calendar/schedules")).sort(), ["app/calendar/page.js", "app/ms/page.js", "app/page.js", "app/training/[slug]/page.js", "app/w27-preview/page.js"]);
});
check("isolation, current files: who uses the W27 components and the Premium kit, exactly", () => {
  const users = (kind: RegExp, own: string) => SOURCES.filter((p) => !p.startsWith(own) && importsOf(p).some((spec) => kind.test(spec))).sort();
  assert.deepEqual(users(W27, "components/w27/"), ["app/calendar/page.js", "app/enquiry/page.js", "app/ms/calendar/page.js", "app/ms/enquiry/page.js", "app/ms/page.js", "app/ms/training/page.js", "app/page.js",
    "app/training/[slug]/page.js", // GO D-2: the approved sessions of the course, from components/w27/calendar/source.js
    "app/verify/VerificationResult.tsx", "app/verify/page.tsx", "app/w27-preview/page.js", "components/premium/PremiumFooter.js", "components/premium/PremiumHeader.js"]);
  const kit = users(KIT, "components/premium/");
  assert.deepEqual(kit.filter((p) => /^(app\/(admin|api|verify|registration|payments|feedback|enquiry|ms)|components\/(admin|public|w27))\//.test(p)), []);
  assert.deepEqual(kit, git("grep", "-lE", "(from|import) +[\"'][^\"']*(/premium/|premium\\.module\\.css)", W27_D1_BASE, "--", "app", "components", "lib").trim().split("\n").map((l) => l.replace(/^[^:]+:/, ""))
    .filter((p) => !p.startsWith("components/premium/")).sort(), "the same files as before D-1");
  for (const p of ["app/verify/VerificationResult.tsx", "app/verify/page.tsx"]) for (const spec of importsOf(p).filter((x) => W27.test(x))) assert.match(spec, /^components\/w27\/(?:verify\/|W27Footer(?:Ms)?$|fonts$|w27\.module\.css$)/, `${p}: ${spec}`);
  assert.deepEqual(importsOf("app/calendar/page.js").filter((x) => W27.test(x)).filter((x) => !/w27\/(?:calendar\/|fonts$|w27\.module\.css$)/.test(x)), []);
  for (const p of SOURCES.filter((x) => x.startsWith("components/w27/") && x.endsWith(".css") && !x.includes("/frame/"))) assert.doesNotMatch(read(p).replace(/\/\*[\s\S]*?\*\//g, ""), /@import|@font-face|:global/, p);
  assert.deepEqual(SOURCES.filter((p) => p.startsWith("components/w27/") && importsOf(p).some((x) => KIT.test(x))), ["components/w27/frame/FrameFooter.js", "components/w27/frame/FrameHeader.js"].filter((p) => importsOf(p).some((x) => KIT.test(x))), "W27 components do not use the Premium kit");
  assert.doesNotMatch(read("app/globals.css"), /w27/);
});
check("K-27: the two older pages carry no form; nothing a visitor can open sends an enquiry to the CRM; both ways to the new form are plain links", () => {
  const live = files("app").filter((p) => /\/(page|layout|not-found|loading|error)\.(js|tsx)$/.test(p) || p === "app/not-found.js").filter((p) => !/^app\/(admin|api)\//.test(p)), seen = new Set<string>();
  const visit = (p: string) => { if (seen.has(p)) return; seen.add(p); for (const spec of importsOf(p)) { const hit = [spec, `${spec}.js`, `${spec}.tsx`, `${spec}.ts`, `${spec}/index.js`].find((x) => /\.(js|tsx?)$/.test(x) && existsSync(at(x))); if (hit) visit(hit); } };
  live.forEach(visit); assert.ok(seen.size > 100 && seen.has("components/public/EnquiryChoice.js") && seen.has("components/w27/enquiry/EnquiryForm.js"), String(seen.size));
  assert.deepEqual([...seen].filter((p) => /["'`]\/api\/(contact|request-proposal)\b/.test(code(p))), []);
  for (const p of ["components/ContactEnquiryForm.js", "components/ProposalWizard.js"]) assert.ok(existsSync(at(p)) && !seen.has(p), `${p}: kept, not used`);
  for (const [path, first] of [["/contact", "/enquiry?source=direct"], ["/request-proposal", "/enquiry?type=corporate&source=direct"]]) {
    const out = html(load(`app${path}/page.js`).default(), path), panel = render(load("components/public/EnquiryChoice.js").default, path, { corporateFirst: path !== "/contact" });
    assert.doesNotMatch(out, /<(form|input|textarea|select)\b/, path); assert.equal(hrefs(panel)[0], first, path); assert.equal(hrefs(panel).length, 2);
  }
  assert.doesNotMatch(read("components/public/EnquiryChoice.js"), /"use client"|onClick|fetch\(/);
  // GO D-3: neither page says that a form is on it.
  for (const p of ["app/contact/page.js", "app/request-proposal/page.js"]) assert.doesNotMatch(code(p), /Enquiry Form<|[Cc]omplete the form|form below/, p);
});
check("K-23: the compact header keeps the EN/BM links; #418: the homepages pass their content through W27Stream", () => {
  const css = read("components/w27/w27.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.hdr\.isStuck \.util > :not\(\.lang\) \{ display: none; \}/); assert.doesNotMatch(css, /\.isStuck \.util \{[^}]*display: none|\.lang[^{},)]*\{[^}]*display: none/);
  for (const p of ["app/page.js", "app/ms/page.js"]) assert.match(code(p), /<div className=\{`\$\{s\.w27\} \$\{w27Body\.variable\}`\}(?: lang="ms")?><W27Stream>[\s\S]*<\/W27Stream><\/div>/, p);
  assert.equal(render(load("components/w27/W27Stream.js").default, "/", { children: "TEXT" }).includes("TEXT"), true);
});
check("course photographs, current files: the seven approved courses and no other; descriptions make no safety or certification claim", () => {
  const { COURSE_PHOTOS, coursePhoto } = load("lib/course-photos.js"), slugs = load("data/courseCatalog.js").courseCatalog.map((c: { slug: string }) => c.slug);
  const photo = (id: string) => `/images/w27/card-${id}-960.webp`;
  const map: Record<string, string> = { "basic-scaffolder-level-1": "T095", "intermediate-scaffolder-level-2": "T095", "advanced-scaffolder-level-3": "T095", "scaffolding-inspector-basic": "T234", "scaffolding-inspector-intermediate": "T234", "scaffolding-inspector-advanced": "T234", "working-at-height": "T495" };
  assert.deepEqual(Object.fromEntries(Object.entries(COURSE_PHOTOS).map(([slug, p]: [string, any]) => [slug, p.src])), Object.fromEntries(Object.entries(map).map(([slug, id]) => [slug, photo(id)])));
  for (const slug of slugs) assert.equal(coursePhoto(slug)?.src ?? null, slug in map ? photo(map[slug]) : null, slug);
  for (const slug of Object.keys(map)) assert.ok(slugs.includes(slug), slug);
  for (const p of Object.values(COURSE_PHOTOS) as { alt: string; src: string }[]) {
    assert.ok(p.alt.length > 40 && existsSync(at(`public${p.src}`)), p.alt);
    assert.doesNotMatch(p.alt, /\b(DOSH|JKKP|CIDB|NIOSH|MOF)\b|HRD ?Corp|accredit|approved|certified|secured|anchored|guarantee|Jitra/i);
    assert.doesNotMatch(p.alt, /AI-generated|MSA|STANLEY|\bCE\b/, p.alt); // the historical rule of ft1a-course-page-contract.mts, on the current text
  }
});

// ---- whole public pages from the current files, with the Privacy Notice published and not published ----------------
const slugsOf = (file: string, name: string) => load(file)[name].map((x: { slug: string }) => x.slug) as string[];
const EVERY: [string, string, object?, object?][] = [["/", "app/page.js"], ...["about", "calendar", "contact", "corporate-training", "enquiry", "faq", "gallery", "industries", "insights", "ms", "ms/calendar", "ms/enquiry", "ms/training", "request-proposal", "request-proposal/success", "resources", "search", "services", "services/scaffolding", "stories", "training", "training/scaffolding-competency"].map((p) => [`/${p}`, `app/${p}/page.js`] as [string, string]),
  ["/verify", "app/verify/page.tsx"], ["/privacy", "app/privacy/[[...lang]]/page.js"], ["/privacy/ms", "app/privacy/[[...lang]]/page.js", { lang: ["ms"] }], ["/tiada", "app/not-found.js"],
  ...[...slugsOf("data/courseCatalog.js", "courseCatalog"), ...topics2].map((slug) => [`/training/${slug}`, "app/training/[slug]/page.js", { slug }] as [string, string, object]),
  ...slugsOf("data/industries.js", "industries").map((slug) => [`/industries/${slug}`, "app/industries/[slug]/page.js", { slug }] as [string, string, object]),
  ...slugsOf("data/insights.js", "insights").map((slug) => [`/insights/${slug}`, "app/insights/[slug]/page.js", { slug }] as [string, string, object])];
type Page = { path: string; out: string; whole: string; links: string[] };
// The route segments that the root layout reads (HtmlLang).
const tree = (path: string) => ["", { children: path.split("/").filter(Boolean).reduceRight((children: object, segment) => [segment, { children }] as any, ["__PAGE__", {}] as any) }];
async function pages(published: boolean, schedules: object[] | null = [], only = EVERY, over: object = {}, previousHome = false) { // over: EMPTY for nothing approved. schedules null (GO D-4A): the lists of the site itself, unchanged
  const loadIn = loader({ ...over,
    "lib/privacy-publication.js": { ...load("lib/privacy-publication.js"), privacyPublished: published },
    "next/headers": { headers: async () => new Map(), cookies: async () => ({ get() {}, getAll: () => [] }) }, "next/server": { connection: async () => {} }, // GO D-4: the calendar pages wait for the request
    ...(schedules && { "components/w27/calendar/schedules.js": { getPublishedSchedulesWithState: async () => ({ schedules, error: false }), getUpcomingSchedules: async () => schedules } }), // GO D-3: where the pages get their lists
  }, previousHome);
  const list: Page[] = [];
  for (const [path, file, params = {}, query = {}] of only) {
    let element;
    // A page with dynamicParams = false exists only for the addresses it lists: any other one is a 404 from the router.
    const module = loadIn(file), set = (o: object) => JSON.stringify(Object.entries(o).filter(([, v]) => v?.length));
    if (module.dynamicParams === false && !(await module.generateStaticParams()).some((x: object) => set(x) === set(params))) continue;
    try { element = await module.default({ params: Promise.resolve(params), searchParams: Promise.resolve(query) }); }
    catch (error) { if (/NEXT_(NOT_FOUND|HTTP_ERROR_FALLBACK;404)/.test(String((error as { digest?: string }).digest))) continue; throw error; }
    const out = html(element, path, new URLSearchParams(query as Record<string, string>).toString());
    const whole = html(createElement(LayoutRouterContext.Provider, { value: { parentTree: tree(path) } }, createElement(loadIn("app/layout.js").default, null, element)), path);
    list.push({ path, out, whole, links: hrefs(out) });
  }
  return list;
}
// GO D-4A (Astra D4A-01), named change: every page is made four times, with nothing approved (as before P1-113) and with the approved schedule, each with and
// without a published Privacy Notice. both() runs a check, its words unchanged, on each state in turn; INFO names the state that failed.
const STATES: [string, Page[], Page[]][] = [["nothing approved", await pages(true, [], EVERY, EMPTY), await pages(false, [], EVERY, EMPTY)], ["the approved schedule", await pages(true, null), await pages(false, null)]];
const oldHomeLinks: string[][] = [];
for (const empty of [true, false]) for (const published of [true, false]) {
  const [oldHome] = await pages(published, empty ? [] : null, EVERY.filter(([p]) => p === "/"), empty ? EMPTY : {}, true);
  oldHomeLinks.push(oldHome.links);
}
const [[, withEmpty], [, withNotice, withoutNotice]] = STATES, ALL = STATES.flatMap(([, a, b]) => [...a, ...b]);
const both = (name: string, run: (withNotice: Page[], withoutNotice: Page[]) => void) => check(name, () => { for (const [state, a, b] of STATES) try { run(a, b); } catch (error) { console.log(`INFO ${name}: ${state}`); throw error; } });
const each = (list: Page[], test: (p: Page) => void) => { for (const p of list) test(p); };
const outside = (out: string) => out.replace(/<main\b[\s\S]*<\/main>/, "<main></main>");
both(`pages: all ${EVERY.length} public pages render; without a Privacy Notice only the notice itself is missing`, (withNotice, withoutNotice) => {
  assert.deepEqual(STATES.flatMap(([, on, off]) => [on, off].map(list => list.find(x => x.path === "/")!.links)), oldHomeLinks, "O-3: all rendered English homepage links in four states");
  assert.deepEqual([EVERY.length, new Set(EVERY.map(x => x[0])).size, withNotice.length, withoutNotice.length], [51, 51, 51, 49]);
  assert.deepEqual(slugsOf("data/courseCatalog.js", "courseCatalog"), courses8);
  for (const list of [withNotice, withoutNotice]) for (const slug of topics2) {
    const hits = list.filter(x => x.path === "/training/" + slug);
    assert.equal(hits.length, 1);
    assert.doesNotMatch(hits[0].out.match(/<main\b[\s\S]*?<\/main>/)![0], /course-sessions|\/registration\/|application\/ld\+json|toyyibpay/i);
  }
  assert.deepEqual(EVERY.map(([p]) => p).filter((p) => !withoutNotice.some((x) => x.path === p)), ["/privacy", "/privacy/ms"]);
});
both("pages: one header before one <main>, one footer after it, one H1 in it, every image with an alt attribute, and a skip link to <main>", (withNotice, withoutNotice) => {
  each([...withNotice, ...withoutNotice], ({ path, out }) => {
    const count = (re: RegExp, s = out) => (s.match(re) ?? []).length;
    assert.deepEqual([count(/<main\b/g), count(/<header\b/g, outside(out)), count(/<footer\b/g, outside(out)), count(/<h1\b/g)], [1, 1, 1, 1], `${path}: main, header, footer, H1`);
    assert.match(outside(out), /<header\b[\s\S]*<main><\/main>[\s\S]*<footer\b/, `${path}: order`);
    assert.match(out.match(/<main\b[\s\S]*<\/main>/)![0], /<h1\b/, `${path}: H1 in <main>`);
    assert.deepEqual([...out.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((tag) => !/\salt="/.test(tag)), [], `${path}: alt`);
    assert.deepEqual([...out.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]).filter((id, i, all) => all.indexOf(id) !== i), [], `${path}: repeated id`);
  });
  assert.match(render(load("components/SkipLink.js").default, "/about"), /href="#main-content"[^>]*>Skip to main content</);
  assert.match(render(load("components/SkipLink.js").default, "/ms"), /lang="ms">Langkau ke kandungan utama</);
});
both("pages inside the real root layout: language, skip link first, the page in #main-content, the contact bar on exactly the pages that had it, no repeated id", (withNotice, withoutNotice) => {
  const noBar = ["/", "/enquiry", "/ms", "/ms/calendar", "/ms/enquiry", "/ms/training", "/verify"];
  each([...withNotice, ...withoutNotice], ({ path, out, whole }) => {
    assert.match(whole, new RegExp(`^<html lang="${/^\/ms(\/|$)/.test(path) || path === "/privacy/ms" ? "ms" : "en"}"`), path);
    const body = whole.slice(whole.indexOf("<body>") + 6);
    assert.match(body, /^<a href="#main-content" class="skip-link"/, `${path}: skip link first`);
    // React numbers its generated ids by place in the tree and moves <link> elements to <head>; apart from those the page must be the same.
    const same = (o: string) => o.replace(/:R\w*:/g, ":R:").replace(/<link [^>]*>/g, ""), [inside, bar] = [same(`<div id="main-content">${out}</div>`), same(body)];
    assert.ok(bar.includes(inside), `${path}: the page is inside #main-content`);
    assert.equal(bar.slice(bar.indexOf(inside) + inside.length).split('<aside class="sticky-cta is-hidden"').length - 1, noBar.includes(path) ? 0 : 1, `${path}: contact bar`);
    assert.deepEqual([...whole.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]).filter((id, i, all) => all.indexOf(id) !== i), [], `${path}: repeated id`);
  });
});
both("header and menu, current file: logo with a name, modal dialog, focus moves in, stays in, returns; Escape closes; no inline script", (withNotice, withoutNotice) => {
  const header = read("components/w27/W27Header.js");
  for (const re of [/role="dialog" aria-modal="true" aria-label="Site menu"/, /aria-expanded=\{open\} aria-controls="w27-menu"/, /if \(event\.key === "Escape"\) \{ setOpen\(false\); return; \}/, /event\.shiftKey && document\.activeElement === first/,
    /if \(open\) closeBtn\.current\?\.focus\(\);\s*else if \(wasOpen\.current\) openBtn\.current\?\.focus\(\);/]) assert.match(header, re);
  each(withNotice, ({ path, out }) => {
    assert.match(out, /<a class="logo" href="\/(?:ms)?"><img src="[^"]+" alt="TERAS UNIVERSAL, [^"]+"/, path);
    assert.match(out, /id="w27-menu" role="dialog" aria-modal="true"/, path);
    assert.doesNotMatch(outside(out), /<script/, path);
  });
});
both("links: every internal link on every page opens an existing page or file, and every #anchor exists there", (withNotice, withoutNotice) => {
  const routes = files("app").filter((p) => /(^app|\/)(page|route)\.(js|tsx?)$/.test(p)).map((p) => new RegExp(`^/${p.replace(/^app\/?/, "").replace(/\/?(page|route)\.\w+$/, "").replace(/\([^)]*\)\/?/g, "").replace(/\/?\[\[\.\.\.\w+\]\]/g, "(?:/.+)?").replace(/\[\w+\]/g, "[^/]+")}$`));
  const byPath = new Map(withNotice.map((p) => [p.path, p]));
  const moved = read("components/w27/W27LegacyAnchors.js"); // old homepage anchors that "/" itself sends on
  each(withNotice, ({ path, whole }) => {
    for (const href of new Set(hrefs(whole).filter((h) => /^[/#]/.test(h) && !h.startsWith("//")))) {
      const url = new URL(href, `https://x.invalid${path}`);
      if (path !== "/tiada" || url.pathname !== path) assert.ok(routes.some((re) => re.test(url.pathname)) || existsSync(at(`public${url.pathname}`)), `${path} -> ${href}`);
      const target = byPath.get(url.pathname);
      if (/^\/(training|industries|insights)\//.test(url.pathname)) assert.ok(target, `${path} -> ${href}: no such course, industry or article`);
      if (url.hash) assert.ok(target, `${path} -> ${href}: a place on a page that is not checked here`);
      if (url.hash) assert.ok(target!.whole.includes(`id="${url.hash.slice(1)}"`) || (url.pathname === "/" && new RegExp(`^  ${url.hash.slice(1)}: "`, "m").test(moved)), `${path} -> ${href}: no such place`);
    }
  });
});
both("footer: the same address, telephone and email in both languages; the Privacy Notice link only while the notice is published", (withNotice, withoutNotice) => {
  const footer = (p: Page) => outside(p.out).match(/<footer\b[\s\S]*<\/footer>/)![0];
  each(withNotice, (p) => { const links = hrefs(footer(p)); assert.ok(links.includes("tel:+60195193834") && links.includes("mailto:admin@terasuniversal.com.my"), p.path); assert.ok(links.some((h) => /^\/privacy(\/ms)?$/.test(h)), `${p.path}: notice`); });
  each(withoutNotice, (p) => assert.ok(!hrefs(footer(p)).some((h) => h.startsWith("/privacy")), `${p.path}: no notice, no link`));
  assert.ok(hrefs(footer(withNotice.find((p) => p.path === "/ms")!)).includes("/privacy/ms"));
});
both("WhatsApp: every link goes through the one component that obeys the Privacy Notice; without a notice no public page has one", (withNotice, withoutNotice) => {
  const sources = files("app", "components").filter((p) => /\.(js|tsx?)$/.test(p) && !/^(app\/(admin|api)|components\/admin)\//.test(p) && p !== "components/public/WhatsAppLink.js");
  // An <a> written directly, with WhatsApp anywhere in its attributes.
  const raw = (p: string) => [...code(p).matchAll(/<a\s(?:[^>{]|\{(?:[^{}]|\{[^{}]*\})*\})*>/g)].map((m) => m[0]).filter((tag) => /wa\.me|whats ?app|supportHref/i.test(tag));
  // The one exception: the previous homepage, kept unedited for rollback and imported by nothing (w27-legacy-unreferenced-contract.mts).
  assert.deepEqual(sources.filter((p) => raw(p).length), ["components/home/HomeContact.js"]);
  assert.deepEqual(SOURCES.filter((p) => importsOf(p).some((spec) => /HomeContact$/.test(spec))), []);
  each(withoutNotice, ({ path, out }) => assert.doesNotMatch(out, /wa\.me|api\.whatsapp|"whatsapp:/i, path));
  assert.ok(withNotice.every(({ out }) => /href="https:\/\/wa\.me\/60195193834/.test(out)), "with the notice every page has its WhatsApp link");
  each(withNotice, ({ path, links }) => { for (const h of links.filter((x) => /wa\.me/.test(x))) assert.match(h, /^https:\/\/wa\.me\/60195193834(\?text=|$)/, path); });
});
both("KV-5, rendered: no page links to the old enquiry forms except the language switch of those pages themselves; the other places are named", (withNotice, withoutNotice) => {
  each(withNotice, ({ path, links }) => assert.deepEqual([...new Set(links.filter((h) => LEGACY.test(h)))], LEGACY.test(path) ? [path] : [], path));
  assert.match(renderToStaticMarkup(createElement(load("app/calendar/loading.js").default)), /<noscript>.*href="\/contact".*<\/noscript>/, "visitors without JavaScript");
  assert.match(read("app/program-tajaan-ypm/route.js"), /<a href="\/contact">/, "the 410 page of the retired programme (D1 Sponsorship file, unchanged)");
  const map = read("app/sitemap.js"); for (const p of ["contact", "request-proposal"]) assert.match(map, new RegExp(`"/${p}"`), "the sitemap lists both pages while they are public");
});
// Each industry as its own page and the two forms must show it, written by hand.
const INDUSTRY_NAMES: Record<string, [string, string]> = { "oil-gas": ["Oil & Gas", "Minyak dan gas"], construction: ["Construction", "Pembinaan"], petrochemical: ["Petrochemical", "Petrokimia"], "power-utilities": ["Power & Utilities", "Tenaga dan utiliti"],
  manufacturing: ["Manufacturing", "Pembuatan"], "marine-offshore": ["Marine & Offshore", "Marin dan luar pesisir"], "heavy-industry": ["Heavy Industry", "Industri berat"], "government-glc": ["Government & GLC", "Kerajaan dan GLC"] };
const INDUSTRIES = Object.keys(INDUSTRY_NAMES);
check("enquiry context: each page sends the form exactly the type, course, industry and source written here, and the form keeps them when it opens and when the language changes", () => {
  const { enquirySearch, enquiryPrefill } = load("components/w27/enquiry/enquiry.js"), { courseCatalog } = load("data/courseCatalog.js");
  assert.match(code("components/w27/enquiry/EnquiryView.js"), /const searchFor = \(chosen\) => enquirySearch\(\{ \.\.\.chosen, source, industry \}, form\.courses, form\.sessions\);\n  const search = searchFor\(selection\);/, "the address and both language links are built from the same choices");
  // Written out by hand: what each page's own content must send to the form. The header and footer are checked with KV-4.
  const direct = "type=corporate&source=direct", slugs = courseCatalog.map((c: { slug: string }) => c.slug) as string[];
  const expected: Record<string, string[]> = { ...Object.fromEntries(topics2.map(s => ["/training/" + s, [direct]])), "/": ["source=direct", direct], "/ms": ["source=direct", direct], "/ms/training": ["source=direct", direct, ...slugs.map((c) => `course=${c}&source=course-enquire`)],
    "/training": [direct, "type=corporate&source=training-hero", "type=corporate&source=training-catalogue", "type=corporate&source=training-corporate"], "/corporate-training": ["type=corporate&source=corporate-training"], "/industries": ["type=corporate&source=industries-hub"],
    "/about": ["", direct], "/resources": ["", direct], "/ms/calendar": [""], "/tiada": [""], // "" is a plain link to the form
    "/contact": ["source=direct", direct], "/request-proposal": ["source=direct", direct], // GO D-2 (K-27): the panel that took the place of the two older forms
    "/calendar": ["source=direct", direct], // GO D-3 (K-35), named change: the empty calendar asks about a date; it opened the company form
    ...Object.fromEntries(["/faq", "/insights", "/insights/training-needs-analysis", "/search", "/services", "/services/scaffolding", "/stories", "/training/scaffolding-competency"].map((p) => [p, [direct]])), ...Object.fromEntries(slugs.map((c) => [`/training/${c}`, [`course=${c}&source=course-enquire`, `type=corporate&course=${c}&source=course-enquire`]])),
    ...Object.fromEntries(INDUSTRIES.map((i) => [`/industries/${i}`, [`type=corporate&industry=${i}&source=industry-page`]])) };
  const queries = (p: Page) => [...new Set(hrefs(p.out.match(/<main\b[\s\S]*<\/main>/)![0]).filter((h) => /^(\/ms)?\/enquiry(\?|$)/.test(h)).map((h) => h.replace(/^(\/ms)?\/enquiry\??/, "")))];
  const plain = (list: Page[]) => list.filter((p) => !p.links.some((h) => h.includes("session=")) && !/\/calendar$/.test(p.path)); // GO D-4A: the approved schedule changes nothing on a page without sessions
  each([...withEmpty, ...plain(withNotice)], (p) => assert.deepEqual(queries(p).sort(), [...(expected[p.path] ?? [])].sort(), p.path));
  // Several buttons on a page can lead to the same address. How many is written here too, so that losing one of them is seen.
  const repeated: Record<string, Record<string, number>> = { "/about": { "": 2 }, "/ms/training": { [direct]: 2, "source=direct": 2 }, "/corporate-training": { "type=corporate&source=corporate-training": 2 }, "/industries": { "type=corporate&source=industries-hub": 2 },
    "/": { [direct]: 2, "source=direct": 2 }, "/ms": { [direct]: 2, "source=direct": 2 }, // GO D-3 (K-35), named change: "Ask about a date" where the dates would be
    ...Object.fromEntries(["/resources", "/search", "/stories", "/insights/training-needs-analysis"].map((p) => [p, { [direct]: 2 }])), "/contact": { [direct]: 3 }, "/request-proposal": { [direct]: 1 }, "/services": { [direct]: 6 }, "/services/scaffolding": { [direct]: 3 },
    ...Object.fromEntries(INDUSTRIES.map((i) => [`/industries/${i}`, { [`type=corporate&industry=${i}&source=industry-page`]: 2 }])) };
  each([...withEmpty, ...plain(withNotice)], (p) => { const all = hrefs(p.out.match(/<main\b[\s\S]*<\/main>/)![0]).filter((h) => /^(\/ms)?\/enquiry(\?|$)/.test(h)).map((h) => h.replace(/^(\/ms)?\/enquiry\??/, ""));
    for (const query of new Set(all)) assert.equal(all.filter((x) => x === query).length, repeated[p.path]?.[query] ?? 1, `${p.path}: number of links to "${query}"`); });
  // Opening the form (also with Back or a reload: the address is the same) and changing the language keep every one of them.
  const kept = (query: string, sessions: object[] = []) => new URLSearchParams(enquirySearch(Object.fromEntries(new URLSearchParams(query)), courseCatalog, sessions));
  const sorted = (query: string | URLSearchParams) => [...new URLSearchParams(query)].sort();
  for (const [path, list] of Object.entries(expected)) for (const query of list) assert.deepEqual(sorted(kept(query)), sorted(query), `${path}: ${query}`);
  each(withEmpty, ({ path, whole }) => { for (const h of hrefs(whole).filter((x) => /^(\/ms)?\/enquiry\?/.test(x))) assert.deepEqual(sorted(kept(h.split("?")[1])), sorted(h.split("?")[1]), `${path}: ${h}`); });
  const listed = load("components/w27/calendar/source.js").getYearCalendar({}).sessions.map((r: any) => ({ course: r.slug, start_date: r.start })); // GO D-4: the same for the approved sessions, which the form lists
  each(withNotice, ({ path, whole }) => { for (const h of hrefs(whole).filter((x) => /^(\/ms)?\/enquiry\?/.test(x))) assert.deepEqual(sorted(kept(h.split("?")[1], listed)), sorted(h.split("?")[1]), `${path}: ${h}`); });
  const dated = "course=working-at-height&session=2027-03-02&source=course-schedule", rows = [{ course: "working-at-height", start_date: "2027-03-02" }];
  assert.deepEqual(sorted(kept(dated, rows)), sorted(dated), "a listed date stays"); assert.equal(kept(dated).get("session"), null, "a date that is not listed is dropped");
  assert.equal(enquiryPrefill({ industry: "oil-gas" }, courseCatalog, []).industry, undefined, "an industry belongs to the company form");
  for (const bad of ["ujian@example.com", "Oil-Gas", ["oil-gas"], "../x"]) assert.equal(enquirySearch({ type: "corporate", industry: bad, source: bad, name: "UJIAN", phone: "0123" }, courseCatalog, []), "?type=corporate", String(bad));
});
type Sector = {slug: string; name: string; enquiryOnly?: boolean; relevantCourseSlugs: string[]; clients: string[]};
const onlyTopics = ["government-glc", "heavy-industry", "power-utilities"];
const sectorPins: Record<string, [string[], number, string]> = {"oil-gas":[["basic-scaffolder-level-1","intermediate-scaffolder-level-2","advanced-scaffolder-level-3","working-at-height","confined-space-safety"],6,"24f747faccaa0b315dbbfea082f6e21a5156b07a410011a97f9cde89c484e891"],"construction":[["basic-scaffolder-level-1","intermediate-scaffolder-level-2","advanced-scaffolder-level-3","scaffolding-inspector-basic","scaffolding-inspector-intermediate","scaffolding-inspector-advanced","working-at-height"],12,"2d7fe6934b08fa7623267630188bd07870481f197e78f5b1f28f5c245ac213fb"],"petrochemical":[["basic-scaffolder-level-1","intermediate-scaffolder-level-2","confined-space-safety","working-at-height"],0,"4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"],"power-utilities":[[],0,"4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"],"manufacturing":[["working-at-height","confined-space-safety","basic-scaffolder-level-1"],12,"5f3381a469c42f741bf65c65869d07d23f4a1d3149d0afa42332cbff1e7f9368"],"marine-offshore":[["basic-scaffolder-level-1","working-at-height","confined-space-safety"],0,"4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"],"heavy-industry":[[],0,"4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"],"government-glc":[[],0,"4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"]};
const verifySectors = (rows: Sector[]) => {
  assert.deepEqual(rows.map(r => r.slug).sort(), [...INDUSTRIES].sort());
  assert.deepEqual(rows.filter(r => r.enquiryOnly === true).map(r => r.slug).sort(), onlyTopics);
  for (const r of rows) {
    const [courses, total, digest] = sectorPins[r.slug];
    assert.equal(r.name, INDUSTRY_NAMES[r.slug][0]);
    assert.equal(r.enquiryOnly, onlyTopics.includes(r.slug) ? true : undefined);
    assert.deepEqual(r.relevantCourseSlugs, courses);
    assert.equal(r.clients.length, total);
    assert.equal(createHash("sha256").update(JSON.stringify(r.clients)).digest("hex"), digest);
    if (r.enquiryOnly) assert.deepEqual([r.relevantCourseSlugs, r.clients], [[], []]);
    else assert.ok(courses.length > 0 && courses.every(c => courses8.includes(c)));
  }
};
const sectorOutput = (r: Sector, body: string) => {
  const { parse } = require("next/dist/compiled/node-html-parser");
  const doc = parse(body);
  const all = (css: string): any[] => doc.querySelectorAll(css);
  const text = (n: any) => n.text.trim();
  assert.deepEqual(all("h1").map(text), [r.name + (r.enquiryOnly ? " training enquiries" : " Training & Competency Solutions")]);
  assert.equal(all(".training-delivery-section").length, r.enquiryOnly ? 0 : 2);
  assert.equal(all(".industry-programmes-section").length, r.enquiryOnly ? 0 : 1);
  assert.deepEqual(all(".industry-programme-card").map(n => n.getAttribute("href")), r.relevantCourseSlugs.map(c => "/training/" + c));
  assert.equal(all(".industry-clients-section").length, Number(r.clients.length > 0));
  assert.deepEqual(all(".industry-clients-grid span").map(text), r.clients);
  if (r.enquiryOnly) assert.doesNotMatch(body, /Relevant Programmes|Trusted across|Among Organisations|View Programme/);
};
both("industry pages: the button in the opening section and the button at the end each open the company form with the industry of that page", (withNotice, withoutNotice) => {
  for (const list of [withNotice, withoutNotice]) {
    const sectors: Sector[] = load("data/industries.js").industries;
    verifySectors(sectors);
    for (const key of onlyTopics) for (const data of [{enquiryOnly:false}, {clients:["TEST"]}, {relevantCourseSlugs:[courses8[0]]}]) {
      assert.throws(() => verifySectors(sectors.map(r => r.slug === key ? {...r, ...data} : r)));
    }
    const shown = list.filter((p) => p.path.startsWith("/industries/"));
    assert.deepEqual(shown.map((p) => p.path.slice(12)).sort(), [...INDUSTRIES].sort());
    for (const { path, out } of shown) {
      const main = out.match(/<main\b[\s\S]*<\/main>/)![0], slug = path.slice(12), target = `/enquiry?type=corporate&industry=${slug}&source=industry-page`;
      // Exactly the content of one section, up to its own closing tag. Neither section has another one inside it.
      const section = (name: string) => { const all = [...main.matchAll(new RegExp(`<section class="${name}"[^>]*>([\\s\\S]*?)</section>`, "g"))]; assert.equal(all.length, 1, `${path}: one section ${name}`); assert.doesNotMatch(all[0][1], /<section\b/, path); return all[0]; };
      const links = (part: string) => [...part.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], m[2]].map((x) => x.replace(/&amp;/g, "&"))).filter(([h]) => h.startsWith("/enquiry"));
      const r = sectors.find(row => row.slug === slug)!;
      sectorOutput(r, main);
      assert.throws(() => sectorOutput(r, main.replace("<h1>", "<h1>TEST ")));
      assert.throws(() => sectorOutput(r, main + '<section class="industry-programmes-section"></section>'));
      const opening = section("industry-hero"), end = section("corporateCta");
      assert.deepEqual(links(opening[1]), [[target, onlyTopics.includes(slug) ? "Discuss your requirements" : `Request ${INDUSTRY_NAMES[slug][0]} Training`]], `${path}: opening button`);
      assert.deepEqual(links(end[1]), [[target, "Request Corporate Training"]], `${path}: closing button`);
      assert.ok(end.index! > opening.index! && !main.slice(end.index! + end[0].length).includes("<section"), `${path}: the second one closes the page`);
      assert.equal(links(main).length, 2, `${path}: no such button anywhere else`);
    }
  }
});
const industryForms = await pages(true, [], INDUSTRIES.flatMap((industry) => ["", "ms/"].map((l) => [`/${l}enquiry`, `app/${l}enquiry/page.js`, {}, { type: "corporate", industry, source: "industry-page" }] as [string, string, object, object])));
check("industry forms: opened from an industry page, the company form names that industry in the training area, in both languages", () => {
  assert.equal(industryForms.length, 16);
  industryForms.forEach(({ path, out }, n) => {
    const slug = INDUSTRIES[n >> 1], fields = [...out.matchAll(/<input\b[^>]*>/g)].map((m) => m[0]);
    assert.deepEqual(fields.filter((x) => /id="[^"]*-area"/.test(x)).map((x) => x.match(/ value="([^"]*)"/)?.[1].replace(/&amp;/g, "&")), [INDUSTRY_NAMES[slug][n % 2]], `${path} ${slug}: training area`);
    assert.deepEqual(fields.filter((x) => /type="radio"/.test(x) && / checked=""/.test(x)).map((x) => x.match(/ value="([^"]*)"/)?.[1]), ["corporate"], `${path} ${slug}: company form`);
  });
});
check("enquiry context: the industry reaches the email and WhatsApp drafts in both languages, with or without a course; the source stays in the address only", () => {
  const { prepareEnquiry } = load("components/w27/enquiry/enquiry.js"), { courseCatalog } = load("data/courseCatalog.js"), { findIndustry } = load("data/industries.js");
  const title = courseCatalog.find((c: { slug: string }) => c.slug === "working-at-height").title;
  const base = { name: "UJIAN", company: "SYARIKAT UJIAN", phone: "0123456789", email: "ujian@example.com", timeframe: "UJIAN", participants: "2-10", location: "teras" };
  for (const [file, name, label, area] of [["content/en/enquiry.js", "enquiryEn", "Industry", "Course or area"], ["content/ms/enquiry.js", "enquiryMs", "Industri", "Kursus atau bidang"]]) {
    const module = load(file) as Record<string, any>, copy = module[name] ?? Object.values(module).find((v: any) => v?.assist), industry = copy.industries?.["oil-gas"] ?? findIndustry("oil-gas").name;
    const drafts = (draft: object, type = "corporate") => { const r = prepareEnquiry({ draft: { ...base, ...draft }, type, courses: courseCatalog, copy, privacyAvailable: true, industry }); assert.deepEqual(r.errors, {}); return [new URL(r.href).searchParams.get("text")!, r.email.text.replace(/\r/g, "")]; };
    for (const text of drafts({ area: industry })) { assert.ok(text.includes(`\n${area}: ${industry}\n`)); assert.ok(!text.includes(`\n${label}: `), "not twice"); }
    for (const text of drafts({ area: industry, course: "working-at-height" })) assert.ok(text.includes(`\n${area}: ${title}\n${label}: ${industry}\n`), text);
    for (const text of drafts({ area: "BIDANG LAIN", course: "working-at-height" })) assert.ok(!text.includes(`\n${label}: `), "the visitor had changed it");
    for (const text of drafts({ area: industry, course: "working-at-height" }, "individual")) assert.ok(!text.includes(industry), "an individual enquiry has no industry");
    for (const text of drafts({ area: industry, source: "industry-page" })) assert.doesNotMatch(text, /industry-page/);
  }
  assert.match(code("components/w27/enquiry/EnquiryForm.js"), /prepareEnquiry\(\{ draft, type, courses, sessions, copy, privacyAvailable, industry: initialValues\.area \}\)/);
  assert.match(code("components/w27/enquiry/EnquiryPage.js"), /const area = industry && \(copy\.industries\?\.\[industry\] \?\? findIndustry\(industry\)\.name\);[\s\S]*initialValues=\{\{ course, session, area \}\}/);
});
check("eBook page (HOLD, answers 404): its contact link opens the new form", () => {
  assert.match(code("app/ebook/[[...ebook]]/page.js"), /<a href="\/enquiry">Contact TERAS<\/a>/);
  assert.equal(code("app/ebook/[[...ebook]]/page.js").match(/enquiry/g)!.length, 1);
});
await checkAsync("session links: the header of the calendar and of a course with sessions points at the list on that page; no page invites online registration while it is off", async () => {
  const slug = "working-at-height", day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const { courseCatalog } = load("data/courseCatalog.js");
  const session = { id: "UJIAN-1", title: courseCatalog.find((c: { slug: string }) => c.slug === slug).title, slug, course_id: courseCatalog.find((c: { slug: string }) => c.slug === slug).crmCourseId, start_date: day(30), end_date: day(31), venue: "UJIAN", delivery_mode: "public", status: "open", registration_available: false };
  const header = (p: Page) => hrefs(outside(p.out).split("<main>")[0]);
  const calendar = withEmpty.find((p) => p.path === "/calendar")!;
  assert.equal(header(calendar).filter((h) => h === "#calendar-sessions").length, 2, "top line and menu");
  assert.ok(calendar.out.includes('id="calendar-sessions"'));
  for (const p of [...withEmpty, ...withNotice].filter((x) => !["/calendar", "/verify"].includes(x.path) && !x.path.startsWith("/training/"))) assert.ok(header(p).includes("/calendar"), `${p.path}: the menu opens the training calendar`);
  for (const over of [EMPTY, {}]) { // GO D-4A: with nothing approved, as before, and with the approved schedule
  const [course] = await pages(true, [session], EVERY.filter(([p]) => p === `/training/${slug}`), over);
  assert.equal(header(course).filter((h) => h === "#course-sessions").length, 2);
  assert.ok(course.out.includes('id="course-sessions"'), "the list is on the page");
  const date = session.start_date, dated = (p: Page) => p.links.filter((h) => h.includes("session="));
  assert.deepEqual([...new Set(dated(course))], [`/enquiry?course=${slug}&session=${date}&source=course-schedule`]);
  for (const p of await pages(true, [session], EVERY.filter(([p]) => ["/", "/ms", "/calendar"].includes(p)), EMPTY)) assert.deepEqual([...new Set(dated(p))], [`${p.path === "/ms" ? "/ms" : ""}/enquiry?course=${slug}&session=${date}&source=calendar`], p.path);
  each([...ALL, course], ({ path, links, out }) => { assert.ok(!links.some((h) => /^\/registration\//.test(h)), path); assert.doesNotMatch(out, />\s*(Register Now|Register online|Daftar sekarang)\s*</i, path); });
  }
});
check("GO D-4 (P1-113): both calendar pages link every approved session that has not started to the form, once in the list and once in each month row, and nothing else; the header keeps the calendar link", () => {
  const slug: Record<string, string> = { BSE: "basic-scaffolder-level-1", BSEF: "basic-scaffolder-level-1", ISE: "intermediate-scaffolder-level-2", ASE: "advanced-scaffolder-level-3", BSI: "scaffolding-inspector-basic", ISI: "scaffolding-inspector-intermediate", ASI: "scaffolding-inspector-advanced" };
  const today = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10), rows = JSON.parse(read(FILE)).sessions as { programme: string; start_date: string; end_date: string }[], month = (d: string) => Number(d.slice(5, 7)); // the day in Malaysia
  const open = rows.filter((r) => r.start_date > today && slug[r.programme]).flatMap((r) => Array(2 + month(r.end_date) - month(r.start_date)).fill(`course=${slug[r.programme]}&session=${r.start_date}&source=calendar`)) as string[];
  for (const [path, pre] of [["/calendar", ""], ["/ms/calendar", "/ms"]]) for (const list of [withNotice, withoutNotice]) {
    const page = list.find((p) => p.path === path)!, links = hrefs(page.out.match(/<main\b[\s\S]*<\/main>/)![0]).filter((h) => h.includes("/enquiry"));
    assert.deepEqual(links.filter((h) => h.includes("session=")).sort(), open.map((q) => `${pre}/enquiry?${q}`).sort(), `${path}: the sessions`);
    assert.deepEqual([...new Set(links.filter((h) => !h.includes("session=")))], [], `${path}: other links to the form`);
    assert.ok(hrefs(outside(page.out)).includes(path), `${path}: header`); assert.doesNotMatch(page.out, /X27-\d|P1-113/, `${path}: no internal reference on the page`);
  }
});
// GO D-4A (Astra D4A-04): written by hand, from the names, tracks and months a visitor reads; nothing here comes from the calendar's own model.
const NAMED: Record<string, [string, string | null, string]> = { BSE: ["Basic Scaffolder (Level 1)", "basic-scaffolder-level-1", "erector"], BSEF: ["Basic Scaffolder (Level 1), Foreigner", "basic-scaffolder-level-1", "erector"], ISE: ["Intermediate Scaffolder (Level 2)", "intermediate-scaffolder-level-2", "erector"],
  ASE: ["Advanced Scaffolder (Level 3)", "advanced-scaffolder-level-3", "erector"], BSI: ["Scaffolding Inspector (Basic)", "scaffolding-inspector-basic", "inspector"], ISI: ["Scaffolding Inspector (Intermediate)", "scaffolding-inspector-intermediate", "inspector"], ASI: ["Scaffolding Inspector (Advanced)", "scaffolding-inspector-advanced", "inspector"],
  BSS: ["Scaffolding Supervisor (Basic)", null, "supervisor"], ISS: ["Scaffolding Supervisor (Intermediate)", null, "supervisor"], ASS: ["Scaffolding Supervisor (Advanced)", null, "supervisor"] }; // no course page yet: WhatsApp, or the telephone without a notice
// GO D-5A (D4B-01): the words on the bar itself. A part of fewer than five days has room for the level only.
const label = ([name]: [string, string | null, string], days: number) => { const [, level] = name.match(/\((?:Level )?([^)]+)\)/)!, erector = /^(\w+) Scaffolder/.exec(name)?.[1]; return !erector ? level.slice(0, 3) : days < 5 ? `L${level}` : `${erector} (L${level})${name.endsWith(", Foreigner") ? ", Foreigner" : ""}`; };
const MONTHS = { "/calendar": "January February March April May June July August September October November December".split(" "), "/ms/calendar": "Januari Februari Mac April Mei Jun Julai Ogos September Oktober November Disember".split(" ") };
const APPROVED = (JSON.parse(read(FILE)).sessions as { programme: string; start_date: string; end_date: string }[]).map((r) => { const [a, b] = [r.start_date, r.end_date].map((d) => [Number(d.slice(5, 7)), Number(d.slice(8))]); return { name: NAMED[r.programme], start: r.start_date, a, b, started: r.start_date <= new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10) }; });
check("GO D-4A (D4A-04): each of the 66 approved sessions has one bar on its own days in each month it runs (67 bars) and one row in the list, and each bar and each row has its own right link; the menu names the calendar", () => {
  for (const [path, names] of Object.entries(MONTHS)) for (const [list, notice] of [[withNotice, true], [withoutNotice, false]] as [Page[], boolean][]) {
    const out = list.find((p) => p.path === path)!.out.replace(/&amp;/g, "&"), at = `${path}, notice ${notice}`, year = out.match(/<section class="year"[\s\S]*?<\/section>/)![0], rows = out.slice(out.indexOf('<div class="list">'), out.indexOf("</main>"));
    const dates = ({ a, b }: typeof APPROVED[0]) => a[0] === b[0] ? `${a[1]}–${b[1]} ${names[a[0] - 1]} 2027` : `${a[1]} ${names[a[0] - 1]} – ${b[1]} ${names[b[0] - 1]} 2027`;
    const target = (s: typeof APPROVED[0]) => s.started ? "none" : s.name[1] ? `${path === "/calendar" ? "" : "/ms"}/enquiry?course=${s.name[1]}&session=${s.start}&source=calendar` : notice ? `WhatsApp about ${s.name[0]}, ${dates(s)}` : "tel:+60195193834";
    // A WhatsApp draft is read as what it says: the number, the session and its dates.
    // GO D-5A (D4B-06): the whole message, word for word, and nothing beside it; a draft that adds or contradicts something is not accepted.
    const says = (title: string, when: string) => (path === "/calendar" ? `Hi TERAS, I would like to ask about ${title}, ${when}.` : `Hi TERAS, saya ingin bertanya tentang ${title}, ${when}.`);
    const opens = (tag: string, title: string, when: string) => { const h = tag.match(/ href="([^"]*)"/)?.[1] ?? "none"; if (!/wa\.me/.test(h)) return h; const u = new URL(h), text = u.searchParams.get("text") ?? ""; return u.origin === "https://wa.me" && u.pathname === "/60195193834" && !u.hash && [...u.searchParams.keys()].join() === "text" && text.includes(title) && text.includes(when) && text === says(title, when) ? `WhatsApp about ${title}, ${when}` : h; };
    const months = year.split('<div class="month"').slice(1); assert.deepEqual(months.map((m) => m.match(/<h2[^>]*>([^<]*)</)![1]), names, `${at}: twelve months`); let bars = 0;
    months.forEach((part, i) => {
      const m = i + 1, last = new Date(Date.UTC(2027, m, 0)).getUTCDate(), shown = [...part.matchAll(/<(?:a|span) class="bar (\w+)" style="grid-column:(\d+) \/ (\d+);[^>]*? title="([^"]*)"[^>]*>([^<]*)</g)].map((x) => { const c = x[4].lastIndexOf(", "); return `day ${Number(x[2]) - 1} to ${Number(x[3]) - 2} | ${x[1]} | ${x[5]} | ${x[4]} | ${opens(x[0], x[4].slice(0, c), x[4].slice(c + 2))}`; });
      assert.deepEqual(shown.sort(), APPROVED.filter((s) => s.a[0] <= m && s.b[0] >= m).map((s) => { const from = s.a[0] === m ? s.a[1] : 1, to = s.b[0] === m ? s.b[1] : last; return `day ${from} to ${to} | ${s.name[2]} | ${label(s.name, to - from + 1)} | ${s.name[0]}, ${dates(s)} | ${target(s)}`; }).sort(), `${at}: the bars of ${names[i]}`); bars += shown.length;
    });
    const seen = rows.split('<section aria-labelledby="year-m').slice(1).flatMap((part) => part.split("<li>").slice(1).map((li) => { const [, day, when] = li.match(/<time dateTime="([^"]*)">([^<]*)</)!, title = li.match(/<h3[^>]*>([^<]*)</)![1]; assert.equal((li.match(/<a\b/g) ?? []).length <= 1, true, `${at}: one link in a row`); return `${part.match(/>([^<]*)<\/h2>/)![1]} | ${day} | ${title}, ${when} | ${opens(li.match(/<a\b[^>]*>/)?.[0] ?? "", title, when)}`; }));
    assert.deepEqual(seen.sort(), APPROVED.map((s) => `${names[s.a[0] - 1]} | ${s.start} | ${s.name[0]}, ${dates(s)} | ${target(s)}`).sort(), `${at}: the rows of the list`);
    assert.deepEqual([bars, seen.length], [67, 66], `${at}: bars and rows`);
    for (const nav of ["nav", "mnavList"]) { const all = [...out.matchAll(new RegExp(`<nav class="${nav}"[^>]*>([\\s\\S]*?)</nav>`, "g"))]; assert.equal(all.length, 1, `${at}: one ${nav}`); assert.equal(hrefs(all[0][1]).filter((h) => h === path).length, 1, `${at}: the calendar link in ${nav}`); }
  }
});
check("GO D-4A (D4A-01): with the approved schedule the homepages link the next three sessions that have a course page, each course page its own, and every other link to the form is the one of the empty page", () => {
  const forms = (p: Page) => p.links.filter((h) => /^(\/ms)?\/enquiry(\?|$)/.test(h)).sort(), next = APPROVED.filter((s) => !s.started && s.name[1]).sort((x, y) => x.start.localeCompare(y.start));
  for (const [[, a, b], [, c, d]] of [STATES as [string, Page[], Page[]][]]) for (const [bare, full] of [[a, c], [b, d]]) for (const page of full.filter((p) => !/\/calendar$/.test(p.path))) {
    const { path } = page, home = path === "/" || path === "/ms", mine = home ? next.slice(0, 3) : next.filter((s) => path === `/training/${s.name[1]}`), was = forms(bare.find((p) => p.path === path)!);
    if (home && mine.length) was.splice(was.indexOf(`${path === "/ms" ? "/ms" : ""}/enquiry?source=direct`), 1); // "Ask about a date" stands where the dates would be
    assert.deepEqual(forms(page), [...was, ...mine.map((s) => `${path === "/ms" ? "/ms" : ""}/enquiry?course=${s.name[1]}&session=${s.start}&source=${home ? "calendar" : "course-schedule"}`)].sort(), path);
  }
});
both("GO D-3: /training and /ms/training return the same hreflang set, each naming both pages, on the public host", (withNotice, withoutNotice) => {
  const { CANONICAL_ORIGIN } = load("lib/canonical-origin.js"), set = (path: string) => [...withNotice.find((p) => p.path === path)!.whole.matchAll(/<link rel="alternate" hrefLang="([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]]);
  const wanted = [["en", `${CANONICAL_ORIGIN}/training`], ["ms", `${CANONICAL_ORIGIN}/ms/training`], ["x-default", `${CANONICAL_ORIGIN}/training`]];
  assert.deepEqual(set("/training"), wanted); assert.deepEqual(set("/ms/training"), wanted);
  assert.deepEqual(withNotice.filter((p) => p.path.startsWith("/training/") && set(p.path).length > 0).map((p) => p.path), [], "course pages have no Malay page of their own");
});
both("GO D-5A (D5-01): /calendar and /ms/calendar are open to search engines, each with its own canonical, one hreflang set naming both, and both in the sitemap; a Vercel address stays out of search results", (withNotice, withoutNotice) => {
  const { CANONICAL_ORIGIN } = load("lib/canonical-origin.js"), wanted = [["en", `${CANONICAL_ORIGIN}/calendar`], ["ms", `${CANONICAL_ORIGIN}/ms/calendar`], ["x-default", `${CANONICAL_ORIGIN}/calendar`]];
  for (const list of [withNotice, withoutNotice]) for (const path of ["/calendar", "/ms/calendar"]) assert.deepEqual([...list.find((p) => p.path === path)!.whole.matchAll(/<link rel="alternate" hrefLang="([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]]), wanted, path);
  for (const [path, file] of [["/calendar", "app/calendar/page.js"], ["/ms/calendar", "app/ms/calendar/page.js"]]) { const { metadata } = load(file); assert.deepEqual([metadata.alternates, metadata.robots], [{ canonical: path }, undefined], path); }
  assert.equal(load("app/layout.js").metadata.robots, undefined, "no rule for the whole site to inherit");
  const map = load("app/sitemap.js").default().map((row: { url: string }) => row.url); for (const path of ["/calendar", "/ms/calendar"]) assert.equal(map.filter((url: string) => url === `${CANONICAL_ORIGIN}${path}`).length, 1, `sitemap ${path}`); assert.equal(new Set(map).size, map.length, "no address twice");
  assert.deepEqual(load("app/robots.js").default().rules, [{ userAgent: "*", allow: "/" }]);
  assert.deepEqual(JSON.parse(read("vercel.json")).headers, [{ source: "/(.*)", has: [{ type: "host", value: { suf: ".vercel.app" } }], headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }], "every Preview address");
});
both("KV-4 and D1A-08: every certificate link on a Malay page opens the Malay certificate page", (withNotice, withoutNotice) => {
  each(withNotice.filter((p) => /^\/ms(\/|$)/.test(p.path) || p.path === "/privacy/ms"), ({ path, links }) => { const v = links.filter((h) => h.startsWith("/verify")); assert.ok(v.length >= 2, path); assert.deepEqual(v.filter((h) => h !== "/verify?lang=ms"), [], path); });
  assert.equal(withNotice.find((p) => p.path === "/ms")!.links.filter((h) => h === "/verify?lang=ms").length >= 4, true, "top line, menu, recognition band, footer");
});
both("KV-1: the Malay homepage opens the same destinations as the English one, each in its own language where the page exists", (withNotice, withoutNotice) => {
  const own: Record<string, string> = { "/ms/training": "/training", "/ms/enquiry": "/enquiry", "/ms/calendar": "/calendar", "/verify?lang=ms": "/verify", "/privacy/ms": "/privacy", "/ms": "/" };
  const main = (path: string) => [...new Set(hrefs(withNotice.find((p) => p.path === path)!.out.match(/<main\b[\s\S]*<\/main>/)![0]).filter((h) => h.startsWith("/")).map((h) => h.split("#")[0])
    .map((h) => own[h] ?? h.replace(/^\/ms\/enquiry\?/, "/enquiry?")).map((h) => (h.startsWith("/training") ? "/training" : h)))].sort();
  assert.deepEqual(main("/ms"), main("/"));
});
both("catalogue, current files: one card for every course with its own photograph, also on the course page; the custom training card opens the company form", (withNotice, withoutNotice) => {
  const { COURSE_PHOTOS } = load("lib/course-photos.js"), slugs = slugsOf("data/courseCatalog.js", "courseCatalog");
  const cards = withNotice.find((p) => p.path === "/training")!.out.match(/<li class="card[^"]*">[\s\S]*?<\/li>/g)!;
  const card = (href: string) => { const found = cards.filter((c) => c.includes(`class="cardLink" href="${href}"`)); assert.equal(found.length, 1, href); return found[0]; };
  const photosIn = (part: string) => [...part.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((t) => /card-T\d{3}/.test(t)).map((t) => [t.match(/ alt="([^"]*)"/)![1], `/images/w27/${t.match(/card-T\d{3}-960\.webp/)![0]}`]);
  assert.equal(cards.length, slugs.length + 1);
  for (const slug of slugs) {
    const photo = COURSE_PHOTOS[slug], one = photo ? [[photo.alt, photo.src]] : [];
    assert.deepEqual(photosIn(card(`/training/${slug}`)), one, `card ${slug}`);
    assert.deepEqual(photosIn(withNotice.find((p) => p.path === `/training/${slug}`)!.out), [...one, ...one], `course page ${slug}: phone and desktop`);
  }
  assert.match(card("/enquiry?type=corporate&amp;source=training-catalogue"), /^<li class="card customCard">/, "custom training card");
});
both("KV-4: from either homepage, links lead to every public page; legacy exceptions and the two bookmark-only topics are not linked", (withNotice, withoutNotice) => {
  const byPath = new Map(withNotice.map((p) => [p.path, p]));
  for (const start of ["/", "/ms"]) {
    const seen = new Set([start]), next = [start];
    while (next.length) { const from = next.pop()!; for (const h of byPath.get(from)?.links ?? []) { const url = new URL(h, `https://x.invalid${from}`); if (url.host === "x.invalid" && !seen.has(url.pathname)) { seen.add(url.pathname); next.push(url.pathname); } } }
    const empty = load("data/insights.js").insights.filter((a: { body?: unknown }) => !Array.isArray(a.body)).map((a: { slug: string }) => `/insights/${a.slug}`);
    assert.deepEqual(EVERY.map(([p]) => p).filter((p) => !seen.has(p) && !empty.includes(p)).sort(), ["/contact", "/request-proposal", "/request-proposal/success", "/tiada", "/training/lifting-awareness", "/training/safety-passport"], start);
  }
  assert.ok(withNotice.find((p) => p.path === "/training")!.links.includes("/training/scaffolding-competency"), "/training: scaffolding category page linked (the W27 footers link catalogue courses only)");
});
check("the added files hold no personal data, secret or unreleased media reference", () => {
  for (const p of Object.keys(W27_D1_ADDED).filter((f) => !/^(public|scripts)\//.test(f))) assert.doesNotMatch(code(p), /process\.env\.(?!TERAS_W27)|service_role|eyJ[A-Za-z0-9]|w27-review|\b\d{6}-\d{2}-\d{4}\b/, p);
});

if (failures) { console.error(`${failures} failed`); process.exit(1); }
