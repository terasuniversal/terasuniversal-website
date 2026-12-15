import Link from "next/link";
import { requireModuleCapability } from "../../../../../lib/auth/session";
import { PageHead, Card } from "../../../../../components/admin/ui";
import { createSponsorshipCommitment } from "../actions";
import { EMPTY_COMMITMENT, SponsorshipCommitmentForm } from "../SponsorshipForms";

export const metadata = { title: "New Sponsorship Reference — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

export default async function NewSponsorshipPage() {
  await requireModuleCapability("sponsorships", "edit");
  return (
    <>
      <PageHead title="New sponsorship reference" subtitle="Record an LO, PO or HRD Corp grant. Link it to a quotation from the quotation page." secondaryAction={<Link href="/admin/sponsorships" className="ta-btn ta-btn-outline">← Back to Sponsorships</Link>} />
      <Card>
        <div className="ta-card-pad"><SponsorshipCommitmentForm action={createSponsorshipCommitment} initial={EMPTY_COMMITMENT} submitLabel="Save reference" /></div>
      </Card>
    </>
  );
}
