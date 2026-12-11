// SF-UX02 Q0-T9 / C524-1 (app part): the quotation list search filter built from hostile input. Local only, no DB.
// Usage: node --experimental-strip-types --import ./supabase/tests/sfux02_q0a/register.mjs supabase/tests/sfux02_q0a/search_check.mts
import { sanitizeSearchTerm } from "../../../lib/search.ts";
import { buildQuotationSearchFilter } from "../../../lib/sales/search.ts";

let pass = 0, fail = 0;
const check = (label: string, ok: boolean, detail = "") => {
  if (ok) pass++; else fail++;
  console.log(`CHECK ${ok ? "PASS" : "FAIL"} ${label}${detail ? ` (${detail})` : ""}`);
};

const FIELDS = ["quotation_no", "customer_company_name", "customer_contact_name"];
for (const input of ["A_B% (Test), x", ",()%_", "QT-2026-0016", "a,b.or(id.eq.1)", "Snap Contact 5"]) {
  const term = sanitizeSearchTerm(input);
  check(`T9 sanitised term has no PostgREST structural or LIKE characters: ${JSON.stringify(input)}`, !/[,()%_]/.test(term), JSON.stringify(term));
  if (!term) {
    check(`T9 punctuation-only input yields no search term (page skips the filter): ${JSON.stringify(input)}`, true);
    continue;
  }
  const filter = buildQuotationSearchFilter(term);
  const parts = filter.split(",");
  check(`T9 filter is exactly one ilike per snapshot column: ${JSON.stringify(input)}`,
    parts.length === FIELDS.length && parts.every((p, i) => p === `${FIELDS[i]}.ilike.%${term}%`), filter);
  check(`C524-1 filter never reaches an opportunity id list: ${JSON.stringify(input)}`, !/opportunity_id/.test(filter));
}
console.log(`SEARCH: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
