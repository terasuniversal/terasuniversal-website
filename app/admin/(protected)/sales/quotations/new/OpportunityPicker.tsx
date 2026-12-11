"use client";

import Link from "next/link";
import { useEffect, useState, useTransition, type FormEvent } from "react";
import { Field } from "../../../../../../components/admin/ui";
import { searchQuotableOpportunities, type QuotableOpportunityOption } from "../actions";

/**
 * SF-UX02 Q1: pick an open opportunity to quote. Rows come from list_quotable_opportunities, the same predicate the
 * server checks again on the next page and on submit (QC-2), and carry no contact columns (B-1).
 */
export function OpportunityPicker() {
  const [term, setTerm] = useState("");
  const [rows, setRows] = useState<QuotableOpportunityOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function load(search: string) {
    startTransition(async () => {
      const result = await searchQuotableOpportunities(search);
      if ("error" in result) {
        setError(result.error);
        setRows(null);
      } else {
        setError(null);
        setRows(result.rows);
      }
    });
  }
  useEffect(() => { load(""); }, []);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    load(term);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <form onSubmit={onSubmit} style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 260px" }}>
          <Field label="Search opportunities" name="opportunity_search" hint="Opportunity number, company, title or programme">
            <input value={term} maxLength={100} onChange={(e) => setTerm(e.target.value)} autoComplete="off" />
          </Field>
        </div>
        <button type="submit" className="ta-btn ta-btn-outline" disabled={pending}>{pending ? "Searching…" : "Search"}</button>
      </form>
      <div aria-live="polite">
        {error && <p className="ta-error" role="alert" style={{ margin: 0 }}>{error}</p>}
        {!error && rows && rows.length === 0 && <p className="ta-muted-sub" style={{ margin: 0 }}>No open opportunity matches.</p>}
        {!error && rows && rows.length > 0 && (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            {rows.map((row) => (
              <li key={row.id}>
                <Link href={`/admin/sales/quotations/new?opportunityId=${row.id}`} className="ta-btn ta-btn-outline" style={{ width: "100%", justifyContent: "flex-start", textAlign: "left", flexWrap: "wrap", gap: 8 }}>
                  <strong>{row.opportunity_no}</strong>
                  <span>{row.company_name ?? "No company on file"}</span>
                  {(row.title || row.programme) && <span className="ta-muted-sub">{[row.title, row.programme].filter(Boolean).join(" · ")}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
