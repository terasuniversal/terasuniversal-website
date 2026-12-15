// SF-FT02 W3 mutation tests: each mutant weakens ONE rule -- of the W3 contract layer (scripts/sfft02-w3-approved.mts)
// or its wiring into the foundation contract, or of the W3 payment safety / Malaysia-time behaviour itself -- and the
// named test file must then fail (KILLED). Every file is restored byte-for-byte and the worktree status is compared at
// the end. A mutant whose anchor is not found exactly once is reported NOT APPLIED and counts as a failure.
//   node scripts/sfft02-w3-mutations.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
const L = "scripts/sfft02-w3-approved.mts", F = "scripts/public-design-foundation-contract.mts";
const PDF = "app/admin/invoice-pdf/[id]/page.tsx", MODE = "lib/documents/invoice-payment-mode.ts", DT = "lib/date-time.ts", INV = "lib/sales/invoices.ts";
const LAYER_TEST = "scripts/sfft02-w3-approved.test.mts", W3_TEST = "scripts/sfft02-w3.test.mts";
// [name, file, from, to, test]
const M = [
  // --- the contract layer -------------------------------------------------------------------------------------------
  ["SHA-256 content check removed", L, "return sha256(c) === e.approved_sha256 && gitBlob(c) === e.approved_blob;", "return gitBlob(c) === e.approved_blob || true;", LAYER_TEST],
  ["git blob check removed", L, "return sha256(c) === e.approved_sha256 && gitBlob(c) === e.approved_blob;", "return sha256(c) === e.approved_sha256 || e.approved_blob.length === 40;", LAYER_TEST],
  ["base blob at pin not checked", L, "    if (blobAt(root, pin, path) !== e.base_blob) return false;\n", "", LAYER_TEST],
  ["base blob at contract base not checked", L, "    if (blobAt(root, base, path) !== e.base_blob) return false;\n", "", LAYER_TEST],
  ["exact path widened to a prefix match", L, "    const e = validateSfft02W3AdminEntries(SFFT02_W3_ADMIN_ENTRIES)?.get(path);\n    if (!e || e.path !== path) return false;", "    const e = [...(validateSfft02W3AdminEntries(SFFT02_W3_ADMIN_ENTRIES)?.values() ?? [])].find((x) => path.startsWith(\"app/admin/invoice-pdf\") || x.path === path);\n    if (!e) return false;", LAYER_TEST],
  ["baseline pin check removed", L, "    if (sfft02W3Baseline(root, pin) !== pin) return false;\n", "", LAYER_TEST],
  ["baseline accepts any pin", L, "  if (!HEX40.test(pin)) return null;\n  try { return git(root, [\"rev-parse\", \"--verify\", \"--quiet\", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }", "  return pin;", LAYER_TEST],
  ["LF normalisation removed", L, "    const c = lf(content);", "    const c = content;", LAYER_TEST],
  ["entry table allows wildcards and dot-dot", L, "const BAD_PATH = /[*?\\\\]|\\.\\.|\\/\\/|\\/$|^\\.\\//;", "const BAD_PATH = /$^/;", LAYER_TEST],
  ["entry table allows any path outside app/admin", L, "const ADMIN_PREFIX = \"app/admin/\";", "const ADMIN_PREFIX = \"\";", LAYER_TEST],
  ["foundation exception allows everything", L, "  try {\n    if (content === null) return false;\n    const e = validateSfft02W3AdminEntries(", "  return true;\n  try {\n    if (content === null) return false;\n    const e = validateSfft02W3AdminEntries(", LAYER_TEST],
  ["revert loses line endings", L, "const eol = (s: string) => (crlf ? s.replace(/\\r?\\n/g, \"\\r\\n\") : s);", "const eol = (s: string) => s;", LAYER_TEST],
  ["revert does not fail closed", L, "if (out.split(eol(now)).length !== 2) throw new Error(`SF-FT02 W3: expected edit not found exactly once in ${path}`);", "if (out.split(eol(now)).length < 2) continue;", LAYER_TEST],
  ["revert skips an edit", L, "for (const [now, before] of SFFT02_W3_EDITS[path] ?? []) {", "for (const [now, before] of (SFFT02_W3_EDITS[path] ?? []).slice(1)) {", LAYER_TEST],
  ["pin moved back to the W1 release 93cd46a3", L, "export const SFFT02_W3_PIN = \"1b0460f17d9bee6ea9624080ffc7be9b6c87b141\";", "export const SFFT02_W3_PIN = \"93cd46a3046c2d90530b5e5f8f2e544f4a697ce4\";", LAYER_TEST],
  ["an entry removed (receipt print page)", L, "__DROP_ENTRY__", "", LAYER_TEST],
  ["foundation filter widened to app/admin", F, "const outsideW3 = outsideW2.filter((path) => !sfft02W3AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE));", "const outsideW3 = outsideW2.filter((path) => !path.startsWith(\"app/admin/\"));", LAYER_TEST],
  ["new-files assertion also exempted", F, "!W9G3_PROTECTED_ADDED.includes(path) /* W9-G3.3 exact paths */ && ", "!W9G3_PROTECTED_ADDED.includes(path) /* W9-G3.3 exact paths */ && !sfft02W3AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE) && ", LAYER_TEST],
  // SF-UX02 D1 (N-5): the D1 filter now follows the W3 one; dropping the W3 filter feeds the D1 filter from outsideW2.
  ["foundation filter dropped (import kept)", F, "  const outsideW3 = outsideW2.filter((path) => !sfft02W3AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W3 exact paths */\n  const outsideD1 = outsideW3.filter(", "  const outsideD1 = outsideW2.filter(", LAYER_TEST],
  ["W2 test: W3 gate exempts every W3 path (hides the W2 report)", "scripts/sfft02-w2-approved.test.mts", ".filter((p) => { try { return at(SFFT02_W3_PIN, p) === at(SFFT02_W2_PIN, p); } catch { return false; } })]);", "]);", LAYER_TEST],
  ["W2 test: W3 gate fails open on a missing file", "scripts/sfft02-w2-approved.test.mts", "catch { return false; }", "catch { return true; }", LAYER_TEST],
  // --- B3 payment safety -------------------------------------------------------------------------------------------
  ["cancelled / withheld invoice shows the QR", PDF, "{paymentMode === \"payable\"\n", "{paymentMode !== \"paid\"\n", W3_TEST],
  ["QR preload present", PDF, "<DocumentPrintController paperSelector", "<link rel=\"preload\" as=\"image\" href={COMPANY_DOCUMENT_CONFIG.invoicePaymentQr.assetPath} />\n      <DocumentPrintController paperSelector", W3_TEST],
  ["QR as a CSS background", PDF, ".inv-pdf-payment-qr-frame { position: relative;", ".inv-pdf-payment-qr-frame { background: url(/documents/payment/teras-universal-duitnow-qr-code.png); position: relative;", W3_TEST],
  ["unknown status fails open", MODE, "  return \"withheld\";\n}", "  return \"payable\";\n}", W3_TEST],
  ["cancelled invoice is payable", MODE, "  if (invoice.status === \"cancelled\") return \"cancelled\";", "  if (invoice.status === \"cancelled\") return \"payable\";", W3_TEST],
  ["paid invoice with a balance is payable", MODE, "return balance <= 0 ? \"paid\" : \"withheld\";", "return balance <= 0 ? \"paid\" : \"payable\";", W3_TEST],
  ["settled invoice keeps the payment term", PDF, "  const termsText = paymentMode === \"payable\"\n", "  const termsText = paymentMode !== \"cancelled\"\n", W3_TEST],
  ["cancelled balance shows an amount", PDF, "<span>Balance Due</span><span>Not payable</span>", "<span>Balance Due</span><span>{fmt(inv.balance_due)}</span>", W3_TEST],
  ["CANCELLED badge lost", PDF, "data-payment-mode={paymentMode} style=", "style=", W3_TEST],
  ["paper class made dynamic", PDF, "className=\"inv-pdf-page\" data-payment-mode={paymentMode}", "className={`inv-pdf-page ${paymentMode}`}", W3_TEST],
  ["shipped CSS names the asset", PDF, "the ORIGINAL ruby payment QR asset, unchanged", "the ORIGINAL ruby DuitNow asset, unchanged", W3_TEST],
  ["QR back to 36mm", PDF, "width: 32.45mm; height: auto;", "width: 36mm; height: auto;", W3_TEST],
  ["read error ignored on the print page", PDF, "  if (paymentsError) readFailed(\"payments\", id, paymentsError);\n", "", W3_TEST],
  // --- B4 Malaysia time -----------------------------------------------------------------------------------------------
  ["today is the UTC day", DT, "  const parts = Object.fromEntries(MALAYSIA_ISO_PARTS_FMT.formatToParts(now).map((p) => [p.type, p.value]));\n  return `${parts.year}-${parts.month}-${parts.day}`;", "  return now.toISOString().slice(0, 10);", W3_TEST],
  ["short date without a timeZone", DT, "const MALAYSIA_SHORT_DATE_FMT = new Intl.DateTimeFormat(\"en-MY\", {\n  timeZone: MYT_TIME_ZONE,\n", "const MALAYSIA_SHORT_DATE_FMT = new Intl.DateTimeFormat(\"en-MY\", {\n", W3_TEST],
  ["overdue ignores the Malaysia day", INV, "  return String(invoice.due_date).slice(0, 10) < malaysiaTodayIso(now);", "  return String(invoice.due_date).slice(0, 10) < now.toISOString().slice(0, 10);", W3_TEST],
  ["payment date defaults to the UTC day", "app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx", "const today = () => malaysiaTodayIso();", "const today = () => new Date().toISOString().slice(0, 10);", W3_TEST],
];
const status0 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
let killed = 0, notApplied = 0;
for (const [name, file, from, to, testFile] of M) {
  const orig = readFileSync(file, "utf8");
  let next = null;
  if (from === "__DROP_ENTRY__") {
    const lines = orig.split("\n");
    const i = lines.findIndex((l) => l.includes("path: \"app/admin/receipt-pdf/[id]/page.tsx\"") && l.includes("approved_sha256"));
    if (i >= 0) { lines.splice(i, 1); next = lines.join("\n"); }
  } else if (orig.split(from).length === 2) {
    next = orig.replace(from, () => to);
  }
  if (!next || next === orig) { notApplied += 1; console.log(`NOT APPLIED - ${name}`); continue; }
  writeFileSync(file, next);
  let out = "";
  try { out = execFileSync("node", ["--experimental-transform-types", "--no-warnings", "--test", testFile], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = (e.stdout || "") + (e.stderr || ""); }
  finally { writeFileSync(file, orig); }
  const failed = /^ℹ fail [1-9]/m.test(out) || /^not ok/m.test(out);
  if (failed) killed += 1;
  console.log(`${failed ? "KILLED  " : "SURVIVED"} - ${name}`);
}
const status1 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
console.log(`\n${killed}/${M.length} mutants killed; ${notApplied} not applied; worktree ${status1 === status0 ? "unchanged" : "CHANGED"}`);
process.exit(killed === M.length && status1 === status0 ? 0 : 1);
