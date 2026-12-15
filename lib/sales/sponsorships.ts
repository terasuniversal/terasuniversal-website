import { formatMalaysiaShortDate, malaysiaTodayIso } from "../date-time";
import type {
  SponsorshipCommitmentListItem,
  SponsorshipCommitmentStatus,
  SponsorshipCommitmentType,
  SponsorshipCommitmentUsage,
  SponsorshipPoKind,
  SponsorshipSponsorKind,
} from "../supabase/database.types";

/**
 * SF-UX02 D1 (Release 1): display helpers for sponsorship commitments. A commitment (LO, PO, HRD Corp grant) is a
 * promise to pay, never a payment: nothing here changes or derives Booked, Billed, Collected or Outstanding, and no
 * total is computed in TypeScript (A-5). Every figure shown comes from list_sponsorship_commitments or
 * get_sponsorship_commitment_usage.
 */

export const COMMITMENT_TYPE_LABELS: Record<SponsorshipCommitmentType, string> = {
  LO: "LO",
  PO: "PO",
  HRD_GRANT: "HRD Corp Grant",
};

export const PO_KIND_LABELS: Record<SponsorshipPoKind, string> = {
  purchase_order: "Purchase Order",
  local_order: "Local Order",
};

export const SPONSOR_KIND_LABELS: Record<SponsorshipSponsorKind, string> = {
  customer: "Customer",
  employer: "Employer",
  third_party: "Third party",
  government: "Government",
  hrd_corp: "HRD Corp",
};

export const COMMITMENT_STATUS_LABELS: Record<SponsorshipCommitmentStatus, string> = {
  active: "Active",
  closed: "Closed",
  cancelled: "Cancelled",
};

/** The document label for one commitment: LO / PO / Local Order / HRD Corp Grant (D1 v1.1 §6). */
export function commitmentKindLabel(type: SponsorshipCommitmentType, poKind: SponsorshipPoKind | null): string {
  if (type === "PO" && poKind === "local_order") return PO_KIND_LABELS.local_order;
  return COMMITMENT_TYPE_LABELS[type];
}

/** "expired" is derived from valid_until (Malaysia calendar day), never stored (D1 v1.1 §2.1). */
export function isCommitmentExpired(validUntil: string | null, today: string = malaysiaTodayIso()): boolean {
  return Boolean(validUntil) && String(validUntil) < today;
}

export function formatRm(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return `RM ${Number(value).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const TYPES = new Set<string>(["LO", "PO", "HRD_GRANT"]);
const PO_KINDS = new Set<string>(["purchase_order", "local_order"]);
const SPONSOR_KINDS = new Set<string>(["customer", "employer", "third_party", "government", "hrd_corp"]);

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

// --------------------------------------------------------------------
// invoices.sponsorship_snapshot (M-D1c)
// --------------------------------------------------------------------

export interface SponsorshipSnapshotCommitment {
  type: SponsorshipCommitmentType;
  poKind: SponsorshipPoKind | null;
  sponsorKind: SponsorshipSponsorKind;
  sponsorName: string;
  sponsorRegistrationNo: string | null;
  referenceNo: string;
  issuedDate: string | null;
  validUntil: string | null;
  expectedAmount: number | null;
}

/**
 * "none": NULL (a draft, or an invoice issued before D1; no backfill). 0: issued with no linked commitment.
 * 1: the commitments frozen at issue. "invalid": anything else, shown as unavailable and never printed.
 */
export type SponsorshipSnapshot =
  | { version: "none" }
  | { version: 0 }
  | { version: 1; commitments: SponsorshipSnapshotCommitment[] }
  | { version: "invalid" };

function parseSnapshotCommitment(raw: unknown): SponsorshipSnapshotCommitment | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entry = raw as Record<string, unknown>;
  const type = entry.type;
  const sponsorKind = entry.sponsor_kind;
  const poKind = entry.po_kind ?? null;
  if (typeof type !== "string" || !TYPES.has(type)) return null;
  if (typeof sponsorKind !== "string" || !SPONSOR_KINDS.has(sponsorKind)) return null;
  if (poKind !== null && (typeof poKind !== "string" || !PO_KINDS.has(poKind))) return null;
  if (typeof entry.sponsor_name !== "string" || typeof entry.reference_no !== "string") return null;
  const expected = entry.expected_amount;
  if (expected !== null && expected !== undefined && (typeof expected !== "number" || !Number.isFinite(expected))) return null;
  return {
    type: type as SponsorshipCommitmentType,
    poKind: poKind as SponsorshipPoKind | null,
    sponsorKind: sponsorKind as SponsorshipSponsorKind,
    sponsorName: entry.sponsor_name,
    sponsorRegistrationNo: optionalText(entry.sponsor_registration_no),
    referenceNo: entry.reference_no,
    issuedDate: optionalText(entry.issued_date),
    validUntil: optionalText(entry.valid_until),
    expectedAmount: typeof expected === "number" ? expected : null,
  };
}

/** Reads invoices.sponsorship_snapshot. The only reader of that column (the invoice page and the invoice PDF use it). */
export function parseSponsorshipSnapshot(raw: unknown): SponsorshipSnapshot {
  if (raw === null || raw === undefined) return { version: "none" };
  if (typeof raw !== "object" || Array.isArray(raw)) return { version: "invalid" };
  const snapshot = raw as Record<string, unknown>;
  if (snapshot.v === 0 && Object.keys(snapshot).length === 1) return { version: 0 };
  if (snapshot.v !== 1 || !Array.isArray(snapshot.commitments) || snapshot.commitments.length === 0) return { version: "invalid" };
  const commitments: SponsorshipSnapshotCommitment[] = [];
  for (const entry of snapshot.commitments) {
    const parsed = parseSnapshotCommitment(entry);
    if (!parsed) return { version: "invalid" };
    commitments.push(parsed);
  }
  return { version: 1, commitments };
}

/**
 * Printed lines of the invoice PDF block "Sponsorship / Purchase Order References" (v=1 only): kind, reference,
 * sponsor, registration number and dates. No amount is printed: expected_amount is internal planning data.
 */
export function sponsorshipSnapshotLines(commitments: SponsorshipSnapshotCommitment[]): string[] {
  return commitments.map((commitment) => {
    const parts = [
      `${commitmentKindLabel(commitment.type, commitment.poKind)} ${commitment.referenceNo}`,
      commitment.sponsorRegistrationNo ? `${commitment.sponsorName} (Reg. No. ${commitment.sponsorRegistrationNo})` : commitment.sponsorName,
    ];
    if (commitment.issuedDate) parts.push(`Issued ${formatMalaysiaShortDate(commitment.issuedDate)}`);
    if (commitment.validUntil) parts.push(`Valid until ${formatMalaysiaShortDate(commitment.validUntil)}`);
    return parts.join(" · ");
  });
}

// --------------------------------------------------------------------
// RPC results (the server client is untyped at its boundary; these check the shape the D1 RPCs return)
// --------------------------------------------------------------------

export function readCommitmentList(data: unknown): { total: number; items: SponsorshipCommitmentListItem[] } {
  const value = (data ?? {}) as { total?: unknown; items?: unknown };
  const items = Array.isArray(value.items) ? (value.items as SponsorshipCommitmentListItem[]) : [];
  const total = typeof value.total === "number" ? value.total : Number(value.total ?? 0) || 0;
  return { total, items };
}

export function readCommitmentUsage(data: unknown): Map<string, SponsorshipCommitmentUsage> {
  const rows = Array.isArray(data) ? (data as SponsorshipCommitmentUsage[]) : [];
  return new Map(rows.map((row) => [row.commitment_id, row]));
}

// --------------------------------------------------------------------
// Error messages: the D1 RPCs raise 42501 'forbidden', P0001 'invalid_input:<field>' or a P0001 state code.
// Database text never reaches the page (N-Q0-1); unknown codes get a generic message.
// --------------------------------------------------------------------

const FIELD_LABELS: Record<string, string> = {
  commitment_type: "type",
  po_kind: "PO kind",
  sponsor_kind: "sponsor type",
  sponsor_company_id: "company",
  sponsor_name: "sponsor name",
  sponsor_registration_no: "registration number",
  reference_no: "reference number",
  valid_until: "valid until date",
  issued_date: "issued date",
  amount_limit: "amount",
  expected_amount: "expected amount",
  notes: "notes",
  reason: "reason",
  format: "date or amount",
};

const STATE_MESSAGES: Record<string, string> = {
  forbidden: "You do not have permission for this sponsorship action.",
  duplicate_commitment: "A sponsorship reference with the same type, sponsor and reference number already exists.",
  commitment_not_found: "This sponsorship reference no longer exists. Reload the page.",
  commitment_not_active: "This sponsorship reference is closed or cancelled, so it can no longer be changed or linked.",
  commitment_frozen: "An invoice that uses this reference has already been issued. Only the notes and the valid-until date can still change.",
  commitment_not_cancellable: "This sponsorship reference is already cancelled.",
  commitment_test_mismatch: "A test record and a live record cannot be linked together.",
  quotation_not_found: "This quotation could not be found. Reload the page.",
  quotation_not_linkable: "Only a draft, sent or accepted quotation can take a sponsorship reference.",
  already_linked: "This reference is already linked to the quotation.",
  not_linked: "This reference is no longer linked to the quotation. Reload the page.",
  invoice_already_issued: "The invoice for this quotation has already been issued, so its sponsorship references are frozen. Use Void & revise if a reference must change.",
  invoice_created_concurrently: "An invoice was created for this quotation at the same moment. Nothing was changed. Reload the page and try again.",
  invoice_not_found: "This invoice could not be found. Reload the page.",
  invoice_not_eligible: "An exemption can only be granted on an issued or partially paid invoice.",
  exemption_already_active: "This invoice already has an active exemption.",
  exemption_not_found: "This exemption could not be found. Reload the page.",
  exemption_not_active: "This exemption has already been revoked.",
};

/** A readable message for a D1 RPC error, or a generic one. The code only goes to the server log. */
export function sponsorshipRpcErrorMessage(error: { code?: string | null; message?: string | null } | null): string {
  const text = String(error?.message ?? "").trim();
  if (error?.code === "42501") return STATE_MESSAGES.forbidden;
  if (text.startsWith("invalid_input:")) {
    const field = text.slice("invalid_input:".length).trim();
    return `Check the ${FIELD_LABELS[field] ?? "highlighted"} field and try again.`;
  }
  return STATE_MESSAGES[text] ?? "The sponsorship change could not be saved. Reload the page and try again.";
}

/** The code part of an RPC error, for console.error context (never the full message or row data). */
export function sponsorshipRpcErrorCode(error: { code?: string | null; message?: string | null } | null): string | null {
  const text = String(error?.message ?? "").trim();
  if (text.startsWith("invalid_input:")) return text;
  return STATE_MESSAGES[text] ? text : error?.code ?? null;
}
