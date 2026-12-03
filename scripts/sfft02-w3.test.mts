/**
 * SF-FT02 W3 (OWNER-CRM-W3-LOCAL-20261203): B3 invoice QR / payment safety and B4 Malaysia-time behaviour.
 *   - B3: which payment block an invoice may print (lib/documents/invoice-payment-mode.ts), and the source contract of
 *     the invoice print page: the QR asset is referenced exactly once, only in the payable branch, never preloaded or
 *     used as a CSS url(); the original asset is byte-identical (Owner: keep the original ruby DuitNow QR).
 *   - B4: the new lib/date-time.ts helpers give the same answer in UTC, Malaysia and New York server processes, and the
 *     W3 call sites use them instead of toISOString().slice(0, 10) / toLocaleString without a timeZone.
 * The rendered DOM (0 QR references on paid / cancelled papers) is checked on the real render in the W3 QA harness.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { register } from "node:module";
import { fileURLToPath } from "node:url";

// lib/sales/invoices.ts imports "../date-time" without an extension (Next.js style); resolve it the way
// scripts/sales-stalled-semantics-contract.mts does, then import the modules under test.
const loader = `export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\\.(?:c|m)?[jt]s$/.test(specifier)) {
      return nextResolve(specifier + ".ts", context);
    }
    throw error;
  }
}`;
register(`data:text/javascript,${encodeURIComponent(loader)}`, import.meta.url);
const { invoicePaymentMode, INVOICE_SETTLED_TERMS } = await import("../lib/documents/invoice-payment-mode.ts");
const { formatMalaysiaShortDate, formatMalaysiaShortDateTime, malaysiaTodayIso } = await import("../lib/date-time.ts");
const { isInvoiceOverdue } = await import("../lib/sales/invoices.ts");

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PDF = "app/admin/invoice-pdf/[id]/page.tsx";
const QR_ASSET = "public/documents/payment/teras-universal-duitnow-qr-code.png";
const QR_ASSET_SHA256 = "5c569f0e74f81d9df7babc93bb52c24242cb4f216e6182686dfdfc028cb54ac2";

if (process.argv.includes("--timezone-probe")) {
  const instants = ["2026-12-02T15:59:00Z", "2026-12-02T16:00:00Z", "2026-12-02T23:59:00Z", "2026-12-31T16:30:00Z"];
  console.log(JSON.stringify({
    tz: process.env.TZ ?? null,
    legacyIso: new Date("2026-12-02T16:30:00Z").toString().slice(16, 18),
    shortDate: instants.map(formatMalaysiaShortDate),
    shortDateTime: instants.map(formatMalaysiaShortDateTime),
    today: instants.map((i) => malaysiaTodayIso(new Date(i))),
    dateOnly: formatMalaysiaShortDate("2026-12-03"),
    overdue: [
      isInvoiceOverdue({ status: "issued", due_date: "2026-12-02", balance_due: 10 }, new Date("2026-12-02T15:59:00Z")),
      isInvoiceOverdue({ status: "issued", due_date: "2026-12-02", balance_due: 10 }, new Date("2026-12-02T16:00:00Z")),
      isInvoiceOverdue({ status: "issued", due_date: "2026-12-03", balance_due: 10 }, new Date("2026-12-02T16:00:00Z")),
    ],
  }));
} else {
  test("B3: only an open invoice with a balance is payable; everything else fails closed", () => {
    assert.equal(invoicePaymentMode({ status: "issued", balance_due: 4860 }), "payable");
    assert.equal(invoicePaymentMode({ status: "partially_paid", balance_due: "10.00" }), "payable");
    assert.equal(invoicePaymentMode({ status: "paid", balance_due: 0 }), "paid");
    assert.equal(invoicePaymentMode({ status: "paid", balance_due: "0.00" }), "paid");
    assert.equal(invoicePaymentMode({ status: "cancelled", balance_due: 4860 }), "cancelled");
    assert.equal(invoicePaymentMode({ status: "cancelled", balance_due: null }), "cancelled");
    for (const odd of [
      { status: "paid", balance_due: 0.01 },
      { status: "issued", balance_due: 0 },
      { status: "partially_paid", balance_due: -5 },
      { status: "issued", balance_due: null },
      { status: "issued", balance_due: "abc" },
      { status: "issued", balance_due: Number.NaN },
      { status: "draft", balance_due: 100 },
      { status: "overdue", balance_due: 100 },
      { status: undefined, balance_due: 100 },
      { status: "ISSUED", balance_due: 100 },
    ]) assert.equal(invoicePaymentMode(odd), "withheld", JSON.stringify(odd));
    assert.ok(!/due by|payment reference|Maybank|account/i.test(Object.values(INVOICE_SETTLED_TERMS).join(" ")), "the settled sentences carry no payment instruction");
  });

  test("B3: the invoice print page references the QR asset once, only for a payable invoice, never preloaded", () => {
    const page = read(PDF);
    assert.equal((page.match(/invoicePaymentQr\.assetPath/g) || []).length, 1, "one QR <img>");
    assert.ok(!/duitnow-qr-code|\/documents\/payment\//.test(page), "no literal asset path");
    assert.ok(!/preload|rel=["']prefetch|srcSet|srcset|url\(/i.test(page), "no preload, prefetch, srcset or CSS url()");
    assert.ok(!/next\/image|<Image\b/.test(page), "plain <img>: next/image could add a preload link");
    const css = /<style>\{`([\s\S]*?)`\}<\/style>/.exec(page)?.[1] ?? "";
    assert.ok(css.length > 0 && !/duitnow|documents\/payment/i.test(css), "the shipped CSS (every status) never names the QR asset");
    const branch = /\{paymentMode === "payable"\n\s*\? (<div><h2 className="inv-pdf-section-title">Payment Instructions<\/h2>[\s\S]*?)\n\s*: <div><h2 className="inv-pdf-section-title">Payment Status<\/h2>/.exec(page);
    assert.ok(branch, "payable branch present");
    for (const needle of ["invoicePaymentQr.assetPath", "Account Name", "bankLabel", "Payment Reference", "Scan to Pay"]) {
      assert.equal(page.split(needle).length - 1, branch[1].split(needle).length - 1, `${needle} appears only in the payable branch`);
    }
    assert.match(page, /const paymentMode = invoicePaymentMode\(inv\);/);
    assert.match(page, /paymentMode === "payable"\n\s*\? \[invoicePaymentTerms\(inv\.due_date, fmtDate\), inv\.payment_terms/, "payment term and custom terms only when payable");
    assert.match(page, /paymentMode === "cancelled"\n\s*\? <div className="inv-pdf-balance inv-pdf-balance-void"><span>Balance Due<\/span><span>Not payable<\/span><\/div>/);
    // The paper keeps its literal class (doc-mobile-print-geometry finds the paper by it); the status rides on a data attribute.
    assert.match(page, /<div key=\{pageIndex\} className="inv-pdf-page" data-payment-mode=\{paymentMode\} style=/);
    assert.match(page, /\.inv-pdf-page\[data-payment-mode="cancelled"\] \.teras-document-title::after \{ content: "CANCELLED";/);
    for (const amount of ["fmt(inv.subtotal)", "fmt(inv.discount_amount)", "fmt(inv.grand_total)", "fmt(inv.amount_paid)"]) assert.ok(page.includes(amount), `${amount} kept for every status`);
  });

  test("B3: 28mm printed symbol from the unchanged original asset; the 196px closing reservation is unchanged", () => {
    const buf = readFileSync(new URL(`../${QR_ASSET}`, import.meta.url));
    assert.equal(createHash("sha256").update(buf).digest("hex"), QR_ASSET_SHA256, "original ruby DuitNow asset, byte for byte");
    assert.equal(buf.readUInt32BE(16), 700, "asset width");
    assert.equal(buf.readUInt32BE(20), 699, "asset height");
    const page = read(PDF);
    assert.match(page, /\.inv-pdf-payment-qr \{ display: block; box-sizing: content-box; width: 32\.45mm; height: auto; aspect-ratio: 700 \/ 699; padding: 1mm; background: #fff; \}/);
    // 604 of the 700 px are the symbol: 32.45mm x 604 / 700 = 28.0mm.
    assert.ok(Math.abs((32.45 * 604) / 700 - 28) < 0.01);
    assert.match(page, /grid-template-columns: 38mm 1fr/, "column width unchanged");
    assert.match(read("lib/documents/invoice-layout.ts"), /const CLOSING_PAYMENT = 196;/);
  });

  test("B4: Malaysia dates and times are the same in UTC, Malaysia and New York server processes", () => {
    const zones = ["UTC", "Asia/Kuala_Lumpur", "America/New_York"];
    const runs = zones.map((tz) => {
      const child = spawnSync(process.execPath, [...process.execArgv.filter((a) => !a.startsWith("--test")), fileURLToPath(import.meta.url), "--timezone-probe"], { env: { ...process.env, TZ: tz }, encoding: "utf8" });
      assert.equal(child.status, 0, `${tz}: ${child.stderr}`);
      return JSON.parse(child.stdout.trim());
    });
    assert.deepEqual(runs.map((r) => r.tz), zones);
    assert.equal(new Set(runs.map((r) => r.legacyIso)).size, 3, "the three processes really have different local clocks");
    const strip = ({ tz: _tz, legacyIso: _l, ...rest }: Record<string, unknown>) => rest;
    assert.deepEqual(strip(runs[1]), strip(runs[0]));
    assert.deepEqual(strip(runs[2]), strip(runs[0]));
    const r = runs[0];
    assert.deepEqual(r.shortDate, ["2 Dec 2026", "3 Dec 2026", "3 Dec 2026", "1 Jan 2027"]);
    assert.deepEqual(r.today, ["2026-12-02", "2026-12-03", "2026-12-03", "2027-01-01"]);
    assert.equal(r.dateOnly, "3 Dec 2026", "a date-only value is not shifted");
    assert.deepEqual(r.overdue, [false, true, false], "overdue from the Malaysia day after the due date");
    assert.equal(formatMalaysiaShortDate(null), "—");
    assert.equal(formatMalaysiaShortDateTime("not a date"), "—");
  });

  test("B4: the W3 call sites use the Malaysia helpers", () => {
    const panel = read("app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx");
    assert.match(panel, /const today = \(\) => malaysiaTodayIso\(\);/);
    assert.ok(!/toISOString\(\)\.slice\(0, 10\)|toLocaleString\("en-MY", \{ day/.test(panel), "panel: no UTC day or unzoned date format (money formatting is not a date)");
    for (const p of [PDF, "app/admin/receipt-pdf/[id]/page.tsx", "app/admin/(protected)/invoices/[id]/page.tsx"]) {
      assert.ok(!/toLocaleDateString\(|toLocaleString\("en-MY", \{ day/.test(read(p)), p);
      assert.match(read(p), /formatMalaysiaShortDate\(/, p);
    }
    for (const p of ["app/admin/(protected)/sales/leads/export/route.ts", "app/admin/(protected)/sales/reports/export/route.ts"]) {
      assert.match(read(p), /const stamp = malaysiaTodayIso\(\);/, p);
    }
    assert.ok(!/setHours\(0, 0, 0, 0\)/.test(read("lib/sales/invoices.ts")), "overdue no longer uses the server's local midnight");
  });

  test("N-5 / INV-DET: every read on the invoice print and detail pages checks its error", () => {
    const pdf = read(PDF);
    for (const step of ["invoice", "quotation", "items", "payments"]) assert.match(pdf, new RegExp(`if \\(\\w+Error\\) readFailed\\("${step}", id, \\w+Error\\);`), `pdf ${step}`);
    const detail = read("app/admin/(protected)/invoices/[id]/page.tsx");
    for (const step of ["invoice", "quotation", "opportunity", "items", "hrdf_claim", "payments", "receipts"]) assert.match(detail, new RegExp(`if \\(\\w+Error\\) readFailed\\("${step}", id, \\w+Error\\);`), `detail ${step}`);
    for (const page of [pdf, detail]) {
      assert.match(page, /throw new Error\("The invoice could not be loaded\. Reload the page and try again\."\);/);
      assert.match(page, /console\.error\("Invoice (PDF|detail) read failed", \{ step, invoiceId, code: error\?\.code \?\? null \}\);/);
    }
  });
}
