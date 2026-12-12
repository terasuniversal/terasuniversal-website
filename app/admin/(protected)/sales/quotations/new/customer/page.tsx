import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../../../../../lib/supabase/server";
import { requireModuleCapability, requireModuleAccess, hasModuleCapability } from "../../../../../../../lib/auth/session";
import { PageHead } from "../../../../../../../components/admin/ui";
import { loadCourseCommercialOptions } from "../../../../../../../lib/sales/course-commercial";
import { defaultQuotationValidUntil } from "../../../../../../../lib/sales/document-defaults";
import { loadDocumentDefaults } from "../../../../../../../lib/sales/document-settings";
import { FinanceIntakeForm } from "./FinanceIntakeForm";

export const metadata = { title: "New Customer Quotation — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

/**
 * SF-UX02 Q1: a quotation for a new customer. Open to anyone with sales_quotations edit (the same gate as
 * create_finance_quotation_intake), never hardcoded to a person. A Sales user who holds Leads edit uses the Sales lead
 * flow for a new customer instead (D-Q1-2), so the lead keeps its normal owner and qualification path.
 */
export default async function NewCustomerQuotationPage() {
  const profile = await requireModuleCapability("sales_quotations", "edit");
  await requireModuleAccess("sales_quotations", "edit");
  if (await hasModuleCapability("sales_leads", "edit", profile)) redirect("/admin/sales/leads/new");

  const supabase = await createSupabaseServerClient();
  const courseOptions = await loadCourseCommercialOptions(supabase);
  const defaults = await loadDocumentDefaults(supabase);

  return (
    <>
      <PageHead
        title="New Customer Quotation"
        subtitle="Creates the customer's opportunity for Sales and a draft quotation together."
        action={<Link href="/admin/sales/quotations/new" className="ta-btn ta-btn-outline">← Back</Link>}
      />
      <FinanceIntakeForm
        courseOptions={courseOptions}
        initialHeader={{
          valid_until: defaultQuotationValidUntil(new Date(), defaults.quotationValidityDays),
          terms: defaults.quotationDefaultTerms,
        }}
        requestId={crypto.randomUUID()}
      />
    </>
  );
}
