// SF-UX02 B1 local contract (OWNER-CRM-SFUX02-B-DECISIONS-20261207). No database: it checks the defaults, the
// "Prepared by" rendering (including the golden rule that a document without a snapshot lays out exactly as before),
// and the migration files statically. Database behaviour (SQL defaults, triggers, MYT at 00:30, locks, R1, auth.uid())
// is NOT covered here; it is tested at B1-STAGING.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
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

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");
let checks = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); checks++; };
const eq = (a: unknown, b: unknown, msg: string) => { assert.deepStrictEqual(a, b, msg); checks++; };

const defaults = await import("../lib/sales/document-defaults.ts");
const { layoutQuotationPages } = await import("../lib/documents/quotation-layout.ts");
const { layoutInvoicePages } = await import("../lib/documents/invoice-layout.ts");

// 1. Texts (REQ-04 / REQ-05 verbatim).
eq(defaults.QUOTATION_DEFAULT_TERMS, "TERMS & CONDITIONS:\n\n1. This quotation is valid for 30 days from the date of issue.\n2. Full payment must be made before the commencement of the training.\n3. Registration is confirmed only upon receipt of full payment.\n4. Teras Universal Sdn. Bhd. reserves the right to amend the training schedule if necessary due to unforeseen circumstances.", "REQ-04 verbatim");
eq(md5(defaults.INVOICE_DEFAULT_PAYMENT_TERMS), md5("Payment must be made within 7 days from the invoice date or before the commencement of the training, whichever is earlier. Kindly state the Invoice Number as the payment reference. Registration will only be confirmed upon receipt of full payment. Thank you for choosing Teras Universal Sdn. Bhd."), "REQ-05 verbatim");
ok(!/PAYMENT DETAILS|bank|account|\d{6,}/i.test(defaults.INVOICE_DEFAULT_PAYMENT_TERMS), "N234-2: REQ-05 paragraph only, no payment-details lines");

// 2. Dates (D-B-2 / D-B-4), independent of the machine timezone.
eq(defaults.addDaysIso("2026-12-28", 7), "2027-01-04", "+7 across the year end");
eq(defaults.addDaysIso("2028-02-28", 1), "2028-02-29", "leap day");
eq(defaults.addDaysIso("2026-02-30", 7), "", "impossible date is refused");
eq(defaults.addDaysIso("", 7), "", "empty input stays empty");
eq(defaults.dueDateForInvoiceDate("2026-12-07"), "2026-12-14", "due = invoice date + 7");
eq(defaults.defaultQuotationValidUntil(new Date("2026-12-06T16:30:00Z")), "2027-01-06", "00:30 MYT on 7 Dec counts from 7 Dec, not the UTC 6 Dec");
eq(defaults.defaultQuotationValidUntil(new Date("2026-12-07T15:59:00Z")), "2027-01-06", "23:59 MYT is still 7 Dec");
eq(defaults.QUOTATION_VALIDITY_DAYS, 30, "validity 30");
eq(defaults.INVOICE_DUE_DAYS, 7, "due 7");

// 3. Prepared by (D-B-12/14/15/17).
for (const blank of [null, undefined, "", "   ", "\n\t"]) {
  eq(defaults.preparedByName(blank), null, `blank snapshot ${JSON.stringify(blank)} gives no name`);
  eq(defaults.withPreparedBy("Terms", blank), "Terms", "no snapshot: text unchanged");
  eq(defaults.withPreparedBy(null, blank), null, "no snapshot: null stays null");
}
eq(defaults.withPreparedBy("Terms", "  Nur Aina  "), "Terms\n\nPrepared by: Nur Aina", "name trimmed and appended");
eq(defaults.withPreparedBy(null, "Nur Aina"), "Prepared by: Nur Aina", "line alone when there were no terms");

// 4. Golden (N234-4): without a snapshot every document shape lays out exactly as before.
const quotationShapes = [
  { termsText: null, notes: null },
  { termsText: "This quotation is valid until 06/01/2027.", notes: null },
  { termsText: `This quotation is valid until 06/01/2027.\n\n${defaults.QUOTATION_DEFAULT_TERMS}`, notes: "Short note." },
  { termsText: "This quotation has no expiry date.\n\n" + "Long clause text. ".repeat(80), notes: "Note ".repeat(120) },
];
const item = { id: "i1", description: "Course", quantity: 1, unit: "pax", unit_price: 1, discount: 0, line_total: 1, sort_order: 0, course_name_snapshot: "Course", hrdf_claim: false, package_includes_snapshot: [], packageLabels: [] };
for (const [i, shape] of quotationShapes.entries()) {
  const base = { infoSections: [], items: [item], trainingNotes: false, notes: shape.notes };
  const before = layoutQuotationPages({ ...base, termsText: shape.termsText } as never);
  for (const blank of [null, undefined, " "]) {
    const after = layoutQuotationPages({ ...base, termsText: defaults.withPreparedBy(shape.termsText, blank) } as never);
    eq(JSON.stringify(after), JSON.stringify(before), `quotation shape ${i}: no snapshot = identical pages`);
  }
  const named = layoutQuotationPages({ ...base, termsText: defaults.withPreparedBy(shape.termsText, "Nur Aina") } as never);
  ok(JSON.stringify(named).includes("Prepared by: Nur Aina"), `quotation shape ${i}: Prepared by is laid out`);
}
const invoiceTerms = [
  "Payment is due by 14/12/2026. Please quote the invoice number as the payment reference.\n" + defaults.INVOICE_DEFAULT_PAYMENT_TERMS,
  "Please contact TERAS UNIVERSAL SDN. BHD. for official bank transfer details. Quote the invoice number as the payment reference. Invoice: INV-2026-0001.",
  "This invoice has been paid in full.",
  "Clause. ".repeat(300),
];
for (const [i, termsText] of invoiceTerms.entries()) {
  const base = { items: [item], billTo: ["Billing Name", null, null, "Address line"], hasTraining: false, trainingText: null, showTax: false, paymentCount: 0, notes: null };
  const before = layoutInvoicePages({ ...base, termsText } as never);
  const after = layoutInvoicePages({ ...base, termsText: defaults.withPreparedBy(termsText, null) } as never);
  eq(JSON.stringify(after), JSON.stringify(before), `invoice shape ${i}: no snapshot = identical pages`);
  const named = layoutInvoicePages({ ...base, termsText: defaults.withPreparedBy(termsText, "Nur Aina") } as never);
  ok(JSON.stringify(named).includes("Prepared by: Nur Aina"), `invoice shape ${i}: Prepared by is laid out`);
}

// 5. Wiring in the pages.
const quotationPdf = read("app/admin/quotation-pdf/[id]/page.tsx");
const invoicePdf = read("app/admin/invoice-pdf/[id]/page.tsx");
const receiptPdf = read("app/admin/receipt-pdf/[id]/page.tsx");
ok(quotationPdf.includes("termsText: withPreparedBy(q.terms || q.notes || q.valid_until ? termsText : null, q.prepared_by_name_snapshot)"), "quotation PDF: Prepared by closes the terms block");
ok(/const termsText = withPreparedBy\(paymentMode === "payable"[\s\S]*?, inv\.prepared_by_name_snapshot\);/.test(invoicePdf), "invoice PDF: Prepared by closes the terms block in every payment mode");
ok(receiptPdf.includes("...(preparedBy ? [{ label: \"Prepared By\", value: preparedBy }] : [])") && receiptPdf.includes("preparedByName(row.prepared_by_name_snapshot)"), "receipt PDF: 4th identity row only with a snapshot");
const newQuotation = read("app/admin/(protected)/sales/quotations/new/page.tsx");
// SF-UX02 B2 (D-B2-3/9): the REQ-04 text and +30 / +7 now come from Document Settings, falling back to these B1
// constants while no version is saved (checked in sfux02-b2-contract.mts).
ok(newQuotation.includes("valid_until: defaultQuotationValidUntil(new Date(), defaults.quotationValidityDays),") && newQuotation.includes("terms: defaults.quotationDefaultTerms,"), "new quotation: settings-driven REQ-04 and MYT validity defaults");
const draftForm = read("app/admin/(protected)/invoices/[id]/InvoiceDraftForm.tsx");
ok(draftForm.includes("dueDateForInvoiceDate(event.currentTarget.value, dueDays)") && draftForm.includes("value={dueDate}"), "invoice draft: due date follows the invoice date (N227-5)");
ok(draftForm.includes("Shorten it if the training starts earlier."), "invoice draft: N234-1 hint");
ok(read("app/admin/(protected)/sales/quotations/[id]/page.tsx").includes("preparedByName(q.prepared_by_name_snapshot) &&"), "quotation detail: Prepared by only with a snapshot");
ok(read("app/admin/(protected)/invoices/[id]/page.tsx").includes("preparedByName(inv.prepared_by_name_snapshot) &&"), "invoice detail: Prepared by only with a snapshot");
ok(!read("lib/documents/company.ts").includes("Prepared"), "SEC-OBS-DOCPATH-01: company.ts untouched");

// 6. Migrations, statically.
const m1 = read("supabase/migrations/20261207100000_sfux02_b1_m1_myt_dates_invoice_terms.sql");
const m1rb = read("docs/security/crm-rbac/20261207100000_sfux02_b1_m1_myt_dates_invoice_terms.rollback.sql");
const m2 = read("supabase/migrations/20261207110000_sfux02_b1_m2_document_attribution.sql");
const m2rb = read("docs/security/crm-rbac/20261207110000_sfux02_b1_m2_document_attribution.rollback.sql");
for (const [name, text] of [["m1", m1], ["m1rb", m1rb], ["m2", m2], ["m2rb", m2rb]] as const) ok(!text.includes("\r"), `${name}: LF only`);

function functions(text: string) {
  const out = new Map<string, { def: string; src: string }>();
  for (const m of text.matchAll(/CREATE OR REPLACE FUNCTION (public\.\w+)\([\s\S]*?AS \$function\$([\s\S]*?)\$function\$/g)) {
    out.set(m[1], { def: `${m[0]}\n`, src: m[2] });
  }
  return out;
}
const pre = functions(m1rb);
const post = functions(m1);
// pg_get_functiondef output = the CREATE text through "$function$\n"; prosrc = the text between the markers.
eq(md5(pre.get("public.create_invoice_from_quotation_unguarded")!.def), "7aaa03468ec534b3f0f63cb53a702caa", "rollback restores the reviewed invoice function byte for byte");
eq(md5(pre.get("public.create_invoice_from_quotation_unguarded")!.src), "5d4673195eb33afbdc97d240480920e5", "rollback invoice prosrc = reviewed s_md5");
eq(md5(pre.get("public.create_quotation_revision")!.def), "9212ddfa8137355b15adb747e757c5bc", "rollback restores the reviewed revision function byte for byte");
eq(md5(pre.get("public.create_quotation_revision")!.src), "b924a93b2e97d77b248961d4c3feb858", "rollback revision prosrc = reviewed s_md5");
const invPost = post.get("public.create_invoice_from_quotation_unguarded")!.src;
const revPost = post.get("public.create_quotation_revision")!.src;
eq(invPost, pre.get("public.create_invoice_from_quotation_unguarded")!.src.replace("v_quotation.notes, v_quotation.terms, v_actor", `v_quotation.notes, '${defaults.INVOICE_DEFAULT_PAYMENT_TERMS}', v_actor`), "M1 changes only the payment_terms value (D-B-5), to the app's REQ-05 constant");
eq(revPost, pre.get("public.create_quotation_revision")!.src.replace("v_next, s.id, s.valid_until, s.currency", "v_next, s.id, ((now() at time zone 'Asia/Kuala_Lumpur')::date + 30), s.currency"), "M1 changes only the revision validity (D-B-2)");
const invPostMd5 = md5(invPost);
const revPostMd5 = md5(revPost);
for (const [name, text] of [["m1 post", m1], ["m1 rollback pre", m1rb], ["m2 pre", m2]] as const) {
  ok(text.includes(`'${invPostMd5}'`) && text.includes(`'${revPostMd5}'`), `${name}: carries the computed post-M1 s_md5 values`);
}
for (const v of ["7aaa03468ec534b3f0f63cb53a702caa", "5d4673195eb33afbdc97d240480920e5", "9212ddfa8137355b15adb747e757c5bc", "b924a93b2e97d77b248961d4c3feb858", "'341a58ca'", "'dd8ce70f'", "'search_path=public, app'", "'search_path=pg_catalog, public, app;lock_timeout=15s'", "is distinct from 'CURRENT_DATE'", "is distinct from '(CURRENT_DATE + 30)'"]) {
  ok(m1.includes(v), `M1 precondition carries ${v}`);
}
for (const expr of ["md5(pg_get_functiondef(p.oid))", "md5(replace(p.prosrc, chr(13), ''))", "left(md5(coalesce(array_to_string(p.proacl, ',')", "(length(p.prosrc) - length(replace(p.prosrc, 'app.can_module(', ''))) / length('app.can_module(')", "coalesce(array_to_string(p.proconfig, ';'), 'none')"]) {
  ok(m1.includes(expr) && m2.includes(expr), `N232-2 reviewer expression verbatim in M1 and M2: ${expr}`);
}
ok(m1.indexOf("$b1m1_pre$") < m1.indexOf("alter table") && m1.indexOf("alter table") < m1.indexOf("CREATE OR REPLACE") && m1.lastIndexOf("$b1m1_post$") > m1.lastIndexOf("grant execute"), "M1 order: pre, defaults, functions, re-assert, post");
for (const s of ["alter function public.create_invoice_from_quotation_unguarded(uuid) owner to postgres;", "alter function public.create_invoice_from_quotation_unguarded(uuid) security definer;", "revoke all on function public.create_invoice_from_quotation_unguarded(uuid) from public, anon, authenticated, service_role;", "alter function public.create_quotation_revision(uuid, uuid) set lock_timeout to '15s';", "grant execute on function public.create_quotation_revision(uuid, uuid) to authenticated;"]) {
  ok(m1.includes(s) && m1rb.includes(s), `owner/secdef/config/ACL re-asserted in M1 and its rollback: ${s}`);
}
ok(m1.includes("set default ((now() at time zone 'Asia/Kuala_Lumpur')::date)") && m1.includes("set default (((now() at time zone 'Asia/Kuala_Lumpur')::date) + 7)"), "M1: MYT column defaults, due + 7");
ok(m1rb.includes("set default CURRENT_DATE;") && m1rb.includes("set default (CURRENT_DATE + 30);"), "M1 rollback restores the UTC defaults");
for (const t of ["sales_quotations", "invoices", "receipts"]) {
  ok(m2.includes(`alter table public.${t} add column if not exists prepared_by_name_snapshot text;`), `M2 adds the snapshot column to ${t} (guarded)`);
  ok(m2.includes(`create trigger trg_stamp_document_creator before insert on public.${t}`) && m2.includes(`create trigger trg_guard_document_attribution before update on public.${t}`), `M2 triggers on ${t}`);
}
ok(/create function app\.stamp_document_creator\(\)[\s\S]*?security definer\s+set search_path to ''/.test(m2), "stamp: SECURITY DEFINER, empty search_path");
ok(m2.includes("new.created_by := v_uid;") && m2.includes("new.prepared_by_name_snapshot := null;") && m2.includes("nullif(btrim(p.full_name), '')"), "stamp: auth.uid() wins, client snapshot ignored, blank name = null");
ok(m2.includes("new.created_by is distinct from old.created_by") && m2.includes("new.prepared_by_name_snapshot is distinct from old.prepared_by_name_snapshot") && m2.includes("'document_attribution_immutable'"), "guard: attribution immutable on update");
ok(m2.includes("revoke all on function app.stamp_document_creator() from public, anon, authenticated, service_role;") && m2.includes("revoke all on function app.guard_document_attribution() from public, anon, authenticated, service_role;"), "M2: new functions not executable by API roles");
ok(m2.includes("to_regprocedure('app.stamp_document_creator()') is not null") && m2.includes("tgname in ('trg_stamp_document_creator', 'trg_guard_document_attribution')"), "M2: new objects checked absent first");
ok(m2.includes("'ea3ecd03a2e7c23719cfa04f2224daa7'") && m2.includes("'c01b4557414f7e80c974b862e31805bd'") && m2.includes("'6e82f26ffb29a64fb249d30e32a276b6'") && m2.includes("'6f65dd3a4094b46aa9d40b1b0e5a1e52'"), "M2: both existing guards pinned before and after");
ok(!/^\s*(create or replace function app\.(guard_quotation_lifecycle|enforce_invoice_financial_immutability)|drop table|drop column|truncate|delete from|update public\.)/im.test(m2), "M2: no rebuild of existing guards, no drop/delete/update");
ok(!/^\s*alter table [^\n]* drop column/im.test(m2rb), "M2 rollback keeps the columns (drop only as a commented, separately approved step)");
// N234-2: no payment-details vocabulary and no long digit runs (other than 2026/2027 migration timestamps) in the B1 files.
for (const [name, text] of [["m1", m1], ["m1rb", m1rb], ["m2", m2], ["m2rb", m2rb], ["defaults", read("lib/sales/document-defaults.ts")]] as const) {
  ok(!/\bbank\b|\baccount\b/i.test(text), `N234-2: no payment-details vocabulary in ${name}`);
  ok(!(text.match(/(?<![0-9a-f])\d{8,}(?![0-9a-f])/gi) ?? []).some((run) => !/^202[67]/.test(run)), `N234-2: no account-number-like digit run in ${name}`);
}

console.log(`sfux02-b1 contract: ${checks} checks passed`);
