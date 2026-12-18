import { notFound } from "next/navigation";
import { requireModuleAccess, requireRole } from "../../../../lib/auth/session";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { DocumentPrintController } from "../../../../components/admin/documents/DocumentPrintController";
import { PAYMENT_PROVIDER_LABELS, type InvoiceRow, type InvoiceItemRow, type InvoicePaymentRow } from "../../../../lib/sales/invoices";
import { DocumentFooter, DocumentHeader } from "../../../../components/admin/documents/DocumentHeader";
import { COMPANY_DOCUMENT_CONFIG, invoicePaymentTerms, paymentInstructions } from "../../../../lib/documents/company";
import { parseQuotationTrainingDetails } from "../../../../lib/documents/quotation-training-details";
import { INVOICE_LINE, layoutInvoicePages, type InvoiceFinalBlock } from "../../../../lib/documents/invoice-layout";
import { INVOICE_SETTLED_TERMS, invoicePaymentMode } from "../../../../lib/documents/invoice-payment-mode";
import { formatMalaysiaShortDate } from "../../../../lib/date-time";
import { withPreparedBy } from "../../../../lib/sales/document-defaults";
import { parsePaymentBlockSnapshot, type PaymentBlockAccount } from "../../../../lib/documents/payment-block";
import { parseSponsorshipSnapshot, sponsorshipSnapshotLines } from "../../../../lib/sales/sponsorships";

export const metadata = { title: "Invoice PDF — TERAS UNIVERSAL", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const SANS = "Montserrat, Poppins, Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif";

function fmt(n: number) {
  return `RM ${Number(n).toLocaleString("en-MY", { minimumFractionDigits: 2 })}`;
}
// SF-FT02 W3 B4: Malaysia calendar day (the old toLocaleDateString had no timeZone, so a payment made after midnight
// in Malaysia printed the previous UTC day).
function fmtDate(d: string | null) {
  return formatMalaysiaShortDate(d);
}

/** SF-FT02 W3 (N-5): a failed read must not render as a blank or partial invoice; the detail goes to the server log only. */
function readFailed(step: string, invoiceId: string, error: { code?: string } | null): never {
  console.error("Invoice PDF read failed", { step, invoiceId, code: error?.code ?? null });
  throw new Error("The invoice could not be loaded. Reload the page and try again.");
}

function taxDisplayLabel(label: string | null, rate: number) {
  const base = label?.trim() || "SST";
  return rate > 0 ? `${base} (${rate}%)` : base;
}

/**
 * Phase 2E fix: the amount actually received for a payment row -- `amount`
 * for manual payments (there is no separate verified concept for those),
 * but `verified_amount` for a successful ToyyibPay row, since `amount` is
 * only ever the originally-requested bill amount and can legitimately
 * differ from what the provider actually confirmed (see the underpayment
 * defect this was written to fix). enforce_toyyibpay_attempt_transition
 * already guarantees verified_amount is non-null on every successful
 * toyyibpay row, so the null branch below should be unreachable -- if it
 * ever fires, that's a real data-integrity problem, not a missing amount
 * to paper over by falling back to the unverified requested amount.
 */
function receivedAmount(p: InvoicePaymentRow): number {
  if (p.payment_provider !== "toyyibpay") return p.amount;
  if (p.verified_amount === null) {
    throw new Error(`Invoice PDF data-integrity error: successful ToyyibPay payment ${p.id} has no verified_amount.`);
  }
  return p.verified_amount;
}

/**
 * Print / PDF view — same architecture as /admin/cert-pdf/[id]: outside the
 * (protected) shell (no sidebar) but still under /admin (middleware-
 * protected) and module-gated. Server-rendered HTML + browser print-to-PDF,
 * no PDF library — this codebase has none and the certificate module
 * already proves this path works reliably. Only issued (or later-status)
 * invoices render here; a draft has no frozen totals worth printing yet.
 */
export default async function InvoicePdfPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("editor");
  await requireModuleAccess("invoices");
  const { id } = await params;
  const supabase = await createSupabaseServerClient();

  const { data: invoice, error: invoiceError } = await supabase.from("invoices").select("*").eq("id", id).maybeSingle();
  if (invoiceError) readFailed("invoice", id, invoiceError);
  if (!invoice) notFound();
  const inv = invoice as InvoiceRow;
  if (inv.status === "draft") notFound();

  const { data: quotation, error: quotationError } = await supabase.from("sales_quotations").select("*").eq("id", inv.quotation_id).maybeSingle();
  if (quotationError) readFailed("quotation", id, quotationError);
  const training = parseQuotationTrainingDetails((quotation as { training_details?: unknown } | null)?.training_details);
  // SF-UX02 C3 (D3): a replacement invoice names the invoice it replaces; the original keeps its own number unchanged.
  const { data: replacesRow, error: replacesError } = inv.replaces_invoice_id
    ? await supabase.from("invoices").select("invoice_no").eq("id", inv.replaces_invoice_id).maybeSingle()
    : { data: null, error: null };
  if (replacesError) readFailed("replaces", id, replacesError);
  const replacesNo = (replacesRow as { invoice_no: string } | null)?.invoice_no ?? null;
  const showTax = inv.sst_applicable === true || (inv.sst_applicable === null && Number(inv.tax_amount) > 0);
  const taxLabel = taxDisplayLabel(inv.tax_label_snapshot, Number(inv.tax_rate));
  const { data: itemRows, error: itemsError } = await supabase.from("invoice_items").select("*").eq("invoice_id", id).order("sort_order");
  if (itemsError) readFailed("items", id, itemsError);
  const items = (itemRows ?? []) as InvoiceItemRow[];
  const { data: paymentRows, error: paymentsError } = await supabase.from("invoice_payments").select("*").eq("invoice_id", id).order("created_at", { ascending: true });
  if (paymentsError) readFailed("payments", id, paymentsError);
  // "Payments Received" must only ever list successful payments -- a
  // pending ToyyibPay attempt (paid_at is null, per Phase 2A's corrected
  // semantics) has not been received and must never appear on a printed
  // invoice as if it had.
  const payments = ((paymentRows ?? []) as InvoicePaymentRow[]).filter((p) => p.status === "successful");

  // DOC-3: papers are laid out from calibrated, conservative heights (lib/documents/invoice-layout.ts), so the
  // number of printed A4 sheets equals pageCount and "Page X of Y". Terms and notes flow across papers line by line.
  // SF-FT02 W3 B3: the payment block and the payment term follow the invoice state (lib/documents/invoice-payment-mode.ts).
  // Only a payable invoice carries the QR, the bank details and "Payment is due by"; a paid, cancelled or inconsistent
  // invoice carries a status sentence instead, and its free-text payment terms (which can hold bank details) are left
  // off, while every amount, the payment history and the notes stay as they were.
  // SF-UX02 B2: the payment block frozen at issue. null (pre-B2) and {"v":0} print the existing block (v0) exactly as
  // before; a snapshot that fails validation prints no payment details at all (fail closed, like "withheld").
  const paymentBlock = parsePaymentBlockSnapshot(inv.payment_block_snapshot);
  const basePaymentMode = invoicePaymentMode(inv);
  const paymentMode = basePaymentMode === "payable" && paymentBlock.version === "invalid" ? "withheld" : basePaymentMode;
  // SF-UX02 D-B-14: "Prepared by" closes the terms block; no snapshot = the block is exactly as before (D-B-15).
  const termsText = withPreparedBy(paymentMode === "payable"
    ? [invoicePaymentTerms(inv.due_date, fmtDate), inv.payment_terms?.trim() ?? ""].filter(Boolean).join("\n")
    : paymentMode === "withheld" ? paymentInstructions(inv.invoice_no) : INVOICE_SETTLED_TERMS[paymentMode], inv.prepared_by_name_snapshot);
  // SF-UX02 D1: only a valid v1 sponsorship snapshot prints the references section; NULL (pre-D1), {"v":0} and an
  // unreadable snapshot print the invoice exactly as before. No amount is printed.
  const sponsorshipSnapshot = parseSponsorshipSnapshot(inv.sponsorship_snapshot);
  const sponsorshipLines = sponsorshipSnapshot.version === 1 ? sponsorshipSnapshotLines(sponsorshipSnapshot.commitments) : null;
  const pages = layoutInvoicePages({
    items,
    billTo: [inv.billing_name, inv.billing_company, inv.billing_registration_no ? `Reg. No. ${inv.billing_registration_no}` : null, inv.billing_address, inv.training_service_address_snapshot ? `Training / Service Address: ${inv.training_service_address_snapshot}` : null, inv.billing_email, inv.billing_phone],
    hasTraining: Boolean(training),
    trainingText: training ? { programme: training.programme.course_name_snapshot, venue: training.venue.name || (training.venue.type === "teras_hq" ? "TERAS HQ" : "In-House") } : null,
    showTax,
    paymentCount: payments.length,
    termsText,
    notes: inv.notes,
    sponsorshipLines,
  });
  const pageCount = pages.length;
  // SF-UX02 B2 (v1): up to two accounts frozen at issue, each with its full number; the allow-listed QR only beside the
  // Maybank account it was confirmed for. The frame, corners and sizes are the v0 ones, so the closing reservation holds.
  const renderPayableAccounts = (accounts: PaymentBlockAccount[]) => {
    const qr = accounts.find((account) => account.qr)?.qr ?? null;
    return (
      <div><h2 className="inv-pdf-section-title">Payment Instructions</h2><div className={`inv-pdf-payment-instructions${qr ? "" : " inv-pdf-payment-instructions-noqr"}`}>
        {qr && <div className="inv-pdf-payment-qr-column"><span className="inv-pdf-payment-qr-frame"><img className="inv-pdf-payment-qr" src={qr.path} alt="Official TERAS Universal DuitNow QR for customer payment" /><i className="inv-pdf-payment-qr-corner tl" /><i className="inv-pdf-payment-qr-corner tr" /><i className="inv-pdf-payment-qr-corner bl" /><i className="inv-pdf-payment-qr-corner br" /></span><div className="inv-pdf-payment-qr-label"><span className="inv-pdf-payment-qr-scan">Scan to Pay</span><span className="inv-pdf-payment-qr-brand">{COMPANY_DOCUMENT_CONFIG.invoicePaymentQr.qrLabel}</span></div></div>}
        <div className="inv-pdf-payment-details">
          {accounts.map((account) => <div key={account.bankCode}><small>{account.bankLabel}</small><strong className="inv-pdf-payment-account-number">{account.accountNumber}</strong><div>{account.accountHolder}</div></div>)}
          <div className="inv-pdf-payment-reference"><small>Payment Reference</small>Please use Invoice No. {inv.invoice_no} as your payment reference.</div>
        </div>
      </div></div>
    );
  };
  const renderItems = (rows: InvoiceItemRow[]) => (
    <table className="inv-pdf-table" style={{ marginBottom: 16 }}>
      <thead>
        <tr style={{ background: "#f3f5f9", textAlign: "left" }}>
          <th style={{ padding: "8px 6px" }}>Description</th>
          <th style={{ padding: "8px 6px", textAlign: "right" }}>Qty</th>
          <th style={{ padding: "8px 6px", textAlign: "right" }}>Unit</th>
          <th style={{ padding: "8px 6px", textAlign: "right" }}>Unit Price</th>
          <th style={{ padding: "8px 6px", textAlign: "right" }}>Discount</th>
          <th style={{ padding: "8px 6px", textAlign: "right" }}>Line Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((item) => (
          <tr key={item.id} style={{ borderBottom: "1px solid #eef1f6" }}>
            <td style={{ padding: "8px 6px" }}><strong>{item.course_name_snapshot || ""}</strong>{item.course_name_snapshot && <br />}{item.description}{item.package_includes_snapshot?.length > 0 && <div style={{ color: "#667085", fontSize: 11, marginTop: 4, lineHeight: `${INVOICE_LINE.itemPackage}px` }}>Package includes: {item.package_includes_snapshot.map((entry) => String(entry.label ?? "")).filter(Boolean).join(" · ")}</div>}</td>
            <td style={{ padding: "8px 6px", textAlign: "right" }}>{item.quantity}</td>
            <td style={{ padding: "8px 6px", textAlign: "right" }}>{item.unit}</td>
            <td style={{ padding: "8px 6px", textAlign: "right" }}>{fmt(item.unit_price)}</td>
            <td style={{ padding: "8px 6px", textAlign: "right" }}>{fmt(item.discount)}</td>
            <td style={{ padding: "8px 6px", textAlign: "right" }}>{fmt(item.line_total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="inv-pdf-shell" style={{ background: "#eef1f6", minHeight: "100vh", padding: 20, fontFamily: SANS }}>
      <style>{`
        @page { size: A4 portrait; margin: 0; }
        .teras-document-header { display: flex; justify-content: space-between; gap: 28px; border-bottom: 3px solid #0B3A63; padding-bottom: 16px; margin-bottom: 16px; }
        .teras-document-brand { min-width: 0; }
        /* INVOICE-A1: one paper geometry on screen and in print (the printed logo width), so the preview equals the sheet. */
        .teras-document-logo { width: 118px; height: auto; object-fit: contain; object-position: left center; }
        .teras-document-company { margin-top: 7px; color: #0B3A63; font-size: 10px; font-weight: 700; letter-spacing: 1px; }
        .teras-document-registration, .teras-document-address { color: #667085; font-size: 10px; line-height: 1.45; }
        .teras-document-registration { margin-top: 4px; }
        .teras-document-address { max-width: 290px; margin-top: 5px; }
        .teras-document-contact { margin-top: 3px; color: #667085; font-size: 9px; line-height: 1.35; white-space: nowrap; }
        .teras-document-identity { text-align: right; }
        .teras-document-title { color: #0B3A63; font-size: 25px; font-weight: 800; letter-spacing: 2px; }
        .teras-document-meta { display: grid; gap: 5px; margin-top: 10px; color: #667085; font-size: 11px; }
        .teras-document-meta-row { display: grid; grid-template-columns: 1fr auto; gap: 22px; }
        .teras-document-meta-row strong { color: #1a2233; }
        /* DOC-3: app/globals.css "body:has(.teras-admin) section { padding-block: 86px }" (specificity 0,1,2) added 172px to
           every invoice section on screen and in print; two classes (0,2,0) restore the designed spacing. */
        .inv-pdf-page .inv-pdf-section { margin: 11px 0; padding: 6px 0 0; border-top: 1px solid #d9e1ea; }
        .inv-pdf-section-title { margin: 0 0 8px; color: #0B3A63; font-size: 10px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; }
        .inv-pdf-head-row { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 16px; font-size: 12.5px; align-items: start; }
        .inv-pdf-summary { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 12px; }
        .inv-pdf-summary > div { padding: 9px 11px; border: 1px solid #e3e9f0; }
        .inv-pdf-summary small { display: block; margin-bottom: 4px; color: #667085; font-size: 10px; text-transform: uppercase; }
        .inv-pdf-summary-beside .inv-pdf-summary > div { line-height: ${INVOICE_LINE.summary}px; }
        .inv-pdf-summary-beside small { line-height: 13px; }
        .inv-pdf-summary-wide { grid-column: 1 / -1; }
        .inv-pdf-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12px; font-variant-numeric: tabular-nums; }
        .inv-pdf-table th { padding: 8px 6px; background: #0B3A63; color: white; text-align: left; }
        .inv-pdf-table td { padding: 8px 6px; border-bottom: 1px solid #d9e1ea; vertical-align: top; line-height: ${INVOICE_LINE.item}px; }
        .inv-pdf-bill-to { line-height: ${INVOICE_LINE.billTo}px; }
        .inv-pdf-terms { white-space: pre-wrap; font-size: 12px; line-height: ${INVOICE_LINE.terms}px; }
        .inv-pdf-notes { white-space: pre-wrap; margin-top: 10px; font-size: 11.5px; line-height: ${INVOICE_LINE.notes}px; color: #667085; }
        .inv-pdf-table th:not(:first-child), .inv-pdf-table td:not(:first-child) { text-align: right; }
        .inv-pdf-table th:first-child, .inv-pdf-table td:first-child { width: 48%; }
        .inv-pdf-table th:nth-child(2), .inv-pdf-table td:nth-child(2) { width: 7%; }
        .inv-pdf-table th:nth-child(3), .inv-pdf-table td:nth-child(3) { width: 10%; }
        .inv-pdf-table th:nth-child(n+4), .inv-pdf-table td:nth-child(n+4) { white-space: nowrap; }
        .inv-pdf-table th:nth-child(4), .inv-pdf-table td:nth-child(4) { width: 13%; }
        .inv-pdf-table th:nth-child(5), .inv-pdf-table td:nth-child(5) { width: 11%; }
        .inv-pdf-table th:nth-child(6), .inv-pdf-table td:nth-child(6) { width: 11%; }
        .inv-pdf-total { font-size: 14px; font-weight: 800; color: #0B3A63; border-top: 2px solid #0B3A63; border-bottom: 2px solid #D4AF37; }
        .inv-pdf-balance { display: flex; justify-content: space-between; gap: 16px; padding: 10px 12px; background: #f5f8fb; border-left: 4px solid #D4AF37; font-size: 15px; font-weight: 800; color: #0B3A63; }
        .inv-pdf-closing { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; align-items: start; break-inside: avoid; page-break-inside: avoid; }
        .inv-pdf-closing-totals { display: flex; justify-content: flex-end; }
        .inv-pdf-payment-instructions { display: grid; grid-template-columns: 38mm 1fr; gap: 12px; align-items: center; break-inside: avoid; page-break-inside: avoid; color: #1a2233; }
        .inv-pdf-payment-qr-column { display: grid; justify-items: center; gap: 4px; }
        /* SF-FT02 W3 B3: the ORIGINAL ruby payment QR asset, unchanged (700 x 699 px, symbol 604 px wide). 32.45mm of image =
           a 28mm printed symbol (module ~0.76mm); the height keeps the asset's own ratio. The 1mm white padding takes the
           quiet zone from ~3 to ~4 modules; the gold corners sit outside it. Smaller than the former 36mm image, so the
           196px closing reservation in lib/documents/invoice-layout.ts still holds. */
        .inv-pdf-payment-qr-frame { position: relative; display: block; margin-top: 6px; line-height: 0; }
        .inv-pdf-payment-qr { display: block; box-sizing: content-box; width: 32.45mm; height: auto; aspect-ratio: 700 / 699; padding: 1mm; background: #fff; }
        .inv-pdf-payment-qr-corner { position: absolute; width: 3.2mm; height: 3.2mm; border: 0 solid #D4AF37; }
        .inv-pdf-payment-qr-corner.tl { left: -0.7mm; top: -0.7mm; border-left-width: 0.5mm; border-top-width: 0.5mm; }
        .inv-pdf-payment-qr-corner.tr { right: -0.7mm; top: -0.7mm; border-right-width: 0.5mm; border-top-width: 0.5mm; }
        .inv-pdf-payment-qr-corner.bl { left: -0.7mm; bottom: -0.7mm; border-left-width: 0.5mm; border-bottom-width: 0.5mm; }
        .inv-pdf-payment-qr-corner.br { right: -0.7mm; bottom: -0.7mm; border-right-width: 0.5mm; border-bottom-width: 0.5mm; }
        .inv-pdf-payment-qr-label { display: grid; justify-items: center; gap: 1px; line-height: 1.15; text-align: center; }
        .inv-pdf-payment-qr-scan { color: #0B3A63; font-size: 9px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
        .inv-pdf-payment-qr-brand { color: #667085; font-size: 7.5px; font-weight: 600; }
        .inv-pdf-settled { display: grid; gap: 6px; padding: 12px 14px; border-left: 4px solid #D4AF37; background: #f5f8fb; color: #1a2233; font-size: 11.5px; line-height: 1.45; }
        .inv-pdf-settled-mark { justify-self: start; padding: 3px 10px; border: 1.5px solid currentColor; border-radius: 3px; font-size: 12px; font-weight: 800; letter-spacing: .12em; color: #0B3A63; }
        .inv-pdf-settled-cancelled { border-left-color: #B42318; background: #fdf3f2; }
        .inv-pdf-settled-cancelled .inv-pdf-settled-mark { color: #B42318; }
        .inv-pdf-settled-withheld { border-left-color: #98A2B3; }
        .inv-pdf-page[data-payment-mode="cancelled"] .teras-document-title::after { content: "CANCELLED"; display: inline-block; margin-left: 10px; padding: 2px 8px; border: 1.5px solid #B42318; border-radius: 3px; color: #B42318; font-size: 12px; font-weight: 800; letter-spacing: .14em; vertical-align: middle; }
        .inv-pdf-balance-void { background: #f2f4f7; border-left-color: #98A2B3; color: #475467; }
        .inv-pdf-balance-void span:last-child { white-space: nowrap; }
        .inv-pdf-payment-details { display: grid; gap: 9px; font-size: 11.5px; line-height: 15px; }
        .inv-pdf-payment-details small { display: block; margin-bottom: 2px; color: #667085; font-size: 9px; text-transform: uppercase; letter-spacing: .4px; }
        .inv-pdf-payment-reference { margin-top: 3px; color: #0B3A63; font-weight: 700; }
  .inv-pdf-replaces-reference { margin-top: 6px; color: #667085; font-size: 11px; text-align: right; }
        .inv-pdf-payment-details strong { color: #1a2233; }
        /* SF-UX02 B2: a v1 block without any QR (e.g. CIMB only) uses the full width for the account details. */
        .inv-pdf-payment-instructions-noqr { grid-template-columns: 1fr; }
        .inv-pdf-payment-account-number { font-variant-numeric: tabular-nums; letter-spacing: .02em; }
        .inv-pdf-continuation-header { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #0B3A63; padding-bottom: 10px; margin-bottom: 18px; }
        .inv-pdf-continuation-logo { width: 72px; height: auto; object-fit: contain; }
        .inv-pdf-continuation-title { color: #0B3A63; font-size: 15px; font-weight: 800; letter-spacing: 1.5px; }
        .teras-document-running-footer { position: absolute; bottom: 22px; left: 56px; right: 56px; padding-top: 8px; border-top: 1px solid #d9e1ea; background: #fff; color: #667085; font-size: 8px; display: flex; justify-content: space-between; gap: 12px; }
        @media print {
          html, body { margin: 0 !important; padding: 0 !important; }
          .inv-pdf-shell { padding: 0 !important; min-height: 0 !important; background: #fff !important; }
          .inv-pdf-page { width: 210mm !important; min-height: 297mm !important; padding: 48px 56px 72px !important; box-shadow: none !important; margin: 0 !important; }
          .teras-document-logo { width: 118px; }
          .teras-document-header, .inv-pdf-summary, .inv-pdf-total, .inv-pdf-balance, .inv-pdf-payment-instructions, .inv-pdf-closing { break-inside: avoid; page-break-inside: avoid; }
          .inv-pdf-table thead { display: table-header-group; }
          .inv-pdf-table tr { break-inside: avoid; page-break-inside: avoid; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .loading-screen, [data-print-hide] { display: none !important; }
        }
      `}</style>
      <DocumentPrintController paperSelector=".inv-pdf-page" documentLabel="Invoice" verifyA4Fit />
      {pages.map((page, pageIndex) => {
        const pageItems = page.items;
        const isFirstPage = pageIndex === 0;
        const isLastPage = pageIndex === pageCount - 1;
        return (
          <div key={pageIndex} className="inv-pdf-page" data-payment-mode={paymentMode} style={{ width: 794, minHeight: 1123, margin: "0 auto", background: "#fff", boxShadow: "0 0 0 1px rgba(0,0,0,.06)", padding: "48px 56px 72px", boxSizing: "border-box", color: "#1a2233", position: "relative", breakAfter: isLastPage ? "auto" : "page", pageBreakAfter: isLastPage ? "auto" : "always" }}>
            {isFirstPage && <>
              <DocumentHeader type="INVOICE" identity={[{ label: "Invoice No.", value: inv.invoice_no }, { label: "Invoice Date", value: fmtDate(inv.invoice_date) }, { label: "Due Date", value: fmtDate(inv.due_date) }, { label: "Quotation Ref.", value: quotation?.quotation_no ?? "—" }]} />
              {replacesNo && <div className="inv-pdf-replaces-reference">Replaces Invoice No. {replacesNo} (voided for revision).</div>}
            </>}
            {page.billTo?.mode === "full" && <>
              <div className="inv-pdf-head-row">
                <div className="inv-pdf-bill-to">
                  <div style={{ fontSize: 11, color: "#667085", textTransform: "uppercase", marginBottom: 4 }}>Bill To</div>
                  <div style={{ fontWeight: 700 }}>{inv.billing_name}</div>
                  {inv.billing_company && <div>{inv.billing_company}</div>}
                  {inv.billing_registration_no && <div style={{ color: "#667085" }}>Reg. No. {inv.billing_registration_no}</div>}
                  {inv.billing_address && <div style={{ whiteSpace: "pre-wrap" }}>{inv.billing_address}</div>}
                  {inv.training_service_address_snapshot && <div style={{ marginTop: 6, whiteSpace: "pre-wrap", color: "#667085" }}>Training / Service Address: {inv.training_service_address_snapshot}</div>}
                  {inv.billing_email && <div>{inv.billing_email}</div>}
                  {inv.billing_phone && <div>{inv.billing_phone}</div>}
                </div>
                {page.training === "beside" && training && <div className="inv-pdf-summary-beside"><h2 className="inv-pdf-section-title">Training / Programme Summary</h2><div className="inv-pdf-summary"><div className="inv-pdf-summary-wide"><small>Programme</small><strong>{training.programme.course_name_snapshot}</strong></div><div><small>Training Dates</small>{training.programme.start_date || "—"} → {training.programme.end_date || "—"}</div><div><small>Participants</small>{training.participants.count} Pax{training.participants.tbc ? " (TBC)" : ""}</div><div className="inv-pdf-summary-wide"><small>Venue</small>{training.venue.name || (training.venue.type === "teras_hq" ? "TERAS HQ" : "In-House")}</div></div></div>}
              </div>
            </>}
            {page.billTo?.mode === "lines" && <div className="inv-pdf-head-row">
              <div className="inv-pdf-bill-to">
                <div style={{ fontSize: 11, color: "#667085", textTransform: "uppercase", marginBottom: 4 }}>{page.billTo.first ? "Bill To" : "Bill To (continued)"}</div>
                {page.billTo.lines.map((line, lineIndex) => <div key={lineIndex} style={{ fontWeight: page.billTo?.mode === "lines" && page.billTo.first && lineIndex === 0 ? 700 : undefined, whiteSpace: "pre" }}>{line}</div>)}
              </div>
            </div>}
            {page.training === "section" && training && <section className="inv-pdf-section"><h2 className="inv-pdf-section-title">Training / Programme Summary</h2><div className="inv-pdf-summary"><div><small>Programme</small><strong>{training.programme.course_name_snapshot}</strong></div><div><small>Training Dates</small>{training.programme.start_date || "—"} → {training.programme.end_date || "—"}</div><div><small>Venue</small>{training.venue.name || (training.venue.type === "teras_hq" ? "TERAS HQ" : "In-House")}</div><div><small>Participants</small>{training.participants.count} Pax{training.participants.tbc ? " (TBC)" : ""}</div></div></section>}
            {!isFirstPage && <div className="inv-pdf-continuation-header"><img className="inv-pdf-continuation-logo" src="/teras-universal-logo.png" alt="TERAS Universal" /><div className="inv-pdf-continuation-title">INVOICE — Continued</div></div>}
            {pageItems.length > 0 && renderItems(pageItems)}
            {page.final.map((block: InvoiceFinalBlock, blockIndex) => {
              switch (block.kind) {
                case "closing": return <section key={blockIndex} className="inv-pdf-section inv-pdf-closing">{paymentMode === "payable" && paymentBlock.version === 1
                ? renderPayableAccounts(paymentBlock.accounts)
                : paymentMode === "payable"
                ? <div><h2 className="inv-pdf-section-title">Payment Instructions</h2><div className="inv-pdf-payment-instructions"><div className="inv-pdf-payment-qr-column"><span className="inv-pdf-payment-qr-frame"><img className="inv-pdf-payment-qr" src={COMPANY_DOCUMENT_CONFIG.invoicePaymentQr.assetPath} alt="Official TERAS Universal DuitNow QR for customer payment" /><i className="inv-pdf-payment-qr-corner tl" /><i className="inv-pdf-payment-qr-corner tr" /><i className="inv-pdf-payment-qr-corner bl" /><i className="inv-pdf-payment-qr-corner br" /></span><div className="inv-pdf-payment-qr-label"><span className="inv-pdf-payment-qr-scan">Scan to Pay</span><span className="inv-pdf-payment-qr-brand">{COMPANY_DOCUMENT_CONFIG.invoicePaymentQr.qrLabel}</span></div></div><div className="inv-pdf-payment-details"><div><small>Bank</small><strong>{COMPANY_DOCUMENT_CONFIG.invoicePaymentQr.bankLabel}</strong></div><div><small>Account Name</small><strong>{COMPANY_DOCUMENT_CONFIG.invoicePaymentQr.accountHolder}</strong></div><div className="inv-pdf-payment-reference"><small>Payment Reference</small>Please use Invoice No. {inv.invoice_no} as your payment reference.</div></div></div></div>
                : <div><h2 className="inv-pdf-section-title">Payment Status</h2>{paymentMode === "paid"
                  ? <div className="inv-pdf-settled"><span className="inv-pdf-settled-mark">PAID IN FULL</span><div>This invoice has been paid in full. No further payment is required. Thank you.</div></div>
                  : paymentMode === "cancelled"
                    ? <div className="inv-pdf-settled inv-pdf-settled-cancelled"><span className="inv-pdf-settled-mark">CANCELLED</span><div>This invoice has been cancelled and is <strong>not payable</strong>. Do not make any payment against this invoice.</div></div>
                    : <div className="inv-pdf-settled inv-pdf-settled-withheld"><span className="inv-pdf-settled-mark">CONTACT TERAS</span><div>Payment details are not shown for this invoice. Please contact {COMPANY_DOCUMENT_CONFIG.legalName} before making any payment.</div></div>}</div>}<div className="inv-pdf-closing-totals"><table style={{ fontSize: 12.5, minWidth: 260 }}><tbody>
                <tr><td style={{ padding: "3px 0", color: "#667085" }}>Subtotal</td><td style={{ padding: "3px 0", textAlign: "right" }}>{fmt(inv.subtotal)}</td></tr>
                <tr><td style={{ padding: "3px 0", color: "#667085" }}>Discount</td><td style={{ padding: "3px 0", textAlign: "right" }}>− {fmt(inv.discount_amount)}</td></tr>
                {showTax && <tr><td style={{ padding: "3px 0", color: "#667085" }}>{taxLabel}</td><td style={{ padding: "3px 0", textAlign: "right" }}>{fmt(inv.tax_amount)}</td></tr>}
                <tr className="inv-pdf-total"><td style={{ padding: "6px 0", fontWeight: 800 }}>Grand Total</td><td style={{ padding: "6px 0", textAlign: "right", fontWeight: 800 }}>{fmt(inv.grand_total)}</td></tr>
                <tr><td style={{ padding: "3px 0", color: "#667085" }}>Amount Paid</td><td style={{ padding: "3px 0", textAlign: "right" }}>{fmt(inv.amount_paid)}</td></tr>
                <tr><td colSpan={2}>{paymentMode === "cancelled"
                  ? <div className="inv-pdf-balance inv-pdf-balance-void"><span>Balance Due</span><span>Not payable</span></div>
                  : <div className="inv-pdf-balance"><span>Balance Due</span><span>{fmt(inv.balance_due)}</span></div>}</td></tr>
              </tbody></table></div></section>;
                case "payments": return <div key={blockIndex}><div style={{ marginBottom: 12 }}><div style={{ fontSize: 11, color: "#667085", textTransform: "uppercase", marginBottom: 6 }}>Payments Received</div><table style={{ width: "100%", fontSize: 11.5, borderCollapse: "collapse" }}><tbody>{payments.map((p) => <tr key={p.id} style={{ borderBottom: "1px solid #eef1f6" }}><td style={{ padding: "4px 0" }}>{fmtDate(p.paid_at)}</td><td style={{ padding: "4px 0" }}>{PAYMENT_PROVIDER_LABELS[p.payment_provider]}{p.payment_reference ? ` (${p.payment_reference})` : ""}</td><td style={{ padding: "4px 0", textAlign: "right" }}>{fmt(receivedAmount(p))}</td></tr>)}</tbody></table></div></div>;
                case "sponsorship": return block.first
                  ? <section key={blockIndex} className="inv-pdf-section"><h2 className="inv-pdf-section-title">Sponsorship / Purchase Order References</h2><div className="inv-pdf-terms">{block.lines.join("\n")}</div></section>
                  : <div key={blockIndex} className="inv-pdf-terms">{block.lines.join("\n")}</div>;
                case "terms": return block.first
                  ? <section key={blockIndex} className="inv-pdf-section"><h2 className="inv-pdf-section-title">Invoice Terms</h2><div className="inv-pdf-terms">{block.lines.join("\n")}</div></section>
                  : <div key={blockIndex} className="inv-pdf-terms">{block.lines.join("\n")}</div>;
                case "notes": return <div key={blockIndex} className="inv-pdf-notes">{block.lines.join("\n")}</div>;
              }
            })}
            <DocumentFooter documentNumber={inv.invoice_no} customerName={inv.billing_company || inv.billing_name} pageNumber={pageIndex + 1} pageCount={pageCount} />
          </div>
        );
      })}
    </div>
  );
}
