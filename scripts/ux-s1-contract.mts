import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { register } from "node:module";

// UX-S1 G1 contract: open-stage close badges/filters, Weighted Value presentation, summary-card layout,
// touch targets. Formulas and the KPI query must stay byte-identical to the pre-UX-S1 baseline (8cce80fe).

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

const { displayCloseState, expectedCloseState, weightedPipelineValue, weightedValueDisplay } = await import("../lib/sales/opportunity-pipeline.ts");

const root = new URL("../", import.meta.url);
const read = (path: string) => readFile(new URL(path, root), "utf8");
const [pipelineSrc, listPage, detailPage, table, css, itemsEditor, actionsPanel, invoicePage] = await Promise.all([
  read("lib/sales/opportunity-pipeline.ts"),
  read("app/admin/(protected)/sales/opportunities/page.tsx"),
  read("app/admin/(protected)/sales/opportunities/[id]/page.tsx"),
  read("app/admin/(protected)/sales/opportunities/OpportunityTable.tsx"),
  read("app/admin/admin.css"),
  read("app/admin/(protected)/sales/quotations/QuotationItemsEditor.tsx"),
  read("app/admin/(protected)/sales/quotations/[id]/QuotationActionsPanel.tsx"),
  read("app/admin/(protected)/invoices/[id]/page.tsx"),
]);

// 1. Formulas unchanged (exact baseline source text).
const BASELINE_EXPECTED_CLOSE = `export function expectedCloseState(expectedCloseDate: string | null, now: Date = new Date()): OpportunityExpectedCloseState {
  if (!expectedCloseDate) return "none";
  const today = mytTodayKey(now);
  if (expectedCloseDate < today) return "overdue";
  return expectedCloseDate <= shiftMytDateKey(today, 7) ? "due_soon" : "upcoming";
}`;
const BASELINE_WEIGHTED = `export function weightedPipelineValue(estimatedValue: number | null, probability: number | null): number {
  return Math.max(0, Number(estimatedValue ?? 0)) * Math.max(0, Math.min(100, Number(probability ?? 0))) / 100;
}`;
assert.ok(pipelineSrc.includes(BASELINE_EXPECTED_CLOSE), "expectedCloseState() must stay byte-identical to the baseline");
assert.ok(pipelineSrc.includes(BASELINE_WEIGHTED), "weightedPipelineValue() must stay byte-identical to the baseline");

// 2. KPI query and KPI count unchanged.
assert.ok(listPage.includes(`supabase.from("sales_opportunities").select("id, stage, lead_metadata_id, expected_close_date, created_at").in("stage", OPEN_OPPORTUNITY_STAGES),`), "KPI summary query must stay open-stage only and unchanged");
assert.ok(listPage.includes(`const overdueClose = summarySignals.filter((row) => expectedCloseState(row.expected_close_date, now) === "overdue").length;`), "Overdue Close KPI count must stay unchanged");

// 3. Stage-aware close state (D-UX-1).
const NOW = new Date("2026-12-04T04:00:00.000Z"); // 12:00 MYT, 4 Dec 2026
const PAST = "2026-11-20";
const SOON = "2026-12-07";
const LATER = "2027-01-30";
for (const stage of ["new", "qualified", "quotation", "negotiation"] as const) {
  assert.equal(displayCloseState(stage, PAST, NOW), "overdue", `${stage}: past date is overdue`);
  assert.equal(displayCloseState(stage, SOON, NOW), "due_soon", `${stage}: date within 7 days is due soon`);
  assert.equal(displayCloseState(stage, LATER, NOW), "upcoming", `${stage}: later date is upcoming`);
  assert.equal(displayCloseState(stage, null, NOW), "none", `${stage}: no date`);
}
for (const stage of ["won", "lost", "archived", "cancelled"] as const) {
  assert.equal(displayCloseState(stage, PAST, NOW), "resolved", `${stage}: never overdue`);
  assert.equal(displayCloseState(stage, SOON, NOW), "resolved", `${stage}: never due soon`);
  assert.equal(displayCloseState(stage, null, NOW), "none", `${stage}: no date`);
}
// Pure date calculation still behaves as before for any caller that uses it directly.
assert.equal(expectedCloseState(PAST, NOW), "overdue");

// 4. List filters scoped to open stages; list rows and detail use the stage-aware wrapper.
assert.ok(listPage.includes(`if (sp.close === "overdue") query = query.in("stage", OPEN_OPPORTUNITY_STAGES).lt("expected_close_date", today);`), "Overdue filter must be open-stage only");
assert.ok(listPage.includes(`if (sp.close === "due_soon") query = query.in("stage", OPEN_OPPORTUNITY_STAGES).gte("expected_close_date", today).lte("expected_close_date", shiftMytDateKey(today, 7));`), "Due soon filter must be open-stage only");
assert.ok(listPage.includes(`expectedCloseState: displayCloseState(row.stage, row.expected_close_date, now),`), "List rows must use displayCloseState");
assert.ok(detailPage.includes(`const closeState = displayCloseState(opp.stage, opp.expected_close_date);`), "Detail must use displayCloseState");
assert.ok(!/expectedCloseState\(/.test(detailPage), "Detail must not call the stage-blind expectedCloseState");
assert.match(table, /row\.expectedCloseState === "overdue" && <div className="ta-lead-sub"><Badge status="overdue" \/>/, "Table overdue badge still keyed on the (now stage-aware) row state");

// 5. Weighted Value presentation (D-UX-2): presentation only.
assert.deepEqual(weightedValueDisplay("won", 12000, 40), { label: "Won value", value: "RM 12,000.00" });
for (const stage of ["lost", "archived", "cancelled"] as const) assert.equal(weightedValueDisplay(stage, 12000, 40), null, `${stage}: no weighted value`);
assert.deepEqual(weightedValueDisplay("qualified", 12000, null), { label: "Weighted", value: "—", note: "Probability not set" });
assert.deepEqual(weightedValueDisplay("negotiation", 12000, 40), { label: "Weighted", value: "RM 4,800.00" });
assert.equal(weightedPipelineValue(12000, 40), 4800);
assert.equal(weightedPipelineValue(12000, null), 0, "formula unchanged: null probability still computes 0 for KPI totals");
assert.ok(!/weightedPipelineValue\(/.test(detailPage), "Detail must render through weightedValueDisplay");
assert.ok(detailPage.includes("weightedValueDisplay(opp.stage, opp.estimated_value, opp.probability)"));

// 6. Summary-card layout (D-UX-3) and small text (D-UX-5).
assert.match(detailPage, /className="ta-summary-card" aria-label="Opportunity overview"/);
assert.match(invoicePage, /className="ta-summary-card" aria-label="Invoice overview"/);
assert.ok(!/inv\.(grand_total|amount_paid|balance_due)\s*[-+*/]/.test(invoicePage), "Invoice summary must not recalculate stored amounts");
assert.ok(!/ta-sales-summary/.test(css + detailPage), "Retired .ta-sales-summary must not linger");
for (const selector of [".ta-summary-card {", ".ta-summary-card-grid {", ".ta-summary-card-item > span {", ".ta-touch-check {"]) assert.ok(css.includes(selector), `${selector} defined`);
assert.match(css, /@media \(min-width: 1100px\) \{ \.ta-summary-card-grid \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \} \}/);
assert.match(css, /@media \(max-width: 480px\) \{[^}]*\} \.ta-summary-card-grid \{ grid-template-columns: minmax\(0, 1fr\);/);
assert.match(css, /\.ta-summary-card-item > span \{[^}]*font-size: 12px/);
assert.match(css, /\.ta-quotation-summary-primary > div > span \{[^}]*font-size: 12px/);
assert.match(css, /\.ta-touch-check \{[^}]*min-height: 44px/);

// 7. Touch targets: every checkbox in the quotation editor / accept panel sits in a .ta-touch-check label.
const checkboxCount = (src: string) => (src.match(/type="checkbox"/g) ?? []).length;
const touchLabelCount = (src: string) => (src.match(/<label[^>]*className="ta-touch-check"/g) ?? []).length;
assert.equal(checkboxCount(itemsEditor), 6);
assert.equal(touchLabelCount(itemsEditor), 6, "Quotation editor checkboxes need full-row touch targets");
assert.equal(touchLabelCount(actionsPanel), 1);
assert.match(actionsPanel, /name="confirm_accept" required/, "Acceptance confirmation stays required");

console.log("UX-S1 G1 contract: PASS");
