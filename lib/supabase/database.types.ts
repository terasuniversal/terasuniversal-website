/**
 * Database types.
 *
 * This is a curated, hand-written subset covering the tables the reference
 * modules use. For the FULL, always-accurate type set, regenerate after any
 * migration with the Supabase CLI:
 *
 *   npx supabase gen types typescript --project-id <ref> --schema public \
 *     > lib/supabase/database.types.ts
 *
 * Keeping this file in the repo means TypeScript works before you run the
 * generator, and CI can regenerate it.
 */

export type ContentStatus = "draft" | "scheduled" | "published" | "archived";
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];
export type UserRole =
  | "super_admin"
  | "admin"
  | "editor"
  | "trainer"
  | "client"
  | "participant";
export type StaffDepartment =
  | "sales"
  | "marketing"
  | "training_operations"
  | "finance"
  | "administration"
  | "management"
  | "hr";
export type ModuleAccessLevel = "view" | "edit" | "admin";
export type EnquiryStatus =
  | "new"
  | "in_review"
  | "assigned"
  | "responded"
  | "closed"
  | "archived";
export type ProposalStatus =
  | "new"
  | "in_review"
  | "assigned"
  | "quoted"
  | "won"
  | "lost"
  | "archived";
export type ScheduleStatus =
  | "open"
  | "closing_soon"
  | "full"
  | "in_progress"
  | "completed"
  | "cancelled";
export type CourseDeliveryMode =
  | "public"
  | "in_house"
  | "onsite"
  | "online"
  | "hybrid";
export type CertificateType = "participation" | "completion" | "competency";
export type ParticipantSkillArea =
  | "theory_session"
  | "practical_training"
  | "safety_awareness"
  | "practical_assessment";
export type ParticipantSkillStatus = "not_recorded" | "completed" | "passed" | "failed";
export type CertificateSkillArea =
  | "theory_session"
  | "practical_training"
  | "safety_awareness"
  | "practical_assessment"
  | "attendance_requirement";
export type CertificateSkillStatus = "not_recorded" | "completed" | "passed" | "failed" | "met" | "not_met";
export type MarketingCampaignChannel =
  | "meta_ads" | "facebook_organic" | "instagram" | "tiktok" | "google"
  | "whatsapp" | "email" | "website" | "event" | "referral" | "other";
export type MarketingCampaignStatus = "draft" | "active" | "completed" | "archived";
export type MarketingContactStatus = "new" | "nurturing" | "sales_ready" | "promoted" | "archived";
export type MarketingContactSource = "manual" | "newsletter" | "event" | "referral" | "import" | "website" | "other";
export type MarketingContactConsentStatus = "not_set" | "opted_in" | "opted_out";
export type LeadAttributionSource = "facebook" | "tiktok" | "whatsapp" | "website" | "referral" | "other";
export type MarketingContactEventType = "created" | "status_changed" | "note_added" | "campaign_linked" | "consent_changed" | "unsubscribed" | "promoted_to_sales";

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  job_title: string | null;
  role: UserRole;
  department: StaffDepartment | null;
  is_active: boolean;
  access_control_enabled: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Course {
  id: string;
  title: string;
  slug: string;
  category: string | null;
  summary: string | null;
  overview: string | null;
  objectives: string[];
  duration: string | null;
  delivery_modes: CourseDeliveryMode[];
  target_audience: string[];
  requirements: string[];
  modules: { title: string; items?: string[] }[];
  faq: { q: string; a: string }[];
  brochure_media_id: string | null;
  hero_image_url: string | null;
  fee: number | null;
  status: ContentStatus;
  featured: boolean;
  sort_order: number;
  seo_title: string | null;
  seo_description: string | null;
  seo_keywords: string[];
  published_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  certificate_type: CertificateType;
  attendance_min_percent: number;
  assessment_required: boolean;
  competency_required: boolean;
  certificate_generation_enabled: boolean;
  certificate_template_id: string | null;
}

export interface CourseCommercialProfile {
  id: string;
  course_id: string;
  standard_display_name: string;
  hrdf_display_name: string | null;
  hrdf_claimable: boolean;
  quotation_description: string;
  package_includes: Json[];
  accommodation_included_default: boolean;
  accommodation_description_default: string | null;
  meals_included_default: boolean;
  meals_description_default: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export type HrdfClaimStatus =
  | "grant_pending" | "grant_approved" | "grant_rejected"
  | "training_in_progress" | "training_completed" | "claim_ready"
  | "claim_submitted" | "claim_approved" | "claim_rejected"
  | "payment_received" | "cancelled";

export interface HrdfClaim {
  id: string;
  invoice_id: string;
  training_schedule_id: string | null;
  status: HrdfClaimStatus;
  hrdf_items_snapshot: Json[];
  invoice_number_snapshot: string;
  invoice_total_snapshot: number;
  currency: string;
  grant_reference: string | null;
  grant_application_date: string | null;
  grant_approved_date: string | null;
  grant_amount: number | null;
  claim_reference: string | null;
  claim_submitted_date: string | null;
  claim_amount: number | null;
  approved_amount: number | null;
  claim_approved_date: string | null;
  claim_rejected_date: string | null;
  rejection_reason: string | null;
  payment_received_date: string | null;
  payment_received_amount: number;
  payment_reference: string | null;
  remarks: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Enquiry {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  subject: string | null;
  message: string;
  source: string | null;
  status: EnquiryStatus;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ProposalRequest {
  id: string;
  company_name: string;
  contact_person: string;
  job_title: string | null;
  email: string;
  phone: string;
  industry: string | null;
  category: string | null;
  programme: string | null;
  participants: number | null;
  location: string | null;
  preferred_month: string | null;
  budget: string | null;
  objectives: string | null;
  notes: string | null;
  status: ProposalStatus;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ParticipantSkillResult {
  id: string;
  schedule_id: string;
  participant_id: string;
  area: ParticipantSkillArea;
  status: ParticipantSkillStatus;
  score: number | null;
  notes: string | null;
  assessed_by: string | null;
  assessed_at: string | null;
  locked: boolean;
  locked_at: string | null;
  locked_by: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface CertificateSkillResult {
  id: string;
  certificate_id: string;
  area: CertificateSkillArea;
  status: CertificateSkillStatus;
  score: number | null;
  notes: string | null;
  source_skill_result_id: string | null;
  created_at: string;
}

export interface MarketingCampaign {
  id: string;
  campaign_number: string;
  name: string;
  channel: MarketingCampaignChannel;
  status: MarketingCampaignStatus;
  objective: string | null;
  start_date: string | null;
  end_date: string | null;
  budget: number | null;
  actual_spend: number | null;
  owner_id: string | null;
  course_id: string | null;
  utm_campaign: string | null;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MarketingContact {
  id: string;
  contact_number: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  status: MarketingContactStatus;
  source: MarketingContactSource;
  source_campaign_id: string | null;
  consent_status: MarketingContactConsentStatus;
  consent_source: string | null;
  consented_at: string | null;
  unsubscribed_at: string | null;
  owner_id: string | null;
  promoted_lead_metadata_id: string | null;
  promoted_at: string | null;
  next_follow_up_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

/** Row shape of public.sales_lead_contact_overrides: one complete corrected contact record per lead. */
export interface SalesLeadContactOverride {
  id: string;
  lead_metadata_id: string;
  contact_name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  version: number;
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MarketingContactEvent {
  id: string;
  contact_id: string;
  event_type: MarketingContactEventType;
  note: string | null;
  campaign_id: string | null;
  lead_metadata_id: string | null;
  actor_id: string | null;
  created_at: string;
}

export interface SalesLeadAttribution {
  id: string;
  lead_metadata_id: string;
  source: LeadAttributionSource;
  campaign_id: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface SalesInternalLeadSource {
  id: string;
  contact_name: string;
  email: string | null;
  phone: string | null;
  company_name: string | null;
  course_interest: string | null;
  notes: string | null;
  // SF-UX02 M-Q1a (20261212090000): 'sales_manual' (default) or 'finance_intake'.
  intake_channel: "sales_manual" | "finance_intake";
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

/** Exact staging-generated row shape for the Sales Lead qualification fields. */
export interface SalesLeadMetadata {
  assigned_to: string | null;
  created_at: string;
  disqualification_reason: string | null;
  follow_up_at: string | null;
  id: string;
  is_test: boolean;
  lead_source: string;
  lost_reason: string | null;
  priority: string;
  qualification_changed_at: string | null;
  qualification_changed_by: string | null;
  qualification_reason: string | null;
  qualification_status: string;
  source_id: string;
  status: string;
  temperature: string | null;
  updated_at: string;
  won_at: string | null;
}

export interface SalesLeadMetadataInsert {
  assigned_to?: string | null;
  created_at?: string;
  disqualification_reason?: string | null;
  follow_up_at?: string | null;
  id?: string;
  is_test?: boolean;
  lead_source: string;
  lost_reason?: string | null;
  priority?: string;
  qualification_changed_at?: string | null;
  qualification_changed_by?: string | null;
  qualification_reason?: string | null;
  qualification_status?: string;
  source_id: string;
  status?: string;
  temperature?: string | null;
  updated_at?: string;
  won_at?: string | null;
}

export type SalesLeadMetadataUpdate = Partial<SalesLeadMetadataInsert>;

/** Exact staging-generated row shape for append-only Sales Activity metadata. */
export interface SalesActivity {
  actor_id: string | null;
  created_at: string;
  id: string;
  lead_metadata_id: string;
  metadata: Json;
  note: string | null;
  opportunity_id: string | null;
  quotation_id: string | null;
  type: string;
}

export interface SalesActivityInsert {
  actor_id?: string | null;
  created_at?: string;
  id?: string;
  lead_metadata_id: string;
  metadata?: Json;
  note?: string | null;
  opportunity_id?: string | null;
  quotation_id?: string | null;
  type: string;
}

export type SalesActivityUpdate = Partial<SalesActivityInsert>;

/**
 * Public registration tables. Written only by SECURITY DEFINER RPCs; the only
 * client access is an Admin-only SELECT policy, so Insert/Update are not offered.
 * Row mirrors the live columns; the review queue selects an explicit subset.
 */
export interface PublicRegistration {
  id: string;
  registration_reference: string;
  confirmation_token_hash: string;
  schedule_id: string;
  course_id: string;
  attendee_count: number;
  currency: string;
  amount_snapshot: number;
  registration_status: "pending_payment" | "payment_pending" | "confirmed" | "failed" | "cancelled" | "expired";
  payment_status: "pending" | "processing" | "paid" | "failed" | "cancelled" | "refunded";
  idempotency_key_hash: string;
  hold_expires_at: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  expired_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicRegistrationAttendee {
  id: string;
  registration_id: string;
  full_name: string;
  ic_passport_no: string | null;
  identity_normalized: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  participant_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicRegistrationPayment {
  id: string;
  registration_id: string;
  payment_provider: "toyyibpay" | "bank_transfer" | "cash" | "cheque" | "other";
  status: "pending" | "processing" | "paid" | "failed" | "cancelled" | "refunded";
  amount: number;
  currency: string;
  provider_bill_code: string | null;
  provider_transaction_id: string | null;
  provider_reference: string | null;
  payment_url: string | null;
  bill_creation_state: "not_claimed" | "claimed" | "attached" | "failed" | "orphaned";
  bill_creation_claimed_at: string | null;
  verified_amount: number | null;
  verified_at: string | null;
  callback_received_at: string | null;
  raw_response: Json;
  created_at: string;
  updated_at: string;
}

/**
 * SF-UX02 B2-M1 (20261208100000): one append-only Document Settings version. Super Admin read only (RLS); written only
 * by save_document_settings_version. bank_accounts holds FULL account numbers: never send it to a client component;
 * mask it with lib/sales/document-settings.ts maskBankAccounts first. integrity_salt is never selected by the app.
 */
export interface DocumentSettingsVersion {
  id: string;
  version_no: number;
  quotation_validity_days: number;
  quotation_default_terms: string;
  invoice_due_days: number;
  invoice_default_payment_terms: string;
  bank_accounts: Json;
  owner_attested: boolean;
  change_reason: string;
  created_by: string;
  created_at: string;
}

/**
 * SF-UX02 D1 (M-D1b / M-D1d), hand-written from the local Docker fixture's information_schema after M-D1a..d
 * (no remote type generation). Reads only: there are no INSERT/UPDATE/DELETE policies, every write goes through
 * a D1 definer RPC. reference_norm / sponsor_name_norm are generated columns and are never returned by the list RPC.
 */
export type SponsorshipCommitmentType = "LO" | "PO" | "HRD_GRANT";
export type SponsorshipPoKind = "purchase_order" | "local_order";
export type SponsorshipSponsorKind = "customer" | "employer" | "third_party" | "government" | "hrd_corp";
export type SponsorshipCommitmentStatus = "active" | "closed" | "cancelled";

export interface SponsorshipCommitment {
  id: string;
  commitment_type: SponsorshipCommitmentType;
  po_kind: SponsorshipPoKind | null;
  sponsor_kind: SponsorshipSponsorKind;
  sponsor_company_id: string | null;
  sponsor_name: string;
  sponsor_registration_no: string | null;
  reference_no: string;
  reference_norm: string | null;
  sponsor_name_norm: string | null;
  issued_date: string | null;
  valid_until: string | null;
  amount_limit: number | null;
  currency: string;
  status: SponsorshipCommitmentStatus;
  notes: string | null;
  cancellation_reason: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  is_test: boolean;
  created_by: string | null;
  created_at: string;
  updated_by: string | null;
  updated_at: string;
}

export interface SponsorshipCommitmentQuotation {
  commitment_id: string;
  quotation_id: string;
  expected_amount: number | null;
  linked_by: string | null;
  linked_at: string;
}

export interface InvoiceOperationalExemption {
  id: string;
  invoice_id: string;
  exemption_kind: "attend_before_payment";
  reason: string;
  reference_no: string;
  commitment_id: string | null;
  granted_by: string | null;
  granted_at: string;
  revoked_by: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
}

/** list_sponsorship_commitments item: the row without the two generated columns, plus the expected amount of the filtered quotation's link. */
export type SponsorshipCommitmentListItem = Omit<SponsorshipCommitment, "reference_norm" | "sponsor_name_norm"> & {
  link_expected_amount: number | null;
};

/** get_sponsorship_commitment_usage item (A-4). payments_total is null and payments_status 'no_payer_data' until Release 2. */
export interface SponsorshipCommitmentUsage {
  commitment_id: string;
  amount_limit: number | null;
  expected_total: number | null;
  linked_quotations: number;
  payments_total: number | null;
  payments_status: "no_payer_data";
}

/**
 * Minimal Database shape so `createServerClient<Database>()` is typed. Tables
 * not listed here fall back to `any` via the index signature, so nothing
 * breaks before you run `supabase gen types`.
 */
export interface Database {
  public: {
    Tables: {
      profiles: { Row: Profile; Insert: Partial<Profile>; Update: Partial<Profile>; Relationships: [] };
      courses: { Row: Course; Insert: Partial<Course>; Update: Partial<Course>; Relationships: [] };
      course_commercial_profiles: {
        Row: CourseCommercialProfile;
        Insert: Partial<CourseCommercialProfile>;
        Update: Partial<CourseCommercialProfile>;
        Relationships: [];
      };
      hrdf_claims: {
        Row: HrdfClaim;
        Insert: Partial<HrdfClaim>;
        Update: Partial<HrdfClaim>;
        Relationships: [];
      };
      enquiries: { Row: Enquiry; Insert: Partial<Enquiry>; Update: Partial<Enquiry>; Relationships: [] };
      proposal_requests: {
        Row: ProposalRequest;
        Insert: Partial<ProposalRequest>;
        Update: Partial<ProposalRequest>;
        Relationships: [];
      };
      marketing_campaigns: {
        Row: MarketingCampaign;
        Insert: Partial<MarketingCampaign>;
        Update: Partial<MarketingCampaign>;
        Relationships: [];
      };
      marketing_contacts: {
        Row: MarketingContact;
        Insert: Partial<MarketingContact>;
        Update: Partial<MarketingContact>;
        Relationships: [];
      };
      marketing_contact_events: {
        Row: MarketingContactEvent;
        Insert: Partial<MarketingContactEvent>;
        Update: Partial<MarketingContactEvent>;
        Relationships: [];
      };
      sales_lead_attributions: {
        Row: SalesLeadAttribution;
        Insert: Partial<SalesLeadAttribution>;
        Update: Partial<SalesLeadAttribution>;
        Relationships: [];
      };
      sales_internal_lead_sources: {
        Row: SalesInternalLeadSource;
        Insert: Partial<SalesInternalLeadSource>;
        Update: Partial<SalesInternalLeadSource>;
        Relationships: [];
      };
      sales_lead_metadata: {
        Row: SalesLeadMetadata;
        Insert: SalesLeadMetadataInsert;
        Update: SalesLeadMetadataUpdate;
        Relationships: [];
      };
      sales_activity: {
        Row: SalesActivity;
        Insert: SalesActivityInsert;
        Update: SalesActivityUpdate;
        Relationships: [];
      };
      participant_skill_results: {
        Row: ParticipantSkillResult;
        Insert: Partial<ParticipantSkillResult>;
        Update: Partial<ParticipantSkillResult>;
        Relationships: [];
      };
      certificate_skill_results: {
        Row: CertificateSkillResult;
        Insert: Partial<CertificateSkillResult>;
        Update: Partial<CertificateSkillResult>;
        Relationships: [];
      };
      public_registrations: { Row: PublicRegistration; Insert: Record<string, never>; Update: Record<string, never>; Relationships: [] };
      public_registration_attendees: { Row: PublicRegistrationAttendee; Insert: Record<string, never>; Update: Record<string, never>; Relationships: [] };
      public_registration_payments: { Row: PublicRegistrationPayment; Insert: Record<string, never>; Update: Record<string, never>; Relationships: [] };
      // No direct writes: append-only, inserted only by save_document_settings_version.
      document_settings_versions: { Row: DocumentSettingsVersion; Insert: Record<string, never>; Update: Record<string, never>; Relationships: [] };
      // SF-UX02 D1: SELECT-only tables; writes only through the D1 definer RPCs below.
      sponsorship_commitments: { Row: SponsorshipCommitment; Insert: Record<string, never>; Update: Record<string, never>; Relationships: [] };
      sponsorship_commitment_quotations: { Row: SponsorshipCommitmentQuotation; Insert: Record<string, never>; Update: Record<string, never>; Relationships: [] };
      invoice_operational_exemptions: { Row: InvoiceOperationalExemption; Insert: Record<string, never>; Update: Record<string, never>; Relationships: [] };
      // New operational tables are added through migrations. This fallback
      // keeps the client usable before CI regenerates the complete types.
      [key: string]: { Row: any; Insert: any; Update: any; Relationships: [] };
    };
    Views: { [key: string]: { Row: any } };
    Functions: {
      // M-S5b summary for Quotation screens (20261122095000). invoice_id is null without Invoices view.
      get_quotation_invoice_summaries: {
        Args: { p_quotation_ids: string[] };
        Returns: {
          quotation_id: string;
          invoice_id: string | null;
          invoice_no: string;
          status: string;
          grand_total: number;
          amount_paid: number;
          balance_due: number;
          invoice_date: string;
          due_date: string;
          payment_states: Json;
        }[];
      };
      // SF-FT02 W2-M1 (20261203100000): atomic quotation writes. Gate inside each: app.can_module('sales_quotations','edit').
      create_quotation_with_items: {
        Args: { p_opportunity_id: string; p_header: Json; p_items: Json; p_request_id: string };
        Returns: string;
      };
      replace_quotation_draft: {
        Args: { p_quotation_id: string; p_header: Json; p_items: Json; p_expected_updated_at: string };
        Returns: undefined;
      };
      create_quotation_revision: {
        Args: { p_source_quotation_id: string; p_request_id: string };
        Returns: string;
      };
      mark_quotation_sent: {
        Args: { p_quotation_id: string };
        Returns: undefined;
      };
      // SF-UX02 B2-M1 (20261208100000). Super Admin only; returns the new version_no. P0001 invalid_document_settings
      // (DETAIL = field code), P0001 stale_version, 42501 forbidden.
      save_document_settings_version: {
        Args: {
          p_base_version: number;
          p_quotation_validity_days: number;
          p_quotation_default_terms: string;
          p_invoice_due_days: number;
          p_invoice_default_payment_terms: string;
          p_bank_accounts: Json;
          p_owner_attested: boolean;
          p_change_reason: string;
        };
        Returns: number;
      };
      // SF-UX02 B2-M1: days and texts of the active version, or the B1 constants (version_no null). No bank field.
      get_document_defaults: {
        Args: Record<string, never>;
        Returns: {
          version_no: number | null;
          quotation_validity_days: number;
          quotation_default_terms: string;
          invoice_due_days: number;
          invoice_default_payment_terms: string;
        }[];
      };
      // SF-UX02 M-Q0a (20261211090000): Finance-safe reads that replace direct sales_opportunities selects.
      // All raise 42501 forbidden first, then P0001 invalid_input:<field>.
      get_opportunity_refs: {
        Args: { p_ids: string[] };
        Returns: { id: string; opportunity_no: string; company_name: string | null; company_id: string | null }[];
      };
      get_quotation_customer_fallback: {
        Args: { p_quotation_id: string };
        Returns: { contact_name: string | null; email: string | null; phone: string | null }[];
      };
      list_quotable_opportunities: {
        Args: { p_search: string | null; p_limit: number; p_offset: number };
        Returns: { id: string; opportunity_no: string; company_name: string | null; title: string | null; programme: string | null; stage: string }[];
      };
      get_sales_report_metrics: {
        Args: { p_start: string; p_end: string };
        Returns: Json;
      };
      // SF-UX02 M-Q1c (20261212110000). Gate: app.can_module('sales_quotations','edit') -> 42501 forbidden first.
      // Input errors are P0001 invalid_input:<field>; a duplicate open opportunity is P0001 open_opportunity_exists with
      // the opportunity number in DETAIL. is_quotable_opportunity is the picker predicate as a boolean (QC-2).
      create_finance_quotation_intake: {
        Args: { p_customer: Json; p_title: string; p_header: Json; p_items: Json; p_request_id: string; p_override_reason?: string | null };
        Returns: { quotation_id: string; opportunity_id: string };
      };
      is_quotable_opportunity: {
        Args: { p_opportunity_id: string };
        Returns: boolean;
      };
      // SF-UX02 D1 M-D1b (20261215130000). Gate first (42501 forbidden), then P0001 invalid_input:<field>, then a
      // P0001 state code (commitment_not_active, commitment_frozen, duplicate_commitment, invoice_already_issued, ...).
      create_sponsorship_commitment: {
        Args: { p: Json };
        Returns: { id: string; status: "active" };
      };
      update_sponsorship_commitment: {
        Args: { p_id: string; p: Json };
        Returns: { id: string; status: "active"; frozen: boolean };
      };
      link_commitment_to_quotation: {
        Args: { p_commitment_id: string; p_quotation_id: string; p_expected_amount?: number | null };
        Returns: { status: "linked"; commitment_id: string; quotation_id: string };
      };
      unlink_commitment_from_quotation: {
        Args: { p_commitment_id: string; p_quotation_id: string; p_reason?: string | null };
        Returns: { status: "unlinked"; commitment_id: string; quotation_id: string };
      };
      close_sponsorship_commitment: {
        Args: { p_id: string; p_reason?: string | null };
        Returns: { id: string; status: "closed" };
      };
      cancel_sponsorship_commitment: {
        Args: { p_id: string; p_reason: string };
        Returns: { id: string; status: "cancelled" };
      };
      list_sponsorship_commitments: {
        Args: { p_filter?: Json };
        Returns: { total: number; items: SponsorshipCommitmentListItem[] };
      };
      get_sponsorship_commitment_usage: {
        Args: { p_commitment_ids: string[]; p_include_test?: boolean };
        Returns: SponsorshipCommitmentUsage[];
      };
      // SF-UX02 D1 M-D1d (20261215150000). Admin role and Sponsorships edit.
      grant_operational_exemption: {
        Args: { p_invoice_id: string; p_reason: string; p_reference_no: string; p_commitment_id?: string | null };
        Returns: { id: string; invoice_id: string; status: "active" };
      };
      revoke_operational_exemption: {
        Args: { p_exemption_id: string; p_reason: string };
        Returns: { id: string; status: "revoked" };
      };
      [key: string]: any;
    };
    Enums: {
      user_role: UserRole;
      content_status: ContentStatus;
      enquiry_status: EnquiryStatus;
      proposal_status: ProposalStatus;
      schedule_status: ScheduleStatus;
      course_delivery_mode: CourseDeliveryMode;
    };
  };
}
