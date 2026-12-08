// SF-UX02 B2 local contract (OWNER-CRM-SFUX02-B2-DECISIONS-20261208). No database. It checks the TS rules and
// parsers, the SQL/TS constant parity, the M3 function bodies (md5 forward and reverted), the v0 golden layout and
// the migration/rollback files statically. Database behaviour (RLS, triggers, append-only, audit masking, the salted
// hash, locks, stale_version, auth.uid() stamping) is NOT covered here; it is tested at B2-STAGING.
// Test account numbers are synthetic zero runs built at run time (TEST-0000 style); no real number is used.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (error) {
      if (specifier.startsWith(".") && !/\.[cm]?[jt]s$/.test(specifier)) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const BASE = "108cad2d";
const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const readBase = (p: string) => execFileSync("git", ["show", `${BASE}:${p}`], { cwd: root, encoding: "utf8", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }, maxBuffer: 16 * 1024 * 1024 });
const readBase2 = (p: string) => execFileSync("git", ["show", `4e838fdb:${p}`], { cwd: root, encoding: "utf8", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }, maxBuffer: 16 * 1024 * 1024 });
const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");
let checks = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); checks++; };
const eq = (a: unknown, b: unknown, msg: string) => { assert.deepStrictEqual(a, b, msg); checks++; };

const defaults = await import("../lib/sales/document-defaults.ts");
const rules = await import("../lib/validation/schemas.ts");
const pb = await import("../lib/documents/payment-block.ts");
const ds = await import("../lib/sales/document-settings.ts");
const { DOCUMENT_QR_ASSETS, isDocumentQrAssetKey } = await import("../lib/documents/qr-assets.ts");
const { documentSettingsVersionSchema, fieldErrors } = await import("../lib/validation/schemas.ts");
const { MODULE_ACCESS } = await import("../lib/auth/rbac.ts");

// Synthetic account numbers (zero runs only).
const N12 = "0".repeat(12);
const N10 = "0".repeat(10);
const QR = DOCUMENT_QR_ASSETS.maybank_duitnow_v1;

const m1 = read("supabase/migrations/20261208100000_sfux02_b2_m1_document_settings.sql");
const m2 = read("supabase/migrations/20261208110000_sfux02_b2_m2_document_snapshots.sql");
const m3 = read("supabase/migrations/20261208120000_sfux02_b2_m3_settings_driven_defaults.sql");
const m1rb = read("docs/security/crm-rbac/20261208100000_sfux02_b2_m1_document_settings.rollback.sql");
const m2rb = read("docs/security/crm-rbac/20261208110000_sfux02_b2_m2_document_snapshots.rollback.sql");
const m3rb = read("docs/security/crm-rbac/20261208120000_sfux02_b2_m3_settings_driven_defaults.rollback.sql");
const m4 = read("supabase/migrations/20261208130000_sfux02_b2_m4_audit_changed_fields_fix.sql");
const m4rb = read("docs/security/crm-rbac/20261208130000_sfux02_b2_m4_audit_changed_fields_fix.rollback.sql");
const sqlFiles = [["m1", m1], ["m2", m2], ["m3", m3], ["m4", m4], ["m1rb", m1rb], ["m2rb", m2rb], ["m3rb", m3rb], ["m4rb", m4rb]] as const;

// 1. QR allow-list (D-B2-2): one asset, Maybank only, and the file on disk is the one the SQL snapshot names.
eq(Object.keys(DOCUMENT_QR_ASSETS), ["maybank_duitnow_v1"], "one QR asset key");
eq(QR.bankCode, "maybank", "the QR belongs to Maybank");
const qrBytes = readFileSync(join(root, "public", QR.path));
eq(createHash("sha256").update(qrBytes).digest("hex"), QR.sha256, "QR file on disk matches the allow-listed sha256");
eq(QR.path, pb.V0_PAYMENT_BLOCK.assetPath, "v0 and v1 use the same QR file");
ok(m2.includes(`'path', '${QR.path}'`) && m2.includes(`'sha256', '${QR.sha256}'`) && m2.includes("'key', 'maybank_duitnow_v1'"), "M2 snapshot names the same QR path, sha256 and key");
ok(isDocumentQrAssetKey("maybank_duitnow_v1") && !isDocumentQrAssetKey("cimb_duitnow_v1") && !isDocumentQrAssetKey(null), "QR key guard");

// 2. SQL/TS parity of the B1 fall-back constants (get_document_defaults with no row; M3 coalesce).
const quotationTermsSql = /E'(TERMS & CONDITIONS:[^']*)'/.exec(m1)?.[1]?.replaceAll("\\n", "\n");
eq(quotationTermsSql, defaults.QUOTATION_DEFAULT_TERMS, "M1 quotation terms fall-back = REQ-04");
ok(m1.includes(`'${defaults.INVOICE_DEFAULT_PAYMENT_TERMS}'`), "M1 payment terms fall-back = REQ-05");
ok(/\n\s+30,\n\s+E'TERMS/.test(m1) && /\n\s+7,\n\s+'Payment must/.test(m1), "M1 fall-back days 30 / 7");
ok(m3.includes(`v_payment_terms := coalesce(v_payment_terms, '${defaults.INVOICE_DEFAULT_PAYMENT_TERMS}');`), "M3 payment terms fall-back = REQ-05");
ok(m3.includes("v_due_days := coalesce(v_due_days, 7);") && m3.includes("v_validity_days := coalesce(v_validity_days, 30);"), "M3 day fall-backs 7 / 30");
eq(ds.B1_DOCUMENT_DEFAULTS, { versionNo: null, quotationValidityDays: 30, quotationDefaultTerms: defaults.QUOTATION_DEFAULT_TERMS, invoiceDueDays: 7, invoiceDefaultPaymentTerms: defaults.INVOICE_DEFAULT_PAYMENT_TERMS }, "app fall-back = B1 constants");
ok(m1.includes(`'[0-9](?:[ -]?[0-9])*'`) && rules.textLeaksAccount.toString().includes("/[0-9](?:[ -]?[0-9])*/g"), "N314-5: SQL and TS use the same digit-group regex");
ok(m1.includes("'[0-9]{8,}'") && rules.LONG_DIGIT_RUN.source === "[0-9]{8,}", "N314-5: SQL and TS use the same long-run rule");
ok(m1.includes("'^[0-9]{8,20}$'"), "SQL account number rule 8-20 digits");

// 3. M3 bodies: forward md5 = the reviewed prediction; reverting the B2 edits gives the live definitions back.
function functions(text: string) {
  const out = new Map<string, { def: string; src: string }>();
  for (const m of text.matchAll(/CREATE OR REPLACE FUNCTION (public\.\w+)\([\s\S]*?AS \$function\$([\s\S]*?)\$function\$/g)) out.set(m[1], { def: `${m[0]}\n`, src: m[2] });
  return out;
}
const post = functions(m3);
const pre = functions(m3rb);
const inv = post.get("public.create_invoice_from_quotation_unguarded")!.src;
const rev = post.get("public.create_quotation_revision")!.src;
eq(md5(inv), "43d90e02cc2b65c329c6c758eabe3964", "M3 invoice prosrc md5");
eq(md5(rev), "a8a814fb56ec0fbb9cd712a7fb0efb1c", "M3 revision prosrc md5");
eq(md5(pre.get("public.create_invoice_from_quotation_unguarded")!.src), "1d834d57131655aff545a4b8eda15229", "M3 rollback restores the live invoice prosrc");
eq(md5(pre.get("public.create_quotation_revision")!.src), "f478524d364bc82211eb288de1ead7e3", "M3 rollback restores the live revision prosrc");
eq(md5(pre.get("public.create_invoice_from_quotation_unguarded")!.def), "fb0ed37847107eeff8210db8bc7e4115", "M3 rollback restores the live invoice definition byte for byte");
eq(md5(pre.get("public.create_quotation_revision")!.def), "3504ea9a90f0fd2f95e728b73cf712b0", "M3 rollback restores the live revision definition byte for byte");
const lit = `'${defaults.INVOICE_DEFAULT_PAYMENT_TERMS}'`;
const invReverted = inv
  .replace("  v_due_days integer;\n  v_payment_terms text;\n", "")
  .replace(/  -- SF-UX02 B2-M3 \(D-B2-3\)[^\n]*\n  select s\.invoice_due_days[^\n]*\n  from public\.document_settings_versions[^\n]*\n  v_due_days := coalesce\(v_due_days, 7\);\n  v_payment_terms := coalesce\(v_payment_terms, [^\n]*\n/, "")
  .replace("balance_due, notes, payment_terms, created_by, due_date\n", "balance_due, notes, payment_terms, created_by\n")
  .replace("v_quotation.total, v_quotation.notes, v_payment_terms, v_actor,\n    ((now() at time zone 'Asia/Kuala_Lumpur')::date + v_due_days)\n", `v_quotation.total, v_quotation.notes, ${lit}, v_actor\n`);
const revReverted = rev
  .replace("  v_validity_days integer;\n", "")
  .replace(/  -- SF-UX02 B2-M3 \(D-B2-9\)[^\n]*\n  select s\.quotation_validity_days[^\n]*\n  from public\.document_settings_versions[^\n]*\n  v_validity_days := coalesce\(v_validity_days, 30\);\n\n/, "")
  .replace("::date + v_validity_days)", "::date + 30)");
eq(invReverted, pre.get("public.create_invoice_from_quotation_unguarded")!.src, "M3 invoice: only the due-days/terms lookup changed");
eq(revReverted, pre.get("public.create_quotation_revision")!.src, "M3 revision: only the validity lookup changed");
for (const v of ["'fb0ed37847107eeff8210db8bc7e4115'", "'1d834d57131655aff545a4b8eda15229'", "'3504ea9a90f0fd2f95e728b73cf712b0'", "'f478524d364bc82211eb288de1ead7e3'", "'43d90e02cc2b65c329c6c758eabe3964'", "'a8a814fb56ec0fbb9cd712a7fb0efb1c'", "'search_path=public, app'", "'search_path=pg_catalog, public, app;lock_timeout=15s'"]) {
  ok(m3.includes(v), `M3 pre/post condition carries ${v}`);
}
ok(m3rb.includes("'43d90e02cc2b65c329c6c758eabe3964'") && m3rb.includes("'a8a814fb56ec0fbb9cd712a7fb0efb1c'"), "M3 rollback refuses unless M3 is what is live");
ok(!/create or replace function public\.create_quotation_with_items/i.test(m3), "M3 leaves create_quotation_with_items alone (client header)");

// 4. Payment block parser (N313-3, fail closed).
const acct = (over: Record<string, unknown> = {}) => ({ bank_code: "maybank", bank_label: "Maybank", account_holder: "TERAS UNIVERSAL SDN. BHD.", account_number: N12, qr: { key: "maybank_duitnow_v1", path: QR.path, sha256: QR.sha256 }, ...over });
eq(pb.parsePaymentBlockSnapshot(null), { version: 0 }, "pre-B2 null = v0");
eq(pb.parsePaymentBlockSnapshot(undefined), { version: 0 }, "undefined = v0");
eq(pb.parsePaymentBlockSnapshot({ v: 0 }), { version: 0 }, "{v:0} = v0");
const v1 = pb.parsePaymentBlockSnapshot({ v: 1, version_no: 3, accounts: [acct(), acct({ bank_code: "cimb", bank_label: "CIMB Bank", account_number: N10, qr: null })] });
ok(v1.version === 1 && v1.settingsVersionNo === 3 && v1.accounts.length === 2 && v1.accounts[0].qr?.key === "maybank_duitnow_v1" && v1.accounts[1].qr === null, "valid v1 with two accounts");
const invalid: [unknown, string][] = [
  ["x", "string"], [[], "array"], [{ v: 2 }, "unknown version"], [{ v: 1, version_no: 0, accounts: [acct()] }, "version_no 0"],
  [{ v: 1, version_no: 1, accounts: [] }, "no accounts"], [{ v: 1, version_no: 1, accounts: [acct(), acct({ bank_code: "cimb", qr: null }), acct({ bank_code: "cimb", qr: null })] }, "three accounts"],
  [{ v: 1, version_no: 1, accounts: [acct(), acct()] }, "duplicate bank"], [{ v: 1, version_no: 1, accounts: [acct({ bank_code: "rhb" })] }, "unknown bank"],
  [{ v: 1, version_no: 1, accounts: [acct({ account_number: "0".repeat(7) })] }, "7 digits"], [{ v: 1, version_no: 1, accounts: [acct({ account_number: "0".repeat(21) })] }, "21 digits"],
  [{ v: 1, version_no: 1, accounts: [acct({ account_number: "0000 0000 0000" })] }, "spaces"], [{ v: 1, version_no: 1, accounts: [acct({ bank_label: " " })] }, "blank label"],
  [{ v: 1, version_no: 1, accounts: [acct({ account_holder: "" })] }, "blank holder"], [{ v: 1, version_no: 1, accounts: [acct({ qr: { key: "maybank_duitnow_v1", path: "/evil.png", sha256: QR.sha256 } })] }, "QR path not allow-listed"],
  [{ v: 1, version_no: 1, accounts: [acct({ qr: { key: "maybank_duitnow_v1", path: QR.path, sha256: "0".repeat(64) } })] }, "QR sha mismatch"],
  [{ v: 1, version_no: 1, accounts: [acct({ bank_code: "cimb" })] }, "Maybank QR on CIMB"], [{ v: 1, version_no: 1, accounts: [acct({ qr: { key: "other" } })] }, "unknown QR key"],
];
for (const [raw, why] of invalid) eq(pb.parsePaymentBlockSnapshot(raw), { version: "invalid" }, `invalid snapshot (${why}) fails closed`);

// 5. Masking and names (D-B2-4/5, AC-33).
eq(pb.maskAccountNumber(N12), "•••• 0000", "last four only");
eq(pb.maskAccountNumber("123"), "••••", "short input shows no digits");
eq(pb.maskAccountNumber(null), "••••", "null masked");
eq(pb.issuedByName("  Nur Aina "), "Nur Aina", "issued by trimmed");
for (const blank of [null, undefined, "", "  "]) eq(pb.issuedByName(blank), null, `issued by blank ${JSON.stringify(blank)} = none`);
const masked = ds.maskBankAccounts([{ bank_code: "maybank", bank_label: "Maybank", account_holder: "H", account_number: N12, show_on_payable: true, qr_account_attested: true, qr_asset_key: "maybank_duitnow_v1" }, { bank_code: "x" }, null]);
eq(masked.length, 1, "unknown/blank stored entries dropped");
ok(!JSON.stringify(masked).includes(N12) && !Object.keys(masked[0]).includes("accountNumber"), "masked view carries no account number");
eq(masked[0].maskedNumber, "•••• 0000", "masked number");
eq(ds.maskBankAccounts("x"), [], "non-array stored value");

// 6. get_document_defaults parsing (no fall-back on a bad shape).
eq(ds.parseDocumentDefaults([{ version_no: null, quotation_validity_days: 30, quotation_default_terms: "T", invoice_due_days: 7, invoice_default_payment_terms: "P" }])?.versionNo, null, "no saved version");
eq(ds.parseDocumentDefaults({ version_no: 2, quotation_validity_days: 45, quotation_default_terms: "T", invoice_due_days: 14, invoice_default_payment_terms: "P" })?.invoiceDueDays, 14, "saved version");
for (const bad of [null, [], { version_no: 1, quotation_validity_days: 0, quotation_default_terms: "T", invoice_due_days: 7, invoice_default_payment_terms: "P" }, { version_no: 1, quotation_validity_days: 30, quotation_default_terms: "T", invoice_due_days: 91, invoice_default_payment_terms: "P" }, { version_no: 0, quotation_validity_days: 30, quotation_default_terms: "T", invoice_due_days: 7, invoice_default_payment_terms: "P" }]) {
  eq(ds.parseDocumentDefaults(bad), null, `bad defaults shape refused: ${JSON.stringify(bad)}`);
}
const quiet = console.error;
console.error = () => {};
try {
  await assert.rejects(ds.loadDocumentDefaults({ rpc: async () => ({ data: null, error: { code: "42501" } }) }), /could not be loaded/);
  checks++;
  await assert.rejects(ds.loadDocumentDefaults({ rpc: async () => ({ data: [{}], error: null }) }), /could not be loaded/);
  checks++;
} finally { console.error = quiet; }

// 7. Dates with settings-driven days.
eq(defaults.dueDateForInvoiceDate("2026-12-28", 14), "2027-01-11", "due = invoice date + settings days");
eq(defaults.dueDateForInvoiceDate("2026-12-07"), "2026-12-14", "default due stays +7");
eq(defaults.defaultQuotationValidUntil(new Date("2026-12-06T16:30:00Z"), 45), "2027-01-21", "validity from the MYT date + settings days");
eq(defaults.defaultQuotationValidUntil(new Date("2026-12-06T16:30:00Z")), "2027-01-06", "default validity stays +30");

// 8. Free-text rules.
ok(rules.hasLongDigitRun(`ref ${"0".repeat(8)}`) && !rules.hasLongDigitRun("call 0000-0000"), "long-run rule");
ok(rules.textLeaksAccount(`Pay to ${"0000 0000 0000"} now`, [N12]), "spaced account number in terms is caught");
ok(rules.textLeaksAccount(`Pay to 0000-0000-0000`, [N12]), "hyphenated account number in terms is caught");
ok(!rules.textLeaksAccount("Pay to 0000-0000 now", [N12]), "shorter digit group is not a leak");
ok(!rules.textLeaksAccount("anything", []), "no numbers = no leak");

// 9. Zod schema (N314-1..5).
const form = (over: Record<string, unknown> = {}) => ({
  base_version: "0", quotation_validity_days: "30", quotation_default_terms: defaults.QUOTATION_DEFAULT_TERMS, invoice_due_days: "7",
  invoice_default_payment_terms: defaults.INVOICE_DEFAULT_PAYMENT_TERMS, bank_accounts: [], owner_attested: false, change_reason: "Initial settings", ...over,
});
const bank = (over: Record<string, unknown> = {}) => ({ bank_code: "maybank", mode: "new", bank_label: "Maybank", account_holder: "TERAS UNIVERSAL SDN. BHD.", account_number: N12, account_number_confirm: N12, show_on_payable: true, qr_account_attested: true, ...over });
const errs = (input: unknown) => { const r = documentSettingsVersionSchema.safeParse(input); return r.success ? {} : fieldErrors(r.error); };
eq(errs(form()), {}, "texts only, no accounts, no attestation needed");
eq(errs(form({ bank_accounts: [bank()], owner_attested: true })), {}, "one Maybank account attested");
eq(errs(form({ bank_accounts: [bank(), bank({ bank_code: "cimb", qr_account_attested: false, account_number: N10, account_number_confirm: N10 })], owner_attested: true })), {}, "two accounts");
eq(errs(form({ bank_accounts: [bank({ mode: "keep", account_number: "", account_number_confirm: "" })], owner_attested: true })), {}, "keep current needs no number");
ok("owner_attested" in errs(form({ bank_accounts: [bank()] })), "accounts need the Owner attestation");
ok("bank_accounts.0.account_number_confirm" in errs(form({ bank_accounts: [bank({ account_number_confirm: N10 })], owner_attested: true })), "confirmation must match");
ok("bank_accounts.0.account_number" in errs(form({ bank_accounts: [bank({ account_number: "0".repeat(7), account_number_confirm: "0".repeat(7) })], owner_attested: true })), "too short");
ok("bank_accounts.0.account_number" in errs(form({ bank_accounts: [bank({ account_number: "TEST-0000", account_number_confirm: "TEST-0000" })], owner_attested: true })), "non-digits refused");
ok("bank_accounts.0.qr_account_attested" in errs(form({ bank_accounts: [bank({ bank_code: "cimb" })], owner_attested: true })), "QR only for Maybank");
ok("bank_accounts" in errs(form({ bank_accounts: [bank(), bank()], owner_attested: true })), "each bank once");
ok("bank_accounts" in errs(form({ bank_accounts: [bank(), bank({ bank_code: "cimb", qr_account_attested: false }), bank({ qr_account_attested: false })], owner_attested: true })), "at most two accounts");
ok("invoice_default_payment_terms" in errs(form({ bank_accounts: [bank()], owner_attested: true, invoice_default_payment_terms: "Pay into 0000 0000 0000." })), "terms may not repeat a typed account number");
ok("change_reason" in errs(form({ change_reason: `New ${"0".repeat(8)}` })), "reason may not carry a long digit run");
ok("bank_accounts.0.bank_label" in errs(form({ bank_accounts: [bank({ bank_label: `Bank ${"0".repeat(8)}` })], owner_attested: true })), "label may not carry a long digit run");
ok("change_reason" in errs(form({ change_reason: "abc" })), "reason at least 5");
ok("quotation_validity_days" in errs(form({ quotation_validity_days: "366" })) && "invoice_due_days" in errs(form({ invoice_due_days: "0" })), "day ranges");
ok("quotation_default_terms" in errs(form({ quotation_default_terms: "   " })), "blank terms refused (trim first)");

// 10. Golden (v0): the payable block without a v1 snapshot is the pre-B2 JSX, unchanged.
const pdf = read("app/admin/invoice-pdf/[id]/page.tsx");
const pdfBase = readBase("app/admin/invoice-pdf/[id]/page.tsx");
const v0Line = pdfBase.split("\n").filter((l) => /^\s+\? <div><h2 className="inv-pdf-section-title">Payment Instructions<\/h2>/.test(l));
eq(v0Line.length, 1, "base has one v0 payable block");
ok(pdf.split("\n").includes(v0Line[0]), "v0 payable block is byte-identical to base");
ok(pdf.includes('paymentMode === "payable" && paymentBlock.version === 1\n') && pdf.includes("? renderPayableAccounts(paymentBlock.accounts)\n                : paymentMode === \"payable\"\n"), "v1 renders accounts; everything else falls through to v0");
ok(pdf.includes('const paymentMode = basePaymentMode === "payable" && paymentBlock.version === "invalid" ? "withheld" : basePaymentMode;'), "invalid snapshot on a payable invoice = withheld");
const pdfLines = new Set(pdf.split("\n"));
const removed = pdfBase.split("\n").filter((l) => !pdfLines.has(l));
eq(removed.map((l) => l.trim()), ["const paymentMode = invoicePaymentMode(inv);", "case \"closing\": return <section key={blockIndex} className=\"inv-pdf-section inv-pdf-closing\">{paymentMode === \"payable\""], "invoice PDF: only the mode line and the closing switch head were replaced");

// 11. Wiring.
eq(MODULE_ACCESS.document_settings, "super_admin", "MODULE_ACCESS: Document Settings is Super Admin only");
ok(/key: "document_settings"[^}]*href: "\/admin\/document-settings"[^}]*minRole: "super_admin"/.test(read("lib/admin-nav.ts")), "nav entry matches MODULE_ACCESS");
const action = read("app/admin/(protected)/document-settings/actions.ts");
const page = read("app/admin/(protected)/document-settings/page.tsx");
const formTsx = read("app/admin/(protected)/document-settings/DocumentSettingsForm.tsx");
ok(action.startsWith('"use server";') && action.indexOf('await requireRole("super_admin")') < action.indexOf("safeParse(") && action.indexOf("safeParse(") < action.indexOf('rpc("save_document_settings_version"'), "action: guard, then Zod, then RPC");
eq((action.match(/console\.(error|log|warn|info)\(/g) ?? []).length, 1, "action logs once");
ok(action.includes('console.error("Document settings save failed", { code: token, version: d.base_version });'), "action logs only {code, version} (N314-2)");
ok(!/\{\s*get:\s*true\s*\}/.test(action + page), "no GET RPC");
ok(page.includes('await requireRole("super_admin")') && !page.includes("integrity_salt") && !page.includes('select("*")'), "page: super admin, never selects the salt");
ok(page.includes("banks: maskBankAccounts(latest.bank_accounts)") && !/current=\{[^}]*bank_accounts/.test(page), "page hands the form masked accounts only (AC-33)");
ok(!formTsx.includes("account_number:") && formTsx.includes('defaultValue=""') && formTsx.includes("onPaste={(e) => e.preventDefault()}"), "form never pre-fills a number; confirmation cannot be pasted");
ok(!read("lib/documents/company.ts").includes("registrationSource") && !read("lib/documents/company.ts").includes("D:/"), "SEC-OBS-DOCPATH-01: local path removed (AC-17)");
const newQuotation = read("app/admin/(protected)/sales/quotations/new/page.tsx");
ok(newQuotation.includes("valid_until: defaultQuotationValidUntil(new Date(), defaults.quotationValidityDays),") && newQuotation.includes("terms: defaults.quotationDefaultTerms,"), "new quotation: settings-driven terms and validity");
const draftForm = read("app/admin/(protected)/invoices/[id]/InvoiceDraftForm.tsx");
ok(draftForm.includes("dueDateForInvoiceDate(event.currentTarget.value, dueDays)") && draftForm.includes("Invoice date + ${dueDays} days. Shorten it if the training starts earlier."), "invoice draft: settings-driven due days");
const detail = read("app/admin/(protected)/invoices/[id]/page.tsx");
ok(detail.includes("dueDays={draftDefaults?.invoiceDueDays ?? INVOICE_DUE_DAYS}") && detail.includes('inv.status === "draft" && canManage ? await loadDocumentDefaults(supabase) : null'), "invoice detail: defaults loaded only for an editable draft");
ok(detail.includes("{issuedBy && <div") && !/accountNumber|account_number/.test(detail), "invoice detail: Issued by only with a name; no account number on staff screens");

// 12. No new `as any` in touched files (CLAUDE.md §4).
const touched = ["app/admin/(protected)/invoices/[id]/page.tsx", "app/admin/(protected)/invoices/[id]/InvoiceDraftForm.tsx", "app/admin/(protected)/sales/quotations/new/page.tsx", "app/admin/invoice-pdf/[id]/page.tsx", "lib/validation/schemas.ts", "lib/auth/rbac.ts", "lib/admin-nav.ts", "lib/sales/invoices.ts", "lib/sales/crm.ts", "lib/sales/document-defaults.ts", "lib/supabase/database.types.ts", "lib/documents/company.ts"];
for (const p of touched) ok((read(p).match(/as any\b/g) ?? []).length <= (readBase(p).match(/as any\b/g) ?? []).length, `no new as any: ${p}`);
for (const p of ["app/admin/(protected)/document-settings/actions.ts", "app/admin/(protected)/document-settings/page.tsx", "app/admin/(protected)/document-settings/DocumentSettingsForm.tsx", "lib/documents/payment-block.ts", "lib/documents/qr-assets.ts", "lib/sales/document-settings.ts"]) {
  ok(existsSync(join(root, p)) && !/as any\b/.test(read(p)), `new file without as any: ${p}`);
}

// 13. Migrations and rollbacks, statically.
// Top-level statements only: function bodies and DO blocks (dollar-quoted) are reviewed through their md5 above.
const topLevel = (text: string) => text.replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, "").replace(/--[^\n]*/g, "");
for (const [name, text] of sqlFiles) {
  ok(!text.includes("\r"), `${name}: LF only`);
  ok(!/^\s*(drop table|truncate|delete from|update public\.)/im.test(topLevel(text)), `${name}: no drop table / truncate / delete / data update`);
  ok(!/^\s*alter table [^\n]* drop column/im.test(topLevel(text)), `${name}: no drop column`);
}
ok(!/\b(delete from|truncate (table )?public\.|update public\.\w+\s+set)\b/i.test((m1 + m2).replace(/--[^\n]*/g, "")), "M1/M2 function bodies write no existing data");
ok(m1.indexOf("$b2m1_pre$") < m1.indexOf("create table if not exists public.document_settings_versions") && m1.lastIndexOf("$b2m1_post$") > m1.lastIndexOf("create trigger"), "M1: precondition, then objects, then postcondition");
ok(m1.includes("alter table public.document_settings_versions enable row level security;") && m1.includes("revoke all on table public.document_settings_versions from public, anon, authenticated, service_role;") && m1.includes("grant select on table public.document_settings_versions to authenticated;"), "M1: RLS on, API roles read only");
ok(/create policy document_settings_versions_select on public\.document_settings_versions[\s\S]{0,120}using \(\(select app\.is_super_admin\(\)\)\)/.test(m1) && (m1.match(/create policy/g) ?? []).length === 1, "M1: one SELECT policy, Super Admin (app.* helper)");
ok(m1.includes("new.integrity_salt := extensions.gen_random_bytes(32);") && m1.includes("encode(pg_catalog.sha256(new.integrity_salt || convert_to(v_canonical::text, 'UTF8')), 'hex')"), "M1: per-row salt from the server, salted sha256 in audit");
ok(m1.includes("lock table public.document_settings_versions in share row exclusive mode;") && m1.includes("raise exception 'stale_version'"), "M1: serialised saves with a stale-version check");
ok(m1.includes("raise exception 'document_settings_append_only'") && /before update or delete on public\.document_settings_versions/.test(m1) && /before truncate on public\.document_settings_versions/.test(m1), "M1: append-only incl. truncate");
ok(!/'account_number',\s*v_/.test(m1.slice(m1.indexOf("create function app.audit_document_settings_version"), m1.indexOf("create function app.document_settings_text_leaks_account"))), "M1: audit metadata never carries a full account number");
eq((m1.match(/^grant execute/gim) ?? []).length, 2, "M1: only the save and get RPCs are executable");
ok(m2.includes("raise exception 'invoice_must_start_as_draft'") && m2.includes("raise exception 'invoice_issue_snapshot_immutable'") && m2.includes("raise exception 'document_settings_version_immutable'") && m2.includes("v_uid := auth.uid();"), "M2: draft-only insert, frozen snapshot, issuer from auth.uid()");
for (const c of ["sales_quotations add column if not exists document_settings_version_id", "invoices add column if not exists document_settings_version_id", "invoices add column if not exists payment_block_snapshot jsonb;", "invoices add column if not exists issued_by uuid", "invoices add column if not exists issued_by_name_snapshot text;"]) ok(m2.includes(`alter table public.${c}`), `M2 guarded column: ${c}`);
for (const ix of ["sales_quotations_document_settings_version_id_idx", "invoices_document_settings_version_id_idx", "invoices_issued_by_idx"]) ok(m2.includes(`create index if not exists ${ix}`), `M2 FK index ${ix} (CLAUDE.md §13)`);
for (const g of ["'ea3ecd03", "'c01b4557", "'9b42bfcc697d3999593d4208cc9a9968'", "'d57e6033d615b17087a9a9768e6b0506'", "'f8d6981168bb4c73da71e9c2329f0dea'"]) ok(m2.includes(g), `M2 pins existing guard ${g}`);
ok(!/create or replace function app\.(guard_quotation_lifecycle|enforce_invoice_financial_immutability|stamp_document_creator|guard_document_attribution)/i.test(m2), "M2: existing guards not rebuilt");
ok(!/drop trigger/i.test(topLevel(m1rb)) && !/drop table/i.test(topLevel(m1rb)) && (topLevel(m1rb).match(/^\s*drop function/gim) ?? []).length === 3, "M1 rollback: drops the 3 callable functions only; table, RLS and triggers kept");
ok(!/drop function app\.(reject_document_settings_mutation|audit_document_settings_version|document_settings_versions_before_insert)/i.test(m1rb), "M1 rollback keeps the append-only and audit functions");
// C316-1: the M2 rollback is freeze-only. Both protective triggers stay; the bodies stop computing and only freeze.
ok(!/^\s*drop (trigger|function)/im.test(topLevel(m2rb)), "M2 rollback drops no trigger and no function (C316-1)");
const bodies = (text: string, kw: string) => new Map([...text.matchAll(new RegExp(`${kw} (app\\.\\w+)\\(\\)[\\s\\S]*?as \\$function\\$([\\s\\S]*?)\\$function\\$`, "g"))].map((m) => [m[1], m[2]]));
const m2Bodies = bodies(m2, "create function");
const freeze = bodies(m2rb, "create or replace function");
eq([...freeze.keys()].sort(), ["app.snapshot_invoice_issue", "app.stamp_quotation_settings_version"], "M2 rollback replaces exactly the two M2 trigger functions");
for (const [name, src] of freeze) {
  ok(!src.includes("document_settings_versions") && !src.includes("auth.uid") && !src.includes("jsonb_build_object"), `${name} freeze body computes nothing`);
  ok(m2rb.includes(`<> '${md5(src)}'`) && m1rb.includes(`'${md5(src)}'`), `${name} freeze md5 checked by the M2 rollback post and the M1 rollback pre`);
  ok(m2rb.includes(`is distinct from '${md5(m2Bodies.get(name)!)}'`), `${name}: M2 rollback refuses unless the applied M2 body is live`);
}
const invFreeze = freeze.get("app.snapshot_invoice_issue")!;
for (const col of ["document_settings_version_id", "payment_block_snapshot", "issued_by", "issued_by_name_snapshot"]) {
  ok(invFreeze.includes(`new.${col} := null;`) && invFreeze.includes(`new.${col} is distinct from old.${col}`), `freeze: ${col} null on insert, immutable after`);
}
ok(freeze.get("app.stamp_quotation_settings_version")!.includes("new.document_settings_version_id := null;") && freeze.get("app.stamp_quotation_settings_version")!.includes("raise exception 'document_settings_version_immutable'"), "freeze: quotation version null on insert, immutable after");
ok(m2rb.includes("tgenabled = 'O'") && /both protective triggers must stay attached/.test(m2rb), "M2 rollback post: both triggers attached and enabled");
ok(/only ever run AFTER the\n-- application has been rolled back to a pre-B2 deployment/.test(m2rb), "M2 rollback header: any dropping variant only after a pre-B2 app rollback");

// 15. B2-M4 (Gate P PB-2, 22P02): the audit trigger body differs from M1 only by '::text' on the six changed-field
// appends; guards pin the exact M1 and M4 bodies; the rollback restores the M1 body byte-for-byte. The runtime proof is
// the local Postgres regression (b2_m4_regression_v1.sql: 7/15 RED before M4, 25/25 GREEN after) and Gate P PB-2B.
const auditBody = (text: string) => {
  const m = text.match(/function app\.audit_document_settings_version\(\)[\s\S]*?as \$function\$([\s\S]*?)\$function\$/i);
  assert.ok(m, "audit_document_settings_version body present");
  return m[1];
};
const M4_FIELDS = ["quotation_validity_days", "quotation_default_terms", "invoice_due_days", "invoice_default_payment_terms", "bank_accounts", "owner_attested"];
const m1Audit = auditBody(m1), m4Audit = auditBody(m4), m4rbAudit = auditBody(m4rb);
eq(md5(m1Audit), "07c58244b88fc91f73e59a585c3b8c3c", "M1 audit body md5 = the body applied on Staging");
eq(md5(m4Audit), "ebfac967f28f9581a5e1e232a09c9c51", "M4 audit body md5");
eq(m4rbAudit, m1Audit, "M4 rollback restores the M1 audit body byte-for-byte");
let expectedM4 = m1Audit;
for (const f of M4_FIELDS) {
  ok(m1Audit.includes(`v_changed := v_changed || '${f}';`), `M1 carries the defective untyped append for ${f}`);
  ok(m4Audit.includes(`v_changed := v_changed || '${f}'::text;`), `M4 casts the append for ${f}`);
  expectedM4 = expectedM4.replace(`v_changed := v_changed || '${f}';`, `v_changed := v_changed || '${f}'::text;`);
}
eq(m4Audit, expectedM4, "M4 audit body = M1 body with exactly the six casts and nothing else");
ok(!/v_changed \|\| '[a-z_]+';/.test(m4Audit), "M4: no untyped literal appended to v_changed");
for (const [name, text, want] of [["m4", m4, "ebfac967f28f9581a5e1e232a09c9c51"], ["m4rb", m4rb, "07c58244b88fc91f73e59a585c3b8c3c"]] as const) {
  ok(text.includes("'07c58244b88fc91f73e59a585c3b8c3c'") && text.includes("'ebfac967f28f9581a5e1e232a09c9c51'"), `${name}: guard accepts only the M1 or M4 body`);
  ok(text.includes(`<> '${want}'`) || text.includes(`is distinct from '${want}'`), `${name}: postcondition pins the resulting body`);
  ok(/set local lock_timeout = '5s'/.test(text), `${name}: lock_timeout`);
  ok(/alter function app\.audit_document_settings_version\(\) owner to postgres;/.test(text) && /revoke all on function app\.audit_document_settings_version\(\) from public, anon, authenticated, service_role;/.test(text), `${name}: owner postgres and no EXECUTE grants`);
  ok(/security definer/i.test(text) && /set search_path to ''/i.test(text), `${name}: SECURITY DEFINER with empty search_path`);
  ok(!/^\s*(drop|grant|alter table|create table|truncate|delete|update|insert)\b/im.test(topLevel(text)), `${name}: no DROP/GRANT/table DDL/DML at top level`);
  ok(!/^\s*(begin|commit)\s*;/im.test(text), `${name}: no explicit transaction control`);
}
ok(/always first/.test(m4rb) && /M4 -> M3 -> M2 freeze-only -> M1/.test(m4rb), "M4 rollback header: order M4 -> M3 -> M2 freeze-only -> M1, M4 first");
for (const p of ["supabase/migrations/20261208100000_sfux02_b2_m1_document_settings.sql", "supabase/migrations/20261208110000_sfux02_b2_m2_document_snapshots.sql",
  "supabase/migrations/20261208120000_sfux02_b2_m3_settings_driven_defaults.sql", "docs/security/crm-rbac/20261208100000_sfux02_b2_m1_document_settings.rollback.sql",
  "docs/security/crm-rbac/20261208110000_sfux02_b2_m2_document_snapshots.rollback.sql", "docs/security/crm-rbac/20261208120000_sfux02_b2_m3_settings_driven_defaults.rollback.sql"]) {
  eq(read(p), readBase2(p), `${p} byte-identical to the applied commit 4e838fdb (M1-M3 preserved)`);
}
// 14. N234-2/N314-6 style scan: no account-number-like digit runs in the B2 files (timestamps and hex hashes aside).
const scan: [string, string][] = [...sqlFiles, ["payment-block", read("lib/documents/payment-block.ts")], ["qr-assets", read("lib/documents/qr-assets.ts")], ["document-settings", read("lib/sales/document-settings.ts")], ["action", action], ["page", page], ["form", formTsx], ["contract", read("scripts/sfux02-b2-contract.mts")]];
for (const [name, text] of scan) {
  ok(!(text.match(/(?<![0-9a-f])\d{8,}(?![0-9a-f])/gi) ?? []).some((run) => !/^202[67]/.test(run)), `no account-number-like digit run in ${name}`);
}

console.log(`sfux02-b2 contract: ${checks} checks passed`);
