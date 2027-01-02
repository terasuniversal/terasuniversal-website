import { d5 } from "./w27-d6-layer.mts";
/**
 * W27 P2-d contract (OWNER GO "W27 P2 LOCAL COMPLETION", B-5 decision 1): the legacy homepage is kept, unedited and
 * unreferenced, so rolling "/" back to it stays one revert.
 *  - every legacy homepage file (components/home/* and content/en/home.js) exists and its LF-normalised content is
 *    byte-for-byte the released main (W27_PIN); nothing is deleted and nothing is edited;
 *  - no page, component, library or content module imports a legacy file, static, dynamic, require or "@/" alias,
 *    except the three named, unedited shared modules below, each from its named importers only;
 *  - undoing W27 (revertW27) restores the legacy app/page.js, and every module that page imports still exists.
 * No wildcard exceptions: the shared list names files and importers exactly. Negative tests:
 * scripts/w27-legacy-unreferenced.test.mts.
 * Run: node --experimental-transform-types scripts/w27-legacy-unreferenced-contract.mts
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { W27_PIN, revertW27 } from "./w27-approved.mts";
import { revertW27D1 } from "./w27-d1-approved.mts"; // W27 D-1 is later: undone first, in the one importer check below only (PremiumHeader.js no longer needs content/en/home.js)

export const W27_LEGACY_FILES: readonly string[] = Object.freeze([
  "components/home/CoreProgrammes.js", "components/home/CourseTable.js", "components/home/DeliveryOptions.js",
  "components/home/HomeContact.js", "components/home/HomeFaq.js", "components/home/HomeHero.js", "components/home/HomeReveal.js",
  "components/home/LegacyAnchors.js", "components/home/Recognition.js", "components/home/UpcomingDates.js",
  "components/home/hero.module.css", "components/home/home.module.css", "components/home/programmes.module.css",
  "components/home/recognitionStatus.js", "components/home/sessions.module.css", "content/en/home.js",
]);

// The only legacy modules W27 may reuse, unedited, and exactly who may import them.
export const W27_LEGACY_SHARED: Readonly<Record<string, readonly string[]>> = Object.freeze({
  // Old "/#faq", "/#newsletter"... links keep working on the W27 homepage.
  "components/home/LegacyAnchors.js": Object.freeze(["app/page.js"]),
  // The one JKKP recognition validity rule (no second copy of the date logic).
  "components/home/recognitionStatus.js": Object.freeze(["app/w27-preview/page.js", "components/w27/credentials.js"]),
  // Released main already shares the header's Register/Upcoming CTA text with every page through PremiumHeader.
  "content/en/home.js": Object.freeze(["components/premium/PremiumHeader.js"]),
});

const SOURCE = /\.(js|jsx|mjs|ts|tsx|mts)$/;
const lf = (s: string) => s.replace(/\r\n/g, "\n");
export const sha256 = (s: string) => createHash("sha256").update(lf(s), "utf8").digest("hex");

/** Every module specifier a source file loads: static import/export-from, side-effect import, import() and require(). */
export function specifiers(source: string): string[] {
  const code = lf(source).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const out: string[] = [];
  for (const re of [/\b(?:import|export)\b[^"'`;]*?\bfrom\s*["'`]([^"'`]+)["'`]/g, /\bimport\s*["'`]([^"'`]+)["'`]/g, /\bimport\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g, /\brequire\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g]) {
    for (const m of code.matchAll(re)) out.push(m[1]);
  }
  return out;
}

/** Resolves a specifier from a repository file to a repository path ("@/" is the tsconfig root alias); null for packages. */
export function resolveSpecifier(from: string, spec: string, exists: (p: string) => boolean): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = spec.slice(2);
  else if (spec.startsWith("./") || spec.startsWith("../")) base = posix.normalize(posix.join(posix.dirname(from), spec));
  else return null;
  for (const candidate of [base, `${base}.js`, `${base}.jsx`, `${base}.ts`, `${base}.tsx`, `${base}/index.js`, `${base}/index.ts`]) {
    if (exists(candidate)) return candidate;
  }
  return posix.extname(base) ? base : `${base}.js`; // a missing module is reported under its .js name
}

/** Files missing or not identical (LF-normalised) to the pinned released main. */
export function legacyContentViolations(current: (p: string) => string | null, pinned: (p: string) => string): string[] {
  const bad: string[] = [];
  for (const path of W27_LEGACY_FILES) {
    const now = current(path);
    if (now === null) bad.push(`${path}: missing`);
    else if (sha256(now) !== sha256(pinned(path))) bad.push(`${path}: changed against ${W27_PIN.slice(0, 8)}`);
  }
  return bad;
}

/** Imports of legacy files from outside components/home that are not an exact named shared import. */
export function legacyImportViolations(sources: ReadonlyMap<string, string>, exists: (p: string) => boolean): string[] {
  const legacy = new Set(W27_LEGACY_FILES);
  const bad: string[] = [];
  for (const [file, text] of sources) {
    if (legacy.has(file)) continue;
    for (const spec of specifiers(text)) {
      const target = resolveSpecifier(file, spec, exists);
      if (!target || !legacy.has(target)) continue;
      if (!(W27_LEGACY_SHARED[target] ?? []).includes(file)) bad.push(`${file} imports ${target}`);
    }
  }
  return bad;
}

/** Modules imported by the legacy homepage that revertW27 restores, and whether each still exists. */
export function legacyRollbackViolations(currentPage: string, exists: (p: string) => boolean): string[] {
  const legacyPage = revertW27("app/page.js", currentPage);
  const targets = specifiers(legacyPage).map((spec) => resolveSpecifier("app/page.js", spec, exists)).filter((p): p is string => p !== null);
  const bad = targets.filter((p) => !exists(p)).map((p) => `${p}: imported by the legacy homepage but missing`);
  for (const p of W27_LEGACY_FILES.filter((f) => /^components\/home\/(HomeHero|CoreProgrammes|UpcomingDates|DeliveryOptions|Recognition|HomeFaq|HomeContact|HomeReveal|LegacyAnchors)\.js$|home\.module\.css$|^content\/en\/home\.js$/.test(f))) {
    if (!targets.includes(p)) bad.push(`${p}: no longer imported by the restored legacy homepage`);
  }
  return bad;
}

// ---- the contract ------------------------------------------------------------------------------------------------
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rootPath = fileURLToPath(new URL("../", import.meta.url));
  const exists = (p: string) => existsSync(posix.join(rootPath, p));
  const current = (p: string) => (exists(p) ? readFileSync(posix.join(rootPath, p), "utf8") : null);
  const pinned = (p: string) => execFileSync("git", ["show", `${W27_PIN}:${p}`], { cwd: rootPath, encoding: "utf8" });
  let failures = 0;
  const check = (name: string, fn: () => void) => {
    try { fn(); console.log(`LULUS ${name}`); } catch (error) { failures += 1; console.log(`GAGAL ${name} -> ${(error as Error).message.split("\n")[0]}`); }
  };
  const must = (list: string[]) => { if (list.length) throw new Error(list.join("; ")); };

  check("legacy: the 16 legacy homepage files exist and are identical to the released main", () => {
    if (W27_LEGACY_FILES.length !== 16 || new Set(W27_LEGACY_FILES).size !== 16) throw new Error("legacy list is not the 16 named files");
    const onMain = execFileSync("git", ["ls-tree", "-r", "--name-only", W27_PIN, "--", "components/home"], { cwd: rootPath, encoding: "utf8" }).trim().split("\n");
    must(onMain.filter((p) => !W27_LEGACY_FILES.includes(p)).map((p) => `${p}: on main but not protected`));
    must(legacyContentViolations(current, pinned));
  });
  check("legacy: no page, component, library or content module imports a legacy file (three named shared modules only)", () => {
    const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "app", "components", "lib", "content", "data"], { cwd: rootPath, encoding: "utf8" })
      .split("\n").filter((p) => SOURCE.test(p) && exists(p));
    must(legacyImportViolations(new Map(files.map((p) => [p, current(p) as string])), exists));
  });
  check("legacy: each shared module is imported by exactly its named importers", () => {
    for (const [target, importers] of Object.entries(W27_LEGACY_SHARED)) {
      for (const file of importers) {
        const text = current(file);
        if (text === null) throw new Error(`${file}: missing`);
        if (!specifiers(revertW27D1(file, file === "app/page.js" ? d5(file, text) : text)).some((spec) => resolveSpecifier(file, spec, exists) === target)) throw new Error(`${file} no longer imports ${target}`);
      }
    }
  });
  check("rollback: undoing W27 restores the legacy homepage and every module it imports still exists", () => {
    must(legacyRollbackViolations(d5("app/page.js", current("app/page.js") as string), exists));
  });
  console.log(failures ? `\n${failures} semakan GAGAL` : "\nSemua semakan LULUS");
  process.exit(failures ? 1 : 0);
}
