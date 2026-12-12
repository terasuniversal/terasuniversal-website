import Link from "next/link";
import { createSupabaseServerClient } from "../../../../../../lib/supabase/server";
import { requireModuleCapability, requireModuleAccess, hasModuleCapability } from "../../../../../../lib/auth/session";
import { PageHead, Card, ReadErrorState } from "../../../../../../components/admin/ui";
import { OpportunityPicker } from "./OpportunityPicker";
import { QuotationItemsEditor } from "../QuotationItemsEditor";
import { createQuotation } from "../actions";
import type { SalesOpportunityRow } from "../../../../../../lib/sales/crm";
import { loadCourseCommercialOptions } from "../../../../../../lib/sales/course-commercial";
import { defaultQuotationValidUntil } from "../../../../../../lib/sales/document-defaults";
import { loadDocumentDefaults } from "../../../../../../lib/sales/document-settings";
import { fetchOpportunityRefs } from "../../../../../../lib/sales/opportunity-refs";

export const metadata = { title: "New Quotation — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Task 8: quotations are always created FROM an opportunity. SF-UX02 Q1 adds the ways to reach one:
 * - no opportunityId: choose an open opportunity (picker), or start a new customer (Finance intake, which creates the
 *   lead and opportunity itself). Sales users who hold Leads edit are sent to the Sales lead flow instead (D-Q1-2).
 * - opportunityId the user can read (Sales): the existing pre-filled flow, unchanged.
 * - opportunityId the user cannot read (Finance): only an opportunity the picker would offer (QC-2, checked here and
 *   again in createQuotation); company name, registration and billing address only, contact typed in (QC-4).
 * Participant count is never turned into a priced line (Task 8: "Do not silently fabricate pricing").
 */
export default async function NewQuotationPage({ searchParams }: { searchParams: Promise<{ opportunityId?: string }> }) {
  // B6-F5 (SF-FT02 W2): the same gate as createQuotation and create_quotation_with_items, not the Admin role.
  const profile = await requireModuleCapability("sales_quotations", "edit");
  await requireModuleAccess("sales_quotations", "edit");
  const sp = await searchParams;

  if (!sp.opportunityId) {
    const salesLeadFlow = await hasModuleCapability("sales_leads", "edit", profile);
    return (
      <>
        <PageHead
          title="New Quotation"
          subtitle="Quote an open opportunity, or start a quotation for a new customer."
          action={<Link href="/admin/sales/quotations" className="ta-btn ta-btn-outline">← Back to Quotations</Link>}
        />
        <Card title="Existing customer or opportunity">
          <div className="ta-card-pad"><OpportunityPicker /></div>
        </Card>
        <Card title="New customer">
          <div className="ta-card-pad" style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13.5 }}>
            {salesLeadFlow ? (
              <>
                <p style={{ margin: 0 }}>Record the new customer as a lead, convert it to an opportunity, then quote it from there.</p>
                <Link href="/admin/sales/leads/new" className="ta-btn ta-btn-outline" style={{ alignSelf: "flex-start" }}>New Lead</Link>
              </>
            ) : (
              <>
                <p style={{ margin: 0 }}>Enter the customer and the course, items and pricing. The opportunity is created for Sales with the quotation.</p>
                <Link href="/admin/sales/quotations/new/customer" className="ta-btn ta-btn-primary" style={{ alignSelf: "flex-start" }}>Quote a new customer</Link>
              </>
            )}
          </div>
        </Card>
      </>
    );
  }

  // A hand-typed id that is not a uuid is simply not quotable; it is never sent to the database.
  if (!UUID_PATTERN.test(sp.opportunityId)) {
    return (
      <>
        <PageHead title="New Quotation" action={<Link href="/admin/sales/quotations/new" className="ta-btn ta-btn-outline">← Choose an opportunity</Link>} />
        <ReadErrorState title="Opportunity not open for quoting" message="This opportunity is closed, archived or not available to you. Choose an open opportunity." />
      </>
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data: opportunity, error: opportunityError } = await supabase.from("sales_opportunities").select("*").eq("id", sp.opportunityId).maybeSingle();
  if (opportunityError) return <><PageHead title="New Quotation" /><ReadErrorState message="The opportunity could not be loaded. Retry the page." /></>;
  const courseOptions = await loadCourseCommercialOptions(supabase);
  // SF-UX02 B2: terms and validity from the active Document Settings version (the B1 values when none is saved).
  const defaults = await loadDocumentDefaults(supabase);

  if (!opportunity) {
    // Not readable by this user: quote it only if the picker would offer it (QC-2).
    const { data: quotable, error: quotableError } = await supabase.rpc("is_quotable_opportunity", { p_opportunity_id: sp.opportunityId });
    if (quotableError) return <><PageHead title="New Quotation" /><ReadErrorState message="The opportunity could not be checked. Retry the page." /></>;
    if (quotable !== true) {
      return (
        <>
          <PageHead title="New Quotation" action={<Link href="/admin/sales/quotations/new" className="ta-btn ta-btn-outline">← Choose an opportunity</Link>} />
          <ReadErrorState title="Opportunity not open for quoting" message="This opportunity is closed, archived or not available to you. Choose an open opportunity." />
        </>
      );
    }
    const refs = await fetchOpportunityRefs(supabase, [sp.opportunityId]);
    const ref = refs?.get(sp.opportunityId) ?? null;
    if (!ref) return <><PageHead title="New Quotation" /><ReadErrorState message="The opportunity could not be loaded. Retry the page." /></>;
    const companyResult = ref.company_id
      ? await supabase.from("companies").select("company_name, registration_no, billing_address, address").eq("id", ref.company_id).maybeSingle()
      : { data: null, error: null };
    if (companyResult.error) return <><PageHead title="New Quotation" /><ReadErrorState message="The company details could not be loaded. Retry the page." /></>;
    const company = companyResult.data;

    return (
      <>
        <PageHead
          title="New Quotation"
          subtitle={`For ${ref.opportunity_no} — ${ref.company_name ?? "No company on file"}`}
          action={<Link href="/admin/sales/quotations/new" className="ta-btn ta-btn-outline">← Choose an opportunity</Link>}
        />
        <Card title="Quoting For">
          <div className="ta-card-pad" style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 13.5 }}>
            <div><strong>Opportunity:</strong> {ref.opportunity_no}</div>
            <div><strong>Company:</strong> {ref.company_name ?? "—"}</div>
          </div>
        </Card>
        <QuotationItemsEditor
          action={createQuotation.bind(null, sp.opportunityId)}
          initialHeader={{
            customer_company_name: company?.company_name ?? ref.company_name,
            customer_registration_no: company?.registration_no,
            billing_address: company?.billing_address ?? company?.address ?? "",
            training_service_address: "",
            valid_until: defaultQuotationValidUntil(new Date(), defaults.quotationValidityDays),
            terms: defaults.quotationDefaultTerms,
          }}
          courseOptions={courseOptions}
          submitLabel="Create Quotation"
          requestId={crypto.randomUUID()}
        />
      </>
    );
  }

  const opp = opportunity as SalesOpportunityRow;
  const companyResult = opp.company_id
    ? await supabase.from("companies").select("company_name, registration_no, email, phone, person_in_charge, pic_email, pic_phone, billing_address, address").eq("id", opp.company_id).maybeSingle()
    : { data: null, error: null };
  if (companyResult.error) return <><PageHead title="New Quotation" /><ReadErrorState message="The company details could not be loaded. Retry the page." /></>;
  const company = companyResult.data;
  const customerEmail = company?.email ?? company?.pic_email ?? opp.contact_email ?? "";
  const customerPhone = company?.phone ?? company?.pic_phone ?? opp.contact_phone ?? "";
  const customerContact = company?.person_in_charge ?? opp.contact_person ?? "";
  const billingAddress = company?.billing_address ?? company?.address ?? "";

  return (
    <>
      <PageHead
        title="New Quotation"
        subtitle={`For ${opp.opportunity_no} — ${opp.company_name ?? "No company on file"}`}
        action={<Link href={`/admin/sales/opportunities/${opp.id}`} className="ta-btn ta-btn-outline">← Back to Opportunity</Link>}
      />

      <Card title="Quoting For">
        <div className="ta-card-pad" style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 13.5 }}>
          <div><strong>Company:</strong> {opp.company_name ?? "—"}</div>
          <div><strong>Contact:</strong> {opp.contact_person ?? "—"}</div>
          <div><strong>Programme:</strong> {opp.programme ?? "—"}</div>
        </div>
      </Card>

      <QuotationItemsEditor
        action={createQuotation.bind(null, opp.id)}
        initialHeader={{
          customer_company_name: company?.company_name ?? opp.company_name,
          customer_contact_name: customerContact,
          customer_registration_no: company?.registration_no,
          customer_email: customerEmail,
          customer_phone: customerPhone,
          billing_address: billingAddress,
          training_service_address: "",
          // SF-UX02 D-B-1 / D-B-2 / B2: the settings' T&C and validity, counted from today (MYT).
          valid_until: defaultQuotationValidUntil(new Date(), defaults.quotationValidityDays),
          terms: defaults.quotationDefaultTerms,
        }}
        courseOptions={courseOptions}
        submitLabel="Create Quotation"
        requestId={crypto.randomUUID()}
      />
    </>
  );
}