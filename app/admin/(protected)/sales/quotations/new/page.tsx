import Link from "next/link";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "../../../../../../lib/supabase/server";
import { requireModuleCapability, requireModuleAccess } from "../../../../../../lib/auth/session";
import { PageHead, Card } from "../../../../../../components/admin/ui";
import { QuotationItemsEditor } from "../QuotationItemsEditor";
import { createQuotation } from "../actions";
import type { SalesOpportunityRow } from "../../../../../../lib/sales/crm";
import { loadCourseCommercialOptions } from "../../../../../../lib/sales/course-commercial";
import { defaultQuotationValidUntil } from "../../../../../../lib/sales/document-defaults";
import { loadDocumentDefaults } from "../../../../../../lib/sales/document-settings";

export const metadata = { title: "New Quotation — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

/**
 * Task 8: quotations are always created FROM an opportunity — there is no
 * standalone "blank" quotation flow, matching the business flow (Lead →
 * Opportunity → Quotation). Pre-fills company/contact/programme from the
 * opportunity; participant count (if the opportunity came from a proposal
 * request with a real headcount) is shown as context but never silently
 * turned into a priced line item — staff enters real pricing manually
 * (Task 8: "Do not silently fabricate pricing").
 */
export default async function NewQuotationPage({ searchParams }: { searchParams: Promise<{ opportunityId?: string }> }) {
  // B6-F5 (SF-FT02 W2): the same gate as createQuotation and create_quotation_with_items, not the Admin role.
  await requireModuleCapability("sales_quotations", "edit");
  await requireModuleAccess("sales_quotations", "edit");
  const sp = await searchParams;
  if (!sp.opportunityId) notFound();

  const supabase = await createSupabaseServerClient();
  const { data: opportunity } = await supabase.from("sales_opportunities").select("*").eq("id", sp.opportunityId).maybeSingle();
  if (!opportunity) notFound();
  const opp = opportunity as SalesOpportunityRow;
  const { data: company } = opp.company_id
    ? await supabase.from("companies").select("company_name, registration_no, email, phone, person_in_charge, pic_email, pic_phone, billing_address, address").eq("id", opp.company_id).maybeSingle()
    : { data: null };
  const customerEmail = company?.email ?? company?.pic_email ?? opp.contact_email ?? "";
  const customerPhone = company?.phone ?? company?.pic_phone ?? opp.contact_phone ?? "";
  const customerContact = company?.person_in_charge ?? opp.contact_person ?? "";
  const billingAddress = company?.billing_address ?? company?.address ?? "";
  const courseOptions = await loadCourseCommercialOptions(supabase);
  // SF-UX02 B2: terms and validity from the active Document Settings version (the B1 values when none is saved).
  const defaults = await loadDocumentDefaults(supabase);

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
