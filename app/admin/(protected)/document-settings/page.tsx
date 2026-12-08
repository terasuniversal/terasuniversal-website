import { requireRole } from "../../../../lib/auth/session";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { PageHead, Card, Badge, EmptyState, Pagination } from "../../../../components/admin/ui";
import { formatMalaysiaShortDateTime } from "../../../../lib/date-time";
import { B1_DOCUMENT_DEFAULTS, maskBankAccounts, type MaskedBankAccount } from "../../../../lib/sales/document-settings";
import { DocumentSettingsForm, type DocumentSettingsCurrent } from "./DocumentSettingsForm";

export const metadata = { title: "Document Settings — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 10;

/** Columns read here. bank_accounts is masked on the server before anything reaches the browser (AC-33). */
const VERSION_COLUMNS = "version_no, quotation_validity_days, quotation_default_terms, invoice_due_days, invoice_default_payment_terms, bank_accounts, owner_attested, change_reason, created_at";

interface VersionRow {
  version_no: number;
  quotation_validity_days: number;
  quotation_default_terms: string;
  invoice_due_days: number;
  invoice_default_payment_terms: string;
  bank_accounts: unknown;
  owner_attested: boolean;
  change_reason: string;
  created_at: string;
}

interface VersionSummary {
  versionNo: number;
  createdAt: string;
  quotationValidityDays: number;
  invoiceDueDays: number;
  ownerAttested: boolean;
  changeReason: string;
  banks: MaskedBankAccount[];
}

function readFailed(step: string, error: { code?: string } | null): never {
  console.error("Document settings read failed", { step, code: error?.code ?? null });
  throw new Error("The document settings could not be loaded. Reload the page and try again.");
}

function summarize(row: VersionRow): VersionSummary {
  return {
    versionNo: row.version_no,
    createdAt: row.created_at,
    quotationValidityDays: row.quotation_validity_days,
    invoiceDueDays: row.invoice_due_days,
    ownerAttested: row.owner_attested,
    changeReason: row.change_reason,
    banks: maskBankAccounts(row.bank_accounts),
  };
}

function BankLines({ banks }: { banks: MaskedBankAccount[] }) {
  if (banks.length === 0) return <span className="ta-muted">No account (default block)</span>;
  return (
    <span style={{ display: "grid", gap: 2 }}>
      {banks.map((b) => (
        <span key={b.bankCode}>
          {b.bankLabel} {b.maskedNumber}
          {b.showOnPayable ? "" : " · hidden"}
          {b.hasQr ? " · QR" : ""}
        </span>
      ))}
    </span>
  );
}

/**
 * SF-UX02 B2 (D-B2-1..4): Super Admin only. Shows the active version and the version history (masked) and saves a new
 * version. Every version is kept; nothing here edits or deletes one.
 */
export default async function DocumentSettingsPage({ searchParams }: { searchParams: Promise<{ page?: string; saved?: string }> }) {
  await requireRole("super_admin");
  const sp = await searchParams;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const from = (page - 1) * PAGE_SIZE;

  const supabase = await createSupabaseServerClient();
  const [
    { data: latestRows, error: latestError },
    { data: listRows, error: listError, count },
  ] = await Promise.all([
    supabase.from("document_settings_versions").select(VERSION_COLUMNS).order("version_no", { ascending: false }).limit(1),
    supabase.from("document_settings_versions").select(VERSION_COLUMNS, { count: "exact" }).order("version_no", { ascending: false }).range(from, from + PAGE_SIZE - 1),
  ]);
  if (latestError) readFailed("latest", latestError);
  if (listError) readFailed("list", listError);

  const latest = ((latestRows ?? []) as VersionRow[])[0] ?? null;
  const versions = ((listRows ?? []) as VersionRow[]).map(summarize);
  const pageCount = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const savedVersion = Number.parseInt(sp.saved ?? "", 10);

  const current: DocumentSettingsCurrent = latest
    ? {
        baseVersion: latest.version_no,
        quotationValidityDays: latest.quotation_validity_days,
        quotationDefaultTerms: latest.quotation_default_terms,
        invoiceDueDays: latest.invoice_due_days,
        invoiceDefaultPaymentTerms: latest.invoice_default_payment_terms,
        ownerAttested: latest.owner_attested,
        banks: maskBankAccounts(latest.bank_accounts),
      }
    : {
        baseVersion: 0,
        quotationValidityDays: B1_DOCUMENT_DEFAULTS.quotationValidityDays,
        quotationDefaultTerms: B1_DOCUMENT_DEFAULTS.quotationDefaultTerms,
        invoiceDueDays: B1_DOCUMENT_DEFAULTS.invoiceDueDays,
        invoiceDefaultPaymentTerms: B1_DOCUMENT_DEFAULTS.invoiceDefaultPaymentTerms,
        ownerAttested: false,
        banks: [],
      };

  return (
    <>
      <PageHead
        title="Document Settings"
        subtitle={latest ? `Active version: v${latest.version_no}. Saving creates a new version; older versions are kept.` : "No version saved yet. Quotations and invoices use the built-in defaults and the existing payment block."}
      />

      {Number.isInteger(savedVersion) && savedVersion > 0 && (
        <div className="ta-alert ta-alert-success" role="status">Version v{savedVersion} saved. New quotations and invoices use it from now on; issued invoices keep their own payment block.</div>
      )}

      <DocumentSettingsForm current={current} />

      <Card title="Version history">
        {versions.length === 0 ? (
          <EmptyState title="No versions yet" message="The first saved version appears here." />
        ) : (
          <>
            <div className="ta-table-wrap ta-doc-settings-table">
              <table className="ta-table">
                <thead>
                  <tr>
                    <th>Version</th>
                    <th>Saved</th>
                    <th>Validity</th>
                    <th>Invoice due</th>
                    <th>Accounts</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {versions.map((v) => (
                    <tr key={v.versionNo}>
                      <td>
                        <strong>v{v.versionNo}</strong>{" "}
                        {v.versionNo === latest?.version_no && <Badge status="active" label="Active" />}
                      </td>
                      <td>{formatMalaysiaShortDateTime(v.createdAt)}</td>
                      <td>{v.quotationValidityDays} days</td>
                      <td>{v.invoiceDueDays} days</td>
                      <td><BankLines banks={v.banks} /></td>
                      <td style={{ whiteSpace: "pre-wrap" }}>{v.changeReason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="ta-doc-settings-cards" aria-label="Version history">
              {versions.map((v) => (
                <li key={v.versionNo} className="ta-doc-settings-card">
                  <div className="ta-doc-settings-card-head">
                    <strong>v{v.versionNo}</strong>
                    {v.versionNo === latest?.version_no && <Badge status="active" label="Active" />}
                  </div>
                  <dl>
                    <dt>Saved</dt><dd>{formatMalaysiaShortDateTime(v.createdAt)}</dd>
                    <dt>Validity</dt><dd>{v.quotationValidityDays} days</dd>
                    <dt>Invoice due</dt><dd>{v.invoiceDueDays} days</dd>
                    <dt>Accounts</dt><dd><BankLines banks={v.banks} /></dd>
                    <dt>Reason</dt><dd style={{ whiteSpace: "pre-wrap" }}>{v.changeReason}</dd>
                  </dl>
                </li>
              ))}
            </ul>
            <Pagination page={page} pageCount={pageCount} basePath="/admin/document-settings" />
          </>
        )}
      </Card>
    </>
  );
}
