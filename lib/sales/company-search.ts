import { buildIlikeOrFilter } from "../search";
import type { createSupabaseServerClient } from "../supabase/server";

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export interface CompanyCandidate {
  id: string;
  company_id: string;
  company_name: string;
  industry: string | null;
  person_in_charge: string | null;
}

/**
 * SF-UX02 D1 (A-3) sponsor picker: the same read as ONB-1's "Link Existing Company" (live companies by name, ten at
 * most), under the caller's RLS; the caller applies its module guard first. The term goes through the SEC-01 filter
 * builder (lib/search.ts), so names such as "XYZ (M) Sdn Bhd" match literally; searchCompaniesForLink itself is left
 * as it is (frozen SEC-01-BL1 call site). Never creates a company. A failed read is logged by code and returns no
 * candidates, so the free-text sponsor name still works.
 */
export async function searchCompanyCandidates(supabase: ServerClient, raw: string): Promise<CompanyCandidate[]> {
  const filter = buildIlikeOrFilter(["company_name"], raw);
  if (filter.kind !== "ok") return [];
  const { data, error } = await supabase
    .from("companies")
    .select("id, company_id, company_name, industry, person_in_charge")
    .is("deleted_at", null)
    .or(filter.filter)
    .order("company_name")
    .limit(10);
  if (error) {
    console.error("sponsor company search failed", { code: error.code ?? null });
    return [];
  }
  return (data ?? []) as CompanyCandidate[];
}
