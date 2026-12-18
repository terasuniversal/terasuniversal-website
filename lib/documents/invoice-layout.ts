import { estimateTextLines } from "./pagination";

/**
 * DOC-3: A4 invoice pagination that matches the printed sheets.
 *
 * The previous packer under-estimated every block (68 characters at 14px per
 * line for a 315px column that fits ~40 characters at ~19px), ignored the
 * Bill To block entirely, and treated totals + payments + terms + payment
 * instructions + notes as one unsplittable block. Each paper then grew past
 * 297mm and Chromium printed 7 sheets for a 4-page invoice.
 *
 * This layout keeps the same deterministic, server-side model (no browser
 * measurement), but:
 *   - the invoice page CSS sets explicit line-heights, so lines x line-height
 *     is exact and only characters-per-line is estimated;
 *   - characters-per-line are deliberately conservative (wide glyphs), so an
 *     estimate can only over-count and push content to a further page, never
 *     overflow the paper;
 *   - heights are calibrated against the rendered paper, which uses the same
 *     geometry on screen and in print (INVOICE-A1), so a paper that fits on
 *     screen also fits the printed sheet;
 *   - the first page budget subtracts the real header and Bill To heights;
 *   - the closing content is split into ordered blocks (closing row = payment
 *     instructions with the official QR beside the totals, payments, terms,
 *     notes), and long terms/notes/Bill To are split by line, so nothing larger
 *     than a page is ever required to fit.
 * A runtime check in DocumentPrintController still refuses to auto-print a
 * paper that overflows, as a safety net for anything this model misses.
 */

/** A4 at 96 CSS px/in: 794 x 1123. Paper padding 48 top / 72 bottom (running footer lives in the bottom padding). */
export const INVOICE_PAPER = { height: 1123, paddingTop: 48, paddingBottom: 72 } as const;
const CONTENT_HEIGHT = INVOICE_PAPER.height - INVOICE_PAPER.paddingTop - INVOICE_PAPER.paddingBottom; // 1003
/** Head-room kept free on every paper for font/rounding differences between estimate and render. INVOICE-A1: 40 -> 24,
 * because every block height is now measured in Chromium on the real render (and the A1 harness checks that the
 * estimate never falls below the measured height); DocumentPrintController still refuses to auto-print an overflow. */
export const INVOICE_SAFETY_MARGIN = 24;

/** Line-heights the invoice CSS sets explicitly (keep in sync with app/admin/invoice-pdf/[id]/page.tsx). */
export const INVOICE_LINE = { item: 18, itemPackage: 16, billTo: 18, terms: 17, notes: 16, summary: 16 } as const;
/** Conservative characters per line for each text column at its font size. */
export const INVOICE_CPL = { item: 34, itemPackage: 40, billTo: 36, terms: 72, notes: 76, summaryWide: 34 } as const;

// INVOICE-A1: the paper uses one geometry on screen and in print (the former screen-only header and section spacing
// made every invoice taller on screen than the printed sheet). Heights below are measured in Chromium on the A1
// render (crm-bugs/invoice-a1) and rounded up.
const HEADER_HEIGHT = 200 + 16; // document header + its margin
const CONTINUATION_HEADER_HEIGHT = 63 + 18;
const TABLE_OVERHEAD = 35 + 16; // thead + table margin, once per paper that has item rows
const BILL_TO_LABEL = 18 + 4; // "Bill To" label line + margin
const BILL_TO_MARGIN = 16;
/** Training summary as its own full-width section (only when Bill To is too long and flows by line). */
const TRAINING_SECTION = 22 + 170;
/** Training summary in the right-hand column beside Bill To: title, then programme / dates + participants / venue boxes. */
const SUMMARY_TITLE = 23;
const SUMMARY_BOX_CHROME = 18 + 13 + 4; // box padding + border, label line + its margin
const SUMMARY_GAP = 8;
const SECTION_CHROME = 11 + 11 + 6 + 1 + 13 + 8; // margins, padding, border, title + its margin
/** Closing row: payment instructions with the official QR (left) beside the totals (right), one unbreakable block. */
const CLOSING_CHROME = 11 + 11 + 6 + 1; // section margins, padding, border (the title sits inside the left column)
const CLOSING_PAYMENT = 196; // title + payment block: measured 192.5 with the former 36mm QR; SF-FT02 W3 keeps 196 as the
// reservation for the smaller 28mm-symbol QR (32.45mm image + 1mm padding) and the paid / cancelled status panels, all lower.
const CLOSING_TOTALS = 170; // subtotal, discount, grand total, amount paid, balance (measured 167.1)
const TOTALS_TAX_ROW = 28; // measured 27.3
const PAYMENTS_HEAD = 23 + 12;
const PAYMENTS_ROW = 26;
const NOTES_TOP = 10;

export interface InvoiceLayoutItem {
  id: string;
  course_name_snapshot?: string | null;
  description?: string | null;
  package_includes_snapshot?: Array<{ label?: unknown }> | null;
}
export interface InvoiceLayoutInput<T extends InvoiceLayoutItem> {
  items: T[];
  billTo: Array<string | null | undefined>;
  hasTraining: boolean;
  /** Training summary texts that wrap (programme name, venue); when absent they are estimated at their maximum length. */
  trainingText?: { programme: string; venue: string } | null;
  showTax: boolean;
  paymentCount: number;
  /** Fixed terms line(s) plus optional free-text payment terms. */
  termsText: string;
  notes: string | null | undefined;
  /** SF-UX02 D1: lines of the "Sponsorship / Purchase Order References" section (snapshot v1 only). Absent or empty:
   * no section, and the layout is exactly what it was before D1. */
  sponsorshipLines?: string[] | null;
}

/** "closing" is the payment instructions (official QR) beside the totals: the QR always shares a paper with the totals. */
export type InvoiceFinalBlock =
  | { kind: "closing" }
  | { kind: "payments" }
  | { kind: "sponsorship"; lines: string[]; first: boolean }
  | { kind: "terms"; lines: string[]; first: boolean }
  | { kind: "notes"; lines: string[] };

/**
 * "full" renders the normal Bill To block. A Bill To too tall for page 1 (fields at their length limits) is
 * flowed as wrapped lines instead, continuing on the next paper(s) before the item table.
 */
export type InvoiceBillToBlock = { mode: "full" } | { mode: "lines"; lines: string[]; first: boolean };

export interface InvoicePageLayout<T> {
  items: T[];
  final: InvoiceFinalBlock[];
  billTo?: InvoiceBillToBlock;
  /** "beside" = right-hand column of the Bill To row (normal case); "section" = full-width section after a flowed Bill To. */
  training?: "beside" | "section";
}

export function invoiceItemHeight(item: InvoiceLayoutItem): number {
  const name = item.course_name_snapshot?.trim() ? estimateTextLines(item.course_name_snapshot, INVOICE_CPL.item) : 0;
  const description = estimateTextLines(item.description ?? "", INVOICE_CPL.item);
  const packageLabels = (item.package_includes_snapshot ?? []).map((entry) => String(entry?.label ?? "")).filter(Boolean);
  const pkg = packageLabels.length > 0 ? 4 + estimateTextLines(`Package includes: ${packageLabels.join(" · ")}`, INVOICE_CPL.itemPackage) * INVOICE_LINE.itemPackage : 0;
  return 16 + 1 + (name + description) * INVOICE_LINE.item + pkg;
}

function billToFields(lines: Array<string | null | undefined>): string[] {
  return lines.map((line) => String(line ?? "").trim()).filter(Boolean);
}

export function billToHeight(lines: Array<string | null | undefined>): number {
  const count = billToFields(lines).reduce((sum, line) => sum + estimateTextLines(line, INVOICE_CPL.billTo), 0);
  return BILL_TO_LABEL + count * INVOICE_LINE.billTo + 6 + BILL_TO_MARGIN; // 6: training-address top margin
}

/** Training summary in the Bill To row's right-hand column (programme and venue span the column; dates beside participants). */
export function trainingBesideHeight(text: { programme: string; venue: string } | null | undefined): number {
  const programme = estimateTextLines(text ? text.programme : "x".repeat(200), INVOICE_CPL.summaryWide);
  const venue = estimateTextLines(text ? text.venue : "x".repeat(200), INVOICE_CPL.summaryWide);
  const box = (lines: number) => SUMMARY_BOX_CHROME + lines * INVOICE_LINE.summary;
  return SUMMARY_TITLE + box(programme) + SUMMARY_GAP + box(2) + SUMMARY_GAP + box(venue) + BILL_TO_MARGIN;
}

/** Height of the first row: Bill To, with the training summary beside it when there is one. */
export function billToRowHeight(input: { billTo: Array<string | null | undefined>; hasTraining: boolean; trainingText?: { programme: string; venue: string } | null }): number {
  return Math.max(billToHeight(input.billTo), input.hasTraining ? trainingBesideHeight(input.trainingText) : 0);
}

/** Wrap free text into display lines at a conservative width so long text can flow across papers. */
export function wrapLines(text: string, charactersPerLine: number): string[] {
  const out: string[] = [];
  for (const paragraph of String(text ?? "").split(/\r?\n/)) {
    if (paragraph.length === 0) { out.push(""); continue; }
    let rest = paragraph;
    while (rest.length > charactersPerLine) {
      let cut = rest.lastIndexOf(" ", charactersPerLine);
      if (cut <= 0) cut = charactersPerLine;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut).replace(/^ /, "");
    }
    out.push(rest);
  }
  return out;
}

/** Space for content on a paper, excluding its header. */
export function pageCapacity(pageIndex: number): number {
  return CONTENT_HEIGHT - (pageIndex === 0 ? HEADER_HEIGHT : CONTINUATION_HEADER_HEIGHT) - INVOICE_SAFETY_MARGIN;
}
/** Space left for items and closing blocks on page 1 when the Bill To block is rendered whole. */
export function firstPageCapacity(input: { billTo: Array<string | null | undefined>; hasTraining: boolean; trainingText?: { programme: string; venue: string } | null }): number {
  return pageCapacity(0) - billToRowHeight(input);
}
export const CONTINUATION_CAPACITY = pageCapacity(1);

export function finalBlockHeight(block: InvoiceFinalBlock, input: { showTax: boolean; paymentCount: number }): number {
  switch (block.kind) {
    case "closing": return CLOSING_CHROME + Math.max(CLOSING_PAYMENT, CLOSING_TOTALS + (input.showTax ? TOTALS_TAX_ROW : 0));
    case "payments": return PAYMENTS_HEAD + input.paymentCount * PAYMENTS_ROW;
    case "sponsorship":
    case "terms": return (block.first ? SECTION_CHROME : 0) + Math.max(1, block.lines.length) * INVOICE_LINE.terms;
    case "notes": return NOTES_TOP + Math.max(1, block.lines.length) * INVOICE_LINE.notes;
  }
}

export function billToBlockHeight(block: InvoiceBillToBlock, input: { billTo: Array<string | null | undefined>; hasTraining: boolean; trainingText?: { programme: string; venue: string } | null }): number {
  if (block.mode === "full") return billToRowHeight(input);
  return BILL_TO_LABEL + block.lines.length * INVOICE_LINE.billTo + BILL_TO_MARGIN;
}

/** Estimated height of everything below the header on a laid-out paper. */
export function pageUsedHeight<T extends InvoiceLayoutItem>(page: InvoicePageLayout<T>, input: InvoiceLayoutInput<T>): number {
  return (page.billTo ? billToBlockHeight(page.billTo, input) : 0)
    + (page.training === "section" ? TRAINING_SECTION : 0)
    + (page.items.length ? TABLE_OVERHEAD : 0) + page.items.reduce((sum, item) => sum + invoiceItemHeight(item), 0)
    + page.final.reduce((sum, block) => sum + finalBlockHeight(block, input), 0);
}

/**
 * Pack Bill To, items, then the closing blocks, into papers. A block that does not fit the space left on a
 * paper moves to the next one; Bill To, terms and notes are split line by line, so every block always fits an
 * empty paper.
 */
export function layoutInvoicePages<T extends InvoiceLayoutItem>(input: InvoiceLayoutInput<T>): InvoicePageLayout<T>[] {
  const pages: InvoicePageLayout<T>[] = [{ items: [], final: [] }];
  const capacity = () => pageCapacity(pages.length - 1);
  let used = 0;
  const newPage = () => { pages.push({ items: [], final: [] }); used = 0; };
  const current = () => pages[pages.length - 1];
  const isEmpty = (page: InvoicePageLayout<T>) => !page.billTo && !page.training && page.items.length + page.final.length === 0;
  const fitOrBreak = (height: number) => { if (!isEmpty(current()) && used + height > capacity()) newPage(); };

  // Bill To on page 1 with the training summary beside it, or Bill To flowed by line when it cannot fit there whole
  // (the training summary then follows it as a full-width section).
  const fullBillTo = billToRowHeight(input);
  if (fullBillTo <= capacity()) {
    pages[0].billTo = { mode: "full" };
    if (input.hasTraining) pages[0].training = "beside";
    used += fullBillTo;
  } else {
    let remaining = billToFields(input.billTo).flatMap((field) => wrapLines(field, INVOICE_CPL.billTo));
    let first = true;
    while (remaining.length > 0) {
      if (!isEmpty(current())) newPage();
      const take = Math.max(1, Math.floor((capacity() - BILL_TO_LABEL - BILL_TO_MARGIN) / INVOICE_LINE.billTo));
      const block: InvoiceBillToBlock = { mode: "lines", lines: remaining.slice(0, take), first };
      remaining = remaining.slice(take);
      current().billTo = block;
      used = billToBlockHeight(block, input);
      first = false;
    }
    if (input.hasTraining) { fitOrBreak(TRAINING_SECTION); current().training = "section"; used += TRAINING_SECTION; }
  }

  for (const item of input.items) {
    const h = invoiceItemHeight(item);
    if (!isEmpty(current()) && used + (current().items.length === 0 ? TABLE_OVERHEAD : 0) + h > capacity()) newPage();
    used += (current().items.length === 0 ? TABLE_OVERHEAD : 0) + h;
    current().items.push(item);
  }

  const place = (block: InvoiceFinalBlock) => {
    const height = finalBlockHeight(block, input);
    fitOrBreak(height);
    current().final.push(block);
    used += height;
  };
  place({ kind: "closing" });
  if (input.paymentCount > 0) place({ kind: "payments" });

  // Sponsorship references, terms and notes flow line by line; the section title stays with its first lines.
  // The sponsorship section uses the terms geometry (same section chrome, font and line height).
  const flow = (kind: "sponsorship" | "terms" | "notes", lines: string[]) => {
    let remaining = lines.slice();
    let first = true;
    while (remaining.length > 0) {
      const chrome = kind === "notes" ? NOTES_TOP : (first ? SECTION_CHROME : 0);
      const lineHeight = kind === "notes" ? INVOICE_LINE.notes : INVOICE_LINE.terms;
      let room = capacity() - used - chrome;
      if (room < lineHeight * Math.min(2, remaining.length) && !isEmpty(current())) { newPage(); room = capacity() - chrome; }
      const take = Math.max(1, Math.floor(room / lineHeight));
      const chunk = remaining.slice(0, take);
      remaining = remaining.slice(take);
      const block: InvoiceFinalBlock = kind === "notes" ? { kind, lines: chunk } : { kind, lines: chunk, first };
      current().final.push(block);
      used += finalBlockHeight(block, input);
      first = false;
    }
  };
  const sponsorshipLines = (input.sponsorshipLines ?? []).flatMap((line) => wrapLines(line, INVOICE_CPL.terms));
  if (sponsorshipLines.length > 0) flow("sponsorship", sponsorshipLines);
  flow("terms", wrapLines(input.termsText, INVOICE_CPL.terms));
  const noteLines = input.notes?.trim() ? wrapLines(input.notes.trim(), INVOICE_CPL.notes) : [];
  if (noteLines.length > 0) flow("notes", noteLines);
  return pages;
}
