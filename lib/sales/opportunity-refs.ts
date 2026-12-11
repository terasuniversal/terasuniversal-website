import type { createSupabaseServerClient } from "../supabase/server";

export interface OpportunityRef {
  id: string;
  opportunity_no: string;
  company_name: string | null;
  company_id: string | null;
}

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

// get_opportunity_refs (M-Q0a) accepts at most 200 distinct ids per call; every caller is a single page or record.
const MAX_IDS = 200;

// Reference fields of opportunities through the definer RPC instead of a direct sales_opportunities read, so Finance
// and Quotation-only users never need row access to opportunity contact columns (SF-UX02 Q0). Returns null on error so
// each page can show its own generic failure state.
export async function fetchOpportunityRefs(
  supabase: ServerClient,
  ids: ReadonlyArray<string | null | undefined>
): Promise<Map<string, OpportunityRef> | null> {
  const unique = Array.from(new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0)));
  const refs = new Map<string, OpportunityRef>();
  if (unique.length === 0) return refs;
  if (unique.length > MAX_IDS) return null;
  const { data, error } = await supabase.rpc("get_opportunity_refs", { p_ids: unique });
  if (error) return null;
  for (const row of (data ?? []) as OpportunityRef[]) refs.set(row.id, row);
  return refs;
}
