import { d5 } from "./w27-d6-layer.mts";
// W27 P2-d: positive and negative tests for scripts/w27-legacy-unreferenced-contract.mts (the legacy homepage stays unedited,
// unreferenced and restorable). Run: node --experimental-transform-types --test scripts/w27-legacy-unreferenced.test.mts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { W27_PIN } from "./w27-approved.mts";
import { W27_LEGACY_FILES, W27_LEGACY_SHARED, legacyContentViolations, legacyImportViolations, legacyRollbackViolations, specifiers } from "./w27-legacy-unreferenced-contract.mts";

const rootPath = fileURLToPath(new URL("../", import.meta.url));
const exists = (p: string) => existsSync(posix.join(rootPath, p));
const read = (p: string) => readFileSync(posix.join(rootPath, p), "utf8");
const pinned = (p: string) => execFileSync("git", ["show", `${W27_PIN}:${p}`], { cwd: rootPath, encoding: "utf8" });
const crlf = (s: string) => s.replace(/\r?\n/g, "\r\n");
const sources = () => new Map(execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "app", "components", "lib", "content", "data"], { cwd: rootPath, encoding: "utf8" })
  .split("\n").filter((p) => /\.(js|jsx|mjs|ts|tsx|mts)$/.test(p) && exists(p)).map((p) => [p, read(p)] as [string, string]));

test("P2-d: the list is exactly the 16 legacy files and the shared list names three files and their importers", () => {
  assert.equal(W27_LEGACY_FILES.length, 16);
  assert.ok(Object.isFrozen(W27_LEGACY_FILES) && Object.isFrozen(W27_LEGACY_SHARED));
  assert.deepEqual(Object.keys(W27_LEGACY_SHARED).sort(), ["components/home/LegacyAnchors.js", "components/home/recognitionStatus.js", "content/en/home.js"]);
  for (const [file, importers] of Object.entries(W27_LEGACY_SHARED)) {
    assert.ok(W27_LEGACY_FILES.includes(file), file);
    for (const importer of importers) assert.ok(!/[*?]/.test(importer) && !importer.endsWith("/"), `no wildcard: ${importer}`);
  }
});

test("P2-d content: identical files pass in LF and CRLF; an edit, an appended byte or a deletion fails", () => {
  const current = (p: string) => read(p);
  assert.deepEqual(legacyContentViolations(current, pinned), []);
  assert.deepEqual(legacyContentViolations((p) => crlf(read(p)), pinned), [], "CRLF checkout of identical files");
  const target = "components/home/HomeHero.js";
  for (const [name, mutate] of [
    ["appended space", (s: string) => `${s} `],
    ["edited word", (s: string) => s.replace("homeContent", "homeContents")],
    ["CRLF + edit", (s: string) => crlf(s).replace("export", "export ")],
  ] as [string, (s: string) => string][]) {
    const bad = legacyContentViolations((p) => (p === target ? mutate(read(p)) : read(p)), pinned);
    assert.deepEqual(bad, [`${target}: changed against ${W27_PIN.slice(0, 8)}`], name);
  }
  assert.deepEqual(legacyContentViolations((p) => (p === "content/en/home.js" ? null : read(p)), pinned), ["content/en/home.js: missing"]);
});

test("P2-d imports: the current tree passes; every way of importing a legacy file is caught", () => {
  const base = sources();
  assert.deepEqual(legacyImportViolations(base, exists), []);
  const page = base.get("app/page.js") as string;
  const cases: [string, string, string, string][] = [
    ["static import", "app/page.js", `import HomeHero from "../components/home/HomeHero";\n${page}`, "app/page.js imports components/home/HomeHero.js"],
    ["@/ alias", "app/page.js", `import HomeHero from "@/components/home/HomeHero";\n${page}`, "app/page.js imports components/home/HomeHero.js"],
    ["dynamic import()", "app/page.js", `${page}\nconst H = () => import("../components/home/HomeHero");\n`, "app/page.js imports components/home/HomeHero.js"],
    ["require()", "app/page.js", `${page}\nconst H = require("../components/home/HomeHero.js");\n`, "app/page.js imports components/home/HomeHero.js"],
    ["re-export", "components/w27/content.js", `${base.get("components/w27/content.js")}\nexport { homeContent } from "../../content/en/home";\n`, "components/w27/content.js imports content/en/home.js"],
    ["CSS module", "components/w27/W27Hero.js", `import h from "../home/hero.module.css";\n${base.get("components/w27/W27Hero.js")}`, "components/w27/W27Hero.js imports components/home/hero.module.css"],
    ["shared file, wrong importer", "app/about/page.js", `import LegacyAnchors from "../../components/home/LegacyAnchors";\n${base.get("app/about/page.js")}`, "app/about/page.js imports components/home/LegacyAnchors.js"],
    ["shared rule, wrong importer", "components/w27/W27Hero.js", `import { isCurrent } from "../home/recognitionStatus";\n${base.get("components/w27/W27Hero.js")}`, "components/w27/W27Hero.js imports components/home/recognitionStatus.js"],
    ["CRLF source", "app/page.js", crlf(`import HomeFaq from "../components/home/HomeFaq";\n${page}`), "app/page.js imports components/home/HomeFaq.js"],
  ];
  for (const [name, file, text, expected] of cases) {
    const map = new Map(base); map.set(file, text);
    assert.deepEqual(legacyImportViolations(map, exists), [expected], name);
  }
  // A commented-out import is not an import.
  const commented = new Map(base); commented.set("app/page.js", `// import HomeHero from "../components/home/HomeHero";\n/* import "../components/home/HomeFaq"; */\n${page}`);
  assert.deepEqual(legacyImportViolations(commented, exists), []);
  assert.deepEqual(specifiers(`import a from "x";\nimport "y";\nexport * from "z";\nconst q = await import("w");`).sort(), ["w", "x", "y", "z"]);
});

test("P2-d rollback: revertW27 restores the legacy page and its modules; a missing module or an unapproved page fails", () => {
  const page = d5("app/page.js", read("app/page.js"));
  assert.deepEqual(legacyRollbackViolations(page, exists), []);
  assert.deepEqual(legacyRollbackViolations(crlf(page), exists), [], "CRLF page");
  assert.deepEqual(legacyRollbackViolations(page, (p) => p !== "components/home/HomeHero.js" && exists(p)), ["components/home/HomeHero.js: imported by the legacy homepage but missing"]);
  assert.throws(() => legacyRollbackViolations(`${page}\n`, exists), /not the approved content/);
  assert.throws(() => legacyRollbackViolations(page.replace("W27Footer", "W28Footer"), exists), /not the approved content/);
});
