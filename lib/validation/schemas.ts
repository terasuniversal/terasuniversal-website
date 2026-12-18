import { z } from "zod";
import { normalizeMalaysianPhone } from "../my-phone.js";

/**
 * Zod schemas — the single source of truth for input validation in server
 * actions. Every mutating action parses its input through one of these
 * before touching the database (defence in depth on top of RLS + DB checks).
 */

const slug = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens only");

const stringArray = z.array(z.string().trim().min(1)).default([]);
const dateTimeInput = z.string().trim().refine((value) => value === "" || Number.isFinite(Date.parse(value)), "Enter a valid date and time");

export const courseSchema = z.object({
  title: z.string().trim().min(2).max(160),
  slug,
  category: z.string().trim().max(80).optional().or(z.literal("")),
  summary: z.string().trim().max(500).optional().or(z.literal("")),
  overview: z.string().trim().max(8000).optional().or(z.literal("")),
  objectives: stringArray,
  duration: z.string().trim().max(80).optional().or(z.literal("")),
  delivery_modes: z
    .array(z.enum(["public", "in_house", "onsite", "online", "hybrid"]))
    .default([]),
  target_audience: stringArray,
  requirements: stringArray,
  modules: z
    .array(z.object({ title: z.string().min(1), items: stringArray.optional() }))
    .default([]),
  faq: z.array(z.object({ q: z.string().min(1), a: z.string().min(1) })).default([]),
  fee: z.coerce.number().nonnegative().optional().nullable(),
  status: z.enum(["draft", "scheduled", "published", "archived"]).default("draft"),
  featured: z.coerce.boolean().default(false),
  sort_order: z.coerce.number().int().default(0),
  seo_title: z.string().trim().max(160).optional().or(z.literal("")),
  seo_description: z.string().trim().max(320).optional().or(z.literal("")),
  // Certificate eligibility engine config (v_certificate_eligibility) --
  // never inferred from category/template names, always explicit per course.
  certificate_type: z.enum(["participation", "completion", "competency"]).default("completion"),
  attendance_min_percent: z.coerce.number().min(0).max(100).default(100),
  assessment_required: z.coerce.boolean().default(false),
  competency_required: z.coerce.boolean().default(false),
  // Generation safety (v_certificate_eligibility's certificate_generation_disabled /
  // certificate_template_not_configured gate) -- a course must never be able to
  // generate certificates without staff having explicitly enabled it AND bound
  // a specific template. IDs only, never resolved by title/course-name matching.
  certificate_generation_enabled: z.coerce.boolean().default(false),
  certificate_template_id: z.string().uuid().optional().nullable(),
})
  .refine((v) => !v.competency_required || v.assessment_required, {
    message: "Competency requirement needs assessment to also be required",
    path: ["competency_required"],
  })
  .refine((v) => !v.certificate_generation_enabled || !!v.certificate_template_id, {
    message: "Select a certificate template before enabling certificate generation",
    path: ["certificate_template_id"],
  });
export type CourseInput = z.infer<typeof courseSchema>;

export const newsSchema = z.object({
  title: z.string().trim().min(2).max(200),
  slug,
  excerpt: z.string().trim().max(1000).optional().or(z.literal("")),
  body: z.string().trim().max(30000).optional().or(z.literal("")),
  category_id: z.string().uuid().optional().or(z.literal("")),
  featured_image_url: z.string().url().max(1000).optional().or(z.literal("")),
  featured: z.coerce.boolean().default(false),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
  seo_title: z.string().trim().max(160).optional().or(z.literal("")),
  seo_description: z.string().trim().max(320).optional().or(z.literal("")),
});
export type NewsInput = z.infer<typeof newsSchema>;

// Targets the live public.course_schedules table (the canonical schedule
// table -- see SCHEDULES_ARCHITECTURE_DECISION.md). trainer_id/trainer_name
// stays a plain text field until a real trainers table exists (deferred).
export const scheduleSchema = z
  .object({
    course_id: z.string().uuid("Select a course"),
    trainer_name: z.string().trim().max(160).optional().or(z.literal("")),
    // T1: optional link to a trainer record (app.t1_guard_schedule_trainer requires it to be active when set or
    // changed). trainer_name stays free text for legacy schedules and display.
    trainer_id: z.string().trim().uuid("Select an active trainer").optional().or(z.literal("")),
    venue: z.string().trim().max(200).optional().or(z.literal("")),
    training_mode: z.string().trim().max(40).optional().or(z.literal("")),
    start_date: z.string().date("Enter a valid start date"),
    end_date: z.string().date("Enter a valid end date"),
    exam_date: z.string().date("Enter a valid exam date").optional().or(z.literal("")),
    start_time: z.string().optional().or(z.literal("")),
    end_time: z.string().optional().or(z.literal("")),
    // Phase 3: the public registration price belongs to the training session,
    // not the catalogue course. An empty field deliberately means NULL, which
    // keeps the session visible but not payable online. Zero is rejected
    // because registration is paid-only: a session without a confirmed positive
    // fee is an enquiry session, never a free one.
    fee: z.preprocess(
      (value) => value === "" || value === null || value === undefined ? null : value,
      z.coerce.number({ error: "Enter a valid fee" }).positive("Enter a fee above 0, or leave blank to confirm the fee on enquiry.").nullable().optional(),
    ),
    capacity: z.coerce.number().int().min(0).default(0),
    status: z.enum(["open", "full", "in_progress", "completed", "cancelled"]).default("open"),
    is_published: z.boolean().default(true),
    notes: z.string().trim().max(2000).optional().or(z.literal("")),
    // Primary assessor assignment (Assessor Management Phase 1) — stored
    // relationally in schedule_assessors, never on course_schedules.
    assessor_id: z.string().uuid("Select an assessor").optional().or(z.literal("")),
    // Sales CRM Phase 3 handoff traceability — set only when this schedule
    // is created from a Won Opportunity's "Create Training Schedule" action;
    // empty string on every normal create/edit.
    source_opportunity_id: z.string().uuid().optional().or(z.literal("")),
    source_quotation_id: z.string().uuid().optional().or(z.literal("")),
  })
  .refine((v) => v.end_date >= v.start_date, {
    message: "End date must be on or after the start date",
    path: ["end_date"],
  });
export type ScheduleInput = z.infer<typeof scheduleSchema>;

// schedule_participants enrollment write path (previously had no Zod schema
// at all -- the insert payload was built ad hoc).
export const scheduleParticipantSchema = z.object({
  schedule_id: z.string().uuid(),
  participant_id: z.string().uuid(),
  registration_status: z.enum(["registered", "confirmed", "cancelled", "completed"]).default("registered"),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
});
export type ScheduleParticipantInput = z.infer<typeof scheduleParticipantSchema>;

// Training Schedule Groups V1 (schedule_groups). trainer_id/assessor_id are
// optional -- a group can exist with no trainer assigned yet, and
// assessor_id is an OVERRIDE only (schedule.assessor via schedule_assessors
// remains the default when this is empty). start_time/end_time mirror
// scheduleSchema's own optional-string-or-empty shape.
export const scheduleGroupSchema = z.object({
  name: z.string().trim().min(1, "Group name is required").max(80),
  trainer_id: z.string().uuid("Select a trainer").optional().or(z.literal("")),
  assessor_id: z.string().uuid("Select an assessor").optional().or(z.literal("")),
  capacity: z.coerce.number().int().min(0).optional().nullable(),
  start_time: z.string().optional().or(z.literal("")),
  end_time: z.string().optional().or(z.literal("")),
});
export type ScheduleGroupInput = z.infer<typeof scheduleGroupSchema>;

/**
 * One row of participant_skill_results (Phase 2 schema — table ships empty;
 * no CMS screen writes through this yet, see supabase/migrations/
 * 20260811090000_create_participant_skill_results.sql). Enums mirror the
 * table's CHECK constraints exactly; no business rules beyond shape
 * validation are encoded here until Phase 2B/2C are approved.
 */
export const participantSkillResultSchema = z.object({
  schedule_id: z.string().uuid(),
  participant_id: z.string().uuid(),
  area: z.enum(["theory_session", "practical_training", "safety_awareness", "practical_assessment"]),
  status: z.enum(["not_recorded", "completed", "passed", "failed"]).default("not_recorded"),
  score: z.coerce.number().min(0).max(100).optional().nullable(),
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
});
export type ParticipantSkillResultInput = z.infer<typeof participantSkillResultSchema>;

// Admin correction of a recorded WAH Failed Practical Assessment. Limits mirror
// app.correct_wah_failed_practical_assessment, which re-checks them.
export const wahFailedCorrectionSchema = z.object({
  schedule_id: z.string().uuid(),
  participant_id: z.string().uuid(),
  new_status: z.enum(["passed", "not_recorded"]),
  reason: z.string().trim().min(10, "Enter a reason of at least 10 characters.").max(1000),
  evidence_reference: z.string().trim().min(3, "Enter a reference to the retained training evidence.").max(200),
});
export type WahFailedCorrectionInput = z.infer<typeof wahFailedCorrectionSchema>;

// T1 assessment accountability: the qualified Assessor who actually assessed the participant (public.assessors,
// active and assigned to the schedule or the participant's group) and a reference to the retained evidence. Limits
// mirror app.t1_assert_assessment_evidence, which re-checks them (and the assignment) in the database.
export const assessmentEvidenceSchema = z.object({
  evidence_assessor_id: z.string().trim().uuid("Select the Assessor who assessed this participant."),
  evidence_reference: z.string().trim().min(3, "Enter an evidence reference of at least 3 characters.").max(200),
});
export type AssessmentEvidenceInput = z.infer<typeof assessmentEvidenceSchema>;

// Public contact lead capture (ContactForm.js homepage widget +
// ContactEnquiryForm.js on /contact). subject/enquiryType option lists
// differ slightly between the two forms, so subject stays free text rather
// than an enum -- enquiryType is identical across both and safe to enum.
export const contactEnquirySchema = z.object({
  name: z.string().trim().min(2, "Full name is required").max(120),
  company: z.string().trim().max(160).optional().or(z.literal("")),
  email: z.string().trim().email("Enter a valid email").max(254),
  phone: z.string().trim().min(5, "Phone is required").max(40),
  enquiryType: z.enum(["Corporate", "Individual", "Government", "Training"]),
  subject: z.string().trim().min(1, "Please select what you're enquiring about").max(160),
  message: z.string().trim().min(1, "Message is required").max(3000),
  sourcePage: z.enum(["homepage", "contact_page"]),
});
export type ContactEnquiryInput = z.infer<typeof contactEnquirySchema>;
// W9-G1 eBook lead form (public /api/ebook). Name, Malaysian phone and email are required; the phone is normalised to
// E.164 (+60…) here so the CRM deduplicates on one canonical value. The Privacy Notice acknowledgement must be exactly
// true. Marketing is a separate, optional email-only choice that defaults to false; the phone number carries no consent.
export const ebookLeadSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name").max(120),
  phone: z.string().trim().max(30).transform((value, ctx) => {
    const result = normalizeMalaysianPhone(value);
    if (!result.ok) {
      ctx.addIssue({ code: "custom", message: "Please enter a valid Malaysian WhatsApp or phone number" });
      return z.NEVER;
    }
    return result.e164;
  }),
  email: z.string().trim().toLowerCase().email("Please enter a valid email address").max(254),
  privacyAck: z.boolean().refine((value) => value === true, "Please confirm the Privacy Notice to receive the eBook"),
  marketingEmailOptIn: z.boolean().default(false),
});
export type EbookLeadInput = z.infer<typeof ebookLeadSchema>;

export const participantSchema = z.object({
  // Required fields (friendly messages).
  full_name: z.string().trim().min(2, "Full name is required").max(160),
  ic_passport_no: z.string().trim().min(3, "IC / Passport is required").max(40),
  company: z.string().trim().min(1, "Company is required").max(160),
  phone: z.string().trim().min(5, "Phone is required").max(40),
  // Optional fields.
  email: z.string().trim().email("Enter a valid email").max(254).optional().or(z.literal("")),
  nationality: z.string().trim().max(80).optional().or(z.literal("")),
  position: z.string().trim().max(120).optional().or(z.literal("")),
  gender: z.enum(["Male", "Female", ""]).optional(),
  date_of_birth: z.string().date("Enter a valid date").optional().or(z.literal("")),
  address: z.string().trim().max(500).optional().or(z.literal("")),
  emergency_contact_name: z.string().trim().max(160).optional().or(z.literal("")),
  emergency_contact_phone: z.string().trim().max(40).optional().or(z.literal("")),
  registration_date: z.string().date().optional().or(z.literal("")),
  schedule_id: z.string().uuid().optional().nullable(),
  company_id: z.string().uuid().optional().nullable(),
  status: z.enum(["registered", "confirmed", "attended", "no_show", "cancelled"]).default("registered"),
});
export type ParticipantInput = z.infer<typeof participantSchema>;

/**
 * Dedicated full-name correction. It reuses the participant full_name rule so
 * the two can never drift, and deliberately has no other participant field:
 * historical imported records with an empty company or phone fail the full
 * participantSchema, and the full edit form rewrites every column. The expected
 * name is the value the editor saw; it is compared exactly (not trimmed) so a
 * concurrent correction is detected instead of silently overwritten.
 */
export const participantNameCorrectionSchema = z.object({
  full_name: participantSchema.shape.full_name,
  expected_full_name: z.string().max(500),
});
export type ParticipantNameCorrectionInput = z.infer<typeof participantNameCorrectionSchema>;

/**
 * Personal Registration from a Sales Lead — a separate individual-enrollment
 * path (not the B2B Opportunity flow). Identity/contact fields mirror the
 * participant rules; IC/Passport is the only dedupe key (the app has no
 * email/phone participant uniqueness rule, so none is invented here).
 */
export const personalRegistrationSchema = z.object({
  schedule_id: z.string().uuid("Select a training schedule"),
  full_name: z.string().trim().min(2, "Full name is required").max(160),
  ic_passport_no: z.string().trim().max(40).optional().or(z.literal("")),
  email: z.string().trim().email("Enter a valid email").max(254).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  company: z.string().trim().max(160).optional().or(z.literal("")),
});
export type PersonalRegistrationInput = z.infer<typeof personalRegistrationSchema>;

/** Company Registration from a Sales Lead — several participants enrolled into
 *  one existing eligible schedule, associated with the company (reuse an
 *  existing company record by name; never create a duplicate company here). */
export const companyRegistrationSchema = z.object({
  schedule_id: z.string().uuid("Select a training schedule"),
  company_id: z.string().uuid().optional().or(z.literal("")),
  company_name: z.string().trim().max(200).optional().or(z.literal("")),
  participants: z
    .array(
      z.object({
        full_name: z.string().trim().min(2, "Participant name is required").max(160),
        ic_passport_no: z.string().trim().max(40).optional().or(z.literal("")),
        email: z.string().trim().email("Enter a valid email").max(254).optional().or(z.literal("")),
        phone: z.string().trim().max(40).optional().or(z.literal("")),
      })
    )
    .min(1, "Add at least one participant")
    .max(50, "Max 50 participants per batch"),
});
export type CompanyRegistrationInput = z.infer<typeof companyRegistrationSchema>;

/**
 * Row shape accepted by the CSV/Excel importer (header → field mapping).
 * Company and phone are optional here (unlike participantSchema, which the
 * manual add/edit form still enforces both as required for) — bulk source
 * lists (e.g. a passport register) legitimately lack a phone number or, in
 * rare cases, a confirmed company, and the DB columns are nullable. Leave
 * blank rather than fabricate a value; do not tighten this back to required
 * without a corresponding UI/business-rule reason.
 */
export const participantImportRowSchema = z.object({
  full_name: z.string().trim().min(2),
  ic_passport_no: z.string().trim().min(3),
  company: z.string().trim().max(160).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  email: z.string().trim().email().optional().or(z.literal("")),
  nationality: z.string().trim().max(80).optional().or(z.literal("")),
  position: z.string().trim().max(120).optional().or(z.literal("")),
  gender: z.string().trim().max(10).optional().or(z.literal("")),
  date_of_birth: z.string().trim().optional().or(z.literal("")),
  address: z.string().trim().max(500).optional().or(z.literal("")),
  emergency_contact_name: z.string().trim().max(160).optional().or(z.literal("")),
  emergency_contact_phone: z.string().trim().max(40).optional().or(z.literal("")),
});

export const certificateSchema = z.object({
  participant_id: z.string().uuid().optional().nullable(),
  schedule_id: z.string().uuid().optional().nullable(),
  course_id: z.string().uuid().optional().nullable(),
  certificate_number: z.string().trim().max(60).optional().or(z.literal("")),
  holder_name: z.string().trim().min(2).max(160),
  status: z.enum(["draft", "issued", "revoked", "expired", "archived"]).default("issued"),
  issue_date: z.string().date().optional().or(z.literal("")),
  expiry_date: z.string().date().optional().or(z.literal("")),
});
export type CertificateInput = z.infer<typeof certificateSchema>;

export const certificateReissueSchema = z.object({
  event_type: z.enum(["reissue", "reprint"]),
  reason: z.string().trim().min(1, "Reason is required").max(500),
});
export type CertificateReissueInput = z.infer<typeof certificateReissueSchema>;

export const certificateRevokeSchema = z.object({
  reason: z.string().trim().min(1, "Reason is required").max(500),
});
export type CertificateRevokeInput = z.infer<typeof certificateRevokeSchema>;

// Compatibility validation for the currently deployed legacy certificates
// table. Keep this separate from certificateSchema: the legacy API uses
// certificate_no/participant_name and valid|expired|revoked, while the
// canonical TERAS schema intentionally uses different names/statuses.
export const legacyCertificateSchema = z.object({
  participant_name: z.string().trim().min(2).max(160),
  identity_no: z.string().trim().min(1).max(80),
  course_name: z.string().trim().min(2).max(200),
  course_date: z.string().date(),
  course_end_date: z.string().date().optional().or(z.literal("")),
  certificate_no: z.string().trim().min(1).max(80),
  expiry_date: z.string().date().optional().or(z.literal("")),
  status: z.enum(["valid", "expired", "revoked"]).default("valid"),
  instructor: z.string().trim().max(160).optional().or(z.literal("")),
  venue: z.string().trim().max(200).optional().or(z.literal("")),
  certificate_file_url: z.string().trim().max(1000).optional().or(z.literal("")),
  public_verification_enabled: z.boolean().optional(),
});
export type LegacyCertificateInput = z.infer<typeof legacyCertificateSchema>;

export const companySchema = z.object({
  company_name: z.string().trim().min(2, "Company name is required").max(200),
  registration_no: z.string().trim().max(60).optional().or(z.literal("")),
  industry: z.string().trim().max(120).optional().or(z.literal("")),
  company_type: z.string().trim().max(80).optional().or(z.literal("")),
  address: z.string().trim().max(500).optional().or(z.literal("")),
  postcode: z.string().trim().max(12).optional().or(z.literal("")),
  city: z.string().trim().max(120).optional().or(z.literal("")),
  state: z.string().trim().max(120).optional().or(z.literal("")),
  country: z.string().trim().max(120).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  email: z.string().trim().email("Enter a valid email").max(254).optional().or(z.literal("")),
  website: z.string().trim().max(200).optional().or(z.literal("")),
  person_in_charge: z.string().trim().max(160).optional().or(z.literal("")),
  pic_position: z.string().trim().max(120).optional().or(z.literal("")),
  pic_phone: z.string().trim().max(40).optional().or(z.literal("")),
  pic_email: z.string().trim().email("Enter a valid PIC email").max(254).optional().or(z.literal("")),
  billing_address: z.string().trim().max(500).optional().or(z.literal("")),
  status: z.enum(["active", "inactive", "prospect", "archived"]).default("active"),
  remarks: z.string().trim().max(2000).optional().or(z.literal("")),
});
export type CompanyInput = z.infer<typeof companySchema>;

export const trainerSchema = z.object({
  full_name: z.string().trim().min(2, "Full name is required").max(160),
  ic_passport_no: z.string().trim().max(40).optional().or(z.literal("")),
  staff_no: z.string().trim().max(40).optional().or(z.literal("")),
  email: z.string().trim().email("Enter a valid email").max(254).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  position: z.string().trim().max(120).optional().or(z.literal("")),
  department: z.string().trim().max(120).optional().or(z.literal("")),
  employment_type: z.string().trim().max(60).optional().or(z.literal("")),
  specialisation: z.string().trim().max(200).optional().or(z.literal("")),
  qualifications: z.array(z.string().trim().min(1)).default([]),
  competencies: z.array(z.string().trim().min(1)).default([]),
  trainer_photo: z.string().trim().max(500).optional().or(z.literal("")),
  signature_image: z.string().trim().max(500).optional().or(z.literal("")),
  status: z.enum(["active", "inactive", "retired", "on_leave"]).default("active"),
  joining_date: z.string().date("Enter a valid date").optional().or(z.literal("")),
});
export type TrainerInput = z.infer<typeof trainerSchema>;

/** Assessor master data (Assessor Management Phase 1). Mirrors trainerSchema's
 *  shape/validation conventions; status is a select that maps to the table's
 *  boolean is_active in the server action. */
export const assessorSchema = z.object({
  full_name: z.string().trim().min(2, "Full name is required").max(160),
  ic_passport_no: z.string().trim().max(40).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  email: z.string().trim().email("Enter a valid email").max(254).optional().or(z.literal("")),
  organization: z.string().trim().max(200).optional().or(z.literal("")),
  qualification: z.string().trim().max(200).optional().or(z.literal("")),
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
  status: z.enum(["active", "inactive"]).default("active"),
});
export type AssessorInput = z.infer<typeof assessorSchema>;


export const newUserSchema = z.object({
  email: z.string().email(),
  full_name: z.string().trim().min(2).max(120),
  role: z.enum(["super_admin", "admin", "editor", "trainer", "client", "participant"]),
});

export const staffDepartmentEnum = z.enum([
  "management",
  "sales",
  "marketing",
  "training_operations",
  "administration",
  "finance",
  "hr",
]);

export const staffRoleEnum = z.enum(["super_admin", "admin", "editor", "trainer", "client", "participant"]);

export const moduleAccessLevelEnum = z.enum(["view", "edit", "admin"]);

/** Staff profile edit (name / department / role / active / access-control mode). */
export const staffProfileSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  department: staffDepartmentEnum.nullable().optional(),
  role: staffRoleEnum,
  is_active: z.coerce.boolean(),
  access_control_enabled: z.coerce.boolean().default(false),
});

/** One row of the module-access matrix. */
export const moduleAccessItemSchema = z.object({
  module_key: z.string().trim().min(1).max(80),
  access_level: moduleAccessLevelEnum,
});

/** Bulk replace of a profile's explicit module grants. */
export const setStaffModuleAccessSchema = z.object({
  user_id: z.string().uuid(),
  modules: z.array(moduleAccessItemSchema).max(60).default([]),
});

export type StaffProfileInput = z.infer<typeof staffProfileSchema>;
export type StaffModuleAccessInput = z.infer<typeof setStaffModuleAccessSchema>;

/** Create a new staff account (Add Staff flow). Email lowercased; modules optional. */
export const createStaffSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  department: staffDepartmentEnum.nullable().optional(),
  role: staffRoleEnum,
  is_active: z.coerce.boolean(),
  modules: z.array(moduleAccessItemSchema).max(60).default([]),
});

export type CreateStaffInput = z.infer<typeof createStaffSchema>;

/** First-login / voluntary password change. Min 10 chars; current required. */
export const changePasswordSchema = z.object({
  current_password: z.string().min(1, "Current password is required."),
  new_password: z.string().min(10, "New password must be at least 10 characters."),
  confirm_password: z.string().min(1, "Please confirm your new password."),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** First password after an invitation, or a new one after a recovery link (no current password exists to prove). */
export const setPasswordSchema = z.object({
  new_password: z.string().min(10, "Kata laluan mesti sekurang-kurangnya 10 aksara.").max(128, "Kata laluan terlalu panjang."),
  confirm_password: z.string().min(1, "Sila sahkan kata laluan baharu."),
});

export type SetPasswordInput = z.infer<typeof setPasswordSchema>;

/**
 * Bounds on the free-text certificate-template config fields that render
 * directly onto the fixed-height, overflow:hidden A4 certificate pages
 * (front page: body_text/duration_label; back page: everything else here).
 * There was previously no length validation on any of these at all — an
 * admin could type an arbitrarily long paragraph and it would silently clip
 * under the frame with no warning. Limits are generous relative to the
 * default content (e.g. important_notice's default four paragraphs run
 * ~600 characters) so normal editing is never blocked, while still
 * rejecting genuinely pathological input before it reaches the renderer.
 * `.passthrough()` because this only guards the print-risk subset of a
 * larger config object (colors, urls, contact fields, etc. aren't bounded
 * here) — see certificate-template `buildConfig()` for the full shape.
 */
export const certificateTemplateConfigSchema = z
  .object({
    programme_title: z.string().trim().max(140).optional().or(z.literal("")),
    duration_label: z.string().trim().max(80).optional().or(z.literal("")),
    body_text: z.string().trim().max(400).optional().or(z.literal("")),
    objectives_text: z.string().trim().max(700).optional().or(z.literal("")),
    important_notice: z.string().trim().max(1500).optional().or(z.literal("")),
    coverage_items: z.array(z.string().trim().min(1).max(90)).max(14).default([]),
    learning_outcomes: z.array(z.string().trim().min(1).max(120)).max(10).default([]),
    assessment_methods: z.array(z.string().trim().min(1).max(60)).max(8).default([]),
    skills_record: z
      .array(z.object({ area: z.string().trim().min(1).max(60), status: z.string().trim().min(1).max(40) }))
      .max(10)
      .default([]),
  })
  .passthrough();

/**
 * Sales CRM V1 — sales_lead_metadata / sales_activity mutations. Kept
 * separate from lib/sales/crm.ts's display-oriented type unions so the
 * validated-input shape (this file's job, per this file's own header
 * comment) doesn't drift from what components render.
 */
export const salesLeadStatusSchema = z
  .object({
    status: z.enum(["new", "contacted", "qualified", "proposal_sent", "negotiation", "won", "lost", "archived"]),
    lost_reason: z.enum(["price", "no_budget", "no_response", "timing", "competitor", "requirement_changed", "duplicate", "other"]).optional().or(z.literal("")),
  })
  .refine((v) => v.status !== "lost" || !!v.lost_reason, {
    message: "Select a reason for marking this lead lost",
    path: ["lost_reason"],
  });
export type SalesLeadStatusInput = z.infer<typeof salesLeadStatusSchema>;

export const salesLeadCreateSchema = z
  .object({
    contact_name: z.string().trim().min(1, "Name is required").max(120),
    company_name: z.string().trim().max(160).optional().or(z.literal("")),
    email: z.string().trim().email("Enter a valid email address").max(254).optional().or(z.literal("")),
    phone: z.string().trim().max(40).optional().or(z.literal("")),
    course_interest: z.string().trim().max(160).optional().or(z.literal("")),
    notes: z.string().trim().max(3000).optional().or(z.literal("")),
    source_channel: z.enum(["", "facebook", "tiktok", "whatsapp", "website", "referral", "other"]),
    campaign_id: z.string().uuid().optional().or(z.literal("")),
    attribution_notes: z.string().trim().max(3000).optional().or(z.literal("")),
  })
  .refine((value) => !!value.email || !!value.phone, {
    message: "Email or phone is required",
    path: ["email"],
  });
export type SalesLeadCreateInput = z.infer<typeof salesLeadCreateSchema>;

// Contact correction of an existing lead (overlay record). Trim first, then bound, like the create schema.
export const salesLeadContactUpdateSchema = z
  .object({
    contact_name: z.string().trim().min(1, "Name is required").max(120),
    company: z.string().trim().max(160).optional().or(z.literal("")),
    email: z.string().trim().email("Enter a valid email address").max(254).optional().or(z.literal("")),
    phone: z.string().trim().max(40).optional().or(z.literal("")),
  })
  .refine((value) => !!value.email || !!value.phone, {
    message: "Email or phone is required",
    path: ["email"],
  });
export type SalesLeadContactUpdateInput = z.infer<typeof salesLeadContactUpdateSchema>;

// The target and the optimistic-concurrency version travel as bound Server Action arguments,
// which the browser controls, so they are validated like any other input.
export const salesLeadContactTargetSchema = z.object({
  lead_metadata_id: z.string().uuid(),
  expected_version: z.number().int().positive().nullable(),
});

export const salesLeadAssignSchema = z.object({
  assigned_to: z.string().uuid().optional().or(z.literal("")),
});
export type SalesLeadAssignInput = z.infer<typeof salesLeadAssignSchema>;

export const salesLeadNoteSchema = z.object({
  note: z.string().trim().min(1, "Note is required").max(3000),
});
export type SalesLeadNoteInput = z.infer<typeof salesLeadNoteSchema>;

export const salesLeadFollowUpSchema = z.object({
  follow_up_at: z.string().trim().optional().or(z.literal("")),
  priority: z.enum(["low", "medium", "high"]).optional(),
});
export type SalesLeadFollowUpInput = z.infer<typeof salesLeadFollowUpSchema>;

export const salesLeadQualificationSchema = z.object({
  qualification_status: z.enum(["pending", "qualified", "unqualified"]),
  reason: z.string().trim().optional().or(z.literal("")),
}).superRefine((value, ctx) => {
  if (value.qualification_status !== "pending" && !value.reason) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reason"], message: "Select a reason for this qualification decision." });
  }
});

export const salesLeadTemperatureSchema = z.object({ temperature: z.enum(["", "hot", "warm", "cold"]) });

/**
 * Sales CRM Phase 2 — sales_opportunities / sales_quotations / sales_quotation_items mutations.
 */
export const convertLeadToOpportunitySchema = z.object({
  title: z.string().trim().min(2, "Title is required").max(200),
  expected_close_date: z.string().trim().optional().or(z.literal("")),
  estimated_value: z.coerce.number().min(0).optional().nullable(),
});
export type ConvertLeadToOpportunityInput = z.infer<typeof convertLeadToOpportunitySchema>;

export const opportunityStageSchema = z
  .object({
    stage: z.enum(["new", "qualified", "quotation", "negotiation", "won", "lost", "archived"]),
  });
export type OpportunityStageInput = z.infer<typeof opportunityStageSchema>;

// SF-UX02 ONB-1: Client Onboarding "Link Existing Company" (public.link_opportunity_company RPC).
export const opportunityCompanyLinkSchema = z.object({
  opportunity_id: z.string().uuid(),
  company_id: z.string().uuid(),
});
export type OpportunityCompanyLinkInput = z.infer<typeof opportunityCompanyLinkSchema>;

export const opportunityLostSchema = z.object({
  lost_reason: z.enum(["price", "no_budget", "no_response", "timing", "competitor", "requirement_changed", "duplicate", "other"]),
});
export type OpportunityLostInput = z.infer<typeof opportunityLostSchema>;

export const opportunityAssignSchema = z.object({
  assigned_to: z.string().uuid().optional().or(z.literal("")),
});
export type OpportunityAssignInput = z.infer<typeof opportunityAssignSchema>;

export const opportunityExpectedCloseSchema = z.object({
  expected_close_date: z.string().trim().optional().or(z.literal("")),
  probability: z.coerce.number().min(0).max(100).optional().nullable(),
});
export type OpportunityExpectedCloseInput = z.infer<typeof opportunityExpectedCloseSchema>;

const quotationPackageIncludeSnapshotSchema = z.object({
  key: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(200),
});

const quotationItemInputSchema = z.object({
  description: z.string().trim().min(1, "Description is required").max(500),
  quantity: z.coerce.number().positive("Quantity must be greater than 0"),
  unit: z.enum(["pax", "session", "day", "lot", "unit"]),
  unit_price: z.coerce.number().min(0, "Unit price cannot be negative"),
  discount: z.coerce.number().min(0, "Discount cannot be negative").default(0),
  course_id: z.string().uuid().optional().or(z.literal("")),
  hrdf_claim: z.boolean().default(false),
  package_includes_snapshot: z.array(quotationPackageIncludeSnapshotSchema).default([]),
});
export type QuotationItemInput = z.infer<typeof quotationItemInputSchema>;

export const quotationHeaderSchema = z.object({
  customer_company_name: z.string().trim().max(200).optional().or(z.literal("")),
  customer_contact_name: z.string().trim().max(200).optional().or(z.literal("")),
  customer_registration_no: z.string().trim().max(100).optional().or(z.literal("")),
  customer_email: z.string().trim().email("Enter a valid customer email").max(320).optional().or(z.literal("")),
  customer_phone: z.string().trim().max(60).optional().or(z.literal("")),
  billing_address: z.string().trim().max(1000).optional().or(z.literal("")),
  training_service_address: z.string().trim().max(1000).optional().or(z.literal("")),
  valid_until: z.string().trim().optional().or(z.literal("")),
  currency: z.string().trim().min(1).max(10).default("MYR"),
  discount: z.coerce.number().min(0, "Discount cannot be negative").default(0),
  sst_applicable: z.coerce.boolean().default(false),
  sst_rate: z.coerce.number().min(0).max(100).default(0),
  terms: z.string().trim().max(3000).optional().or(z.literal("")),
  notes: z.string().trim().max(3000).optional().or(z.literal("")),
  items: z.array(quotationItemInputSchema).min(1, "Add at least one line item"),
});
export type QuotationHeaderInput = z.infer<typeof quotationHeaderSchema>;

export const quotationRejectSchema = z.object({
  reason: z.string().trim().min(1, "A rejection reason is required").max(500),
});
export type QuotationRejectInput = z.infer<typeof quotationRejectSchema>;

/**
 * SF-UX02 Phase C (M-C1, D-C-6/D-C-8): voiding a sent quotation. The reason bounds match void_quotation() (btrim,
 * 10..500); confirm_number is compared with the quotation number on the server.
 */
export const voidQuotationSchema = z.object({
  reason: z.string().trim().min(10, "Give a reason of at least 10 characters").max(500, "Keep the reason under 500 characters"),
  confirm_number: z.string().trim().min(1, "Type the quotation number to confirm"),
});
export type VoidQuotationInput = z.infer<typeof voidQuotationSchema>;

/**
 * SF-FT02 W2: the request id of a quotation create or revision form. It comes from the rendered page, so a double
 * submit or a retry after a lost response is the same request; the database (create_quotation_with_items,
 * create_quotation_revision) enforces it. This only rejects a malformed request early.
 */
export const quotationRequestSchema = z.object({
  request_id: z.string().trim().uuid("This form has expired. Reload the page and try again."),
});

/**
 * SF-UX02 Q1: the customer of a Finance quotation intake (create_finance_quotation_intake). The bounds are the RPC's
 * own (R532-1), which in turn are the lead core's: contact 1..120 after trim, email 3..254, phone up to 40, company
 * name up to 160, billing up to 1000, and exactly one of an existing company or a new company name. Email follows the
 * lead core exactly (N534-1): trim spaces, lower-case, then ^[^\s@]+@[^\s@]+\.[^\s@]+$. The database repeats every check.
 */
const INTAKE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Postgres trim() removes spaces only; String.prototype.trim would also remove tabs and NBSP and so accept an address
// the lead core refuses.
const trimSpaces = (value: string) => value.replace(/^ +| +$/g, "");

export const financeQuotationIntakeSchema = z.object({
  company_id: z.string().trim().uuid("Choose a company from the list").optional().or(z.literal("")),
  company_name: z.string().trim().max(160, "Keep the company name under 160 characters").optional().or(z.literal("")),
  contact_name: z.string().trim().min(1, "Contact name is required").max(120, "Keep the contact name under 120 characters"),
  // Length is checked on the trimmed value, as the lead core does.
  email: z.string().transform((value) => trimSpaces(value).toLowerCase())
    .refine((value) => value === "" || (value.length >= 3 && value.length <= 254 && INTAKE_EMAIL.test(value)), "Enter a valid email"),
  phone: z.string().trim().max(40, "Keep the phone number under 40 characters").optional().or(z.literal("")),
  billing_address: z.string().trim().max(1000, "Keep the billing address under 1000 characters").optional().or(z.literal("")),
  title: z.string().trim().min(1, "Give the opportunity a title").max(200, "Keep the title under 200 characters"),
  override_reason: z.string().trim().max(500, "Keep the reason under 500 characters").optional().or(z.literal(""))
    .refine((value) => !value || value.length >= 10, "Give a reason of at least 10 characters"),
}).strict()
  .refine((d) => Boolean(d.company_id) !== Boolean(d.company_name), { path: ["company_name"], message: "Choose an existing company or enter a new company name" })
  .refine((d) => Boolean(d.email) || Boolean(d.phone), { path: ["email"], message: "Enter an email or a phone number" });
export type FinanceQuotationIntakeInput = z.infer<typeof financeQuotationIntakeSchema>;

/** SF-FT02 W2: the updated_at the draft editor rendered; replace_quotation_draft refuses a different one (quotation_stale). */
export const quotationDraftVersionSchema = z.object({
  expected_updated_at: z.string().trim().min(1, "This form has expired. Reload the page and try again.")
    .refine((value) => !Number.isNaN(Date.parse(value)), "This form has expired. Reload the page and try again."),
});

/**
 * Invoice Module V1. Draft editing is deliberately narrow — invoice_date,
 * due_date, the billing snapshot fields, notes, and payment_terms only.
 * Commercial fields (items, subtotal/tax/total) are copied once from the
 * accepted quotation at creation and stay non-editable even while draft, to
 * avoid an invoice ever silently diverging from the quotation it was
 * created from (see architecture audit section 8 / task section 8).
 */
export const invoiceDraftEditSchema = z.object({
  invoice_date: z.string().trim().min(1, "Invoice date is required"),
  due_date: z.string().trim().min(1, "Due date is required"),
  billing_name: z.string().trim().min(1, "Billing name is required").max(200),
  billing_company: z.string().trim().max(200).optional().or(z.literal("")),
  billing_registration_no: z.string().trim().max(100).optional().or(z.literal("")),
  billing_address: z.string().trim().max(1000).optional().or(z.literal("")),
  billing_email: z.string().trim().email("Invalid email").max(200).optional().or(z.literal("")),
  billing_phone: z.string().trim().max(50).optional().or(z.literal("")),
  notes: z.string().trim().max(3000).optional().or(z.literal("")),
  payment_terms: z.string().trim().max(3000).optional().or(z.literal("")),
}).superRefine((d, ctx) => {
  // SF-FT02 W2 (B5-APP INV-DRAFT): both are date inputs (YYYY-MM-DD), so string order is date order.
  const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (isDate(d.invoice_date) && isDate(d.due_date) && d.due_date < d.invoice_date) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["due_date"], message: "Due date cannot be before the invoice date" });
  }
});
export type InvoiceDraftEditInput = z.infer<typeof invoiceDraftEditSchema>;

/** V1 manual-payment providers only — 'toyyibpay' is Phase 2, never reachable here. */
/**
 * G1: the idempotency key comes from the rendered form (one per payment form, rotated after a recorded payment), so a
 * double submit or a retry after a lost response maps to the same payment. The database enforces it; this only rejects
 * a malformed request early. Bank transfer and cheque need a reference with at least one letter or digit, matching the
 * database's normalisation (record_manual_payment_unguarded, migration 20261129120000).
 */
export const recordManualPaymentSchema = z
  .object({
    payment_provider: z.enum(["cash", "bank_transfer", "cheque", "other"]),
    payment_method: z.string().trim().max(100).optional().or(z.literal("")),
    amount: z.coerce.number().positive("Amount must be greater than 0"),
    payment_date: z.string().trim().min(1, "Payment date is required"),
    payment_reference: z.string().trim().max(200).optional().or(z.literal("")),
    notes: z.string().trim().max(1000).optional().or(z.literal("")),
    idempotency_key: z.string().uuid("This payment form has expired. Reload the page and try again."),
    // SF-FT02 W1 B2-INV amendment: explicit acknowledgement, required by the action only when ToyyibPay lists an
    // unfinished transaction on the invoice's payment link.
    link_opened_ack: z.enum(["yes"]).optional(),
  })
  .superRefine((d, ctx) => {
    if ((d.payment_provider === "bank_transfer" || d.payment_provider === "cheque") && !/[A-Za-z0-9]/.test(d.payment_reference ?? "")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["payment_reference"],
        message: d.payment_provider === "cheque" ? "Cheque number is required" : "Bank transaction reference is required",
      });
    }
  });
export type RecordManualPaymentInput = z.infer<typeof recordManualPaymentSchema>;

/** SF-FT02 W1 B2-INV amendment (D-SBX1-5): Super Admin attested close of a ToyyibPay link. The database re-checks both lengths. */
export const attestCloseSchema = z.object({
  reason: z.string().trim().min(10, "Give the reason in at least 10 characters").max(500),
  evidence_ref: z.string().trim().min(3, "An evidence reference is required").max(200),
});
export type AttestCloseInput = z.infer<typeof attestCloseSchema>;

export const recordHrdfPaymentSchema = z.object({
  payment_provider: z.enum(["cash", "bank_transfer", "cheque", "other"]),
  payment_method: z.string().trim().max(100).optional().or(z.literal("")),
  amount: z.coerce.number().positive("Amount must be greater than 0"),
  payment_date: z.string().trim().optional().or(z.literal("")),
  payment_reference: z.string().trim().min(1, "Payment reference is required").max(200),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
});
export type RecordHrdfPaymentInput = z.infer<typeof recordHrdfPaymentSchema>;

// SF-UX02 M-C2 (D-C-3, C-4): the reason is mandatory, 10..500 after trim, matching cancel_invoice_unguarded().
export const cancelInvoiceSchema = z.object({
  reason: z.string().trim().min(10, "Give a reason of at least 10 characters.").max(500, "Keep the reason under 500 characters."),
});
export type CancelInvoiceInput = z.infer<typeof cancelInvoiceSchema>;

/**
 * SF-UX02 D1 (Release 1): sponsorship commitments (LO / PO / HRD Corp grant), their quotation links and operational
 * exemptions. Every bound is the D1 RPC's own (M-D1b / M-D1d); the database repeats every check and is the authority.
 * Amounts are informational only: nothing here is a payment, a receivable or a credit.
 */
export const SPONSORSHIP_COMMITMENT_TYPES = ["LO", "PO", "HRD_GRANT"] as const;
export const SPONSORSHIP_PO_KINDS = ["purchase_order", "local_order"] as const;
export const SPONSORSHIP_SPONSOR_KINDS = ["customer", "employer", "third_party", "government", "hrd_corp"] as const;

const sponsorshipDate = z.string().trim()
  .refine((value) => value === "" || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))), "Enter a valid date");
// numeric(12,2) on the database: up to 10 digits before the point and 2 after.
const sponsorshipAmount = z.string().trim()
  .refine((value) => value === "" || /^\d{1,10}(\.\d{1,2})?$/.test(value), "Enter an amount such as 1500.00");
const sponsorshipReason = z.string().trim()
  .min(10, "Give a reason of at least 10 characters").max(500, "Keep the reason under 500 characters");

export const sponsorshipCommitmentSchema = z.object({
  commitment_type: z.enum(SPONSORSHIP_COMMITMENT_TYPES, { message: "Choose LO, PO or HRD Corp grant" }),
  po_kind: z.union([z.literal(""), z.enum(SPONSORSHIP_PO_KINDS)]).default(""),
  sponsor_kind: z.enum(SPONSORSHIP_SPONSOR_KINDS, { message: "Choose the sponsor type" }),
  sponsor_company_id: z.string().trim().uuid("Choose a company from the list").optional().or(z.literal("")),
  sponsor_name: z.string().trim().min(2, "Sponsor name is required").max(200, "Keep the sponsor name under 200 characters"),
  sponsor_registration_no: z.string().trim().max(50, "Keep the registration number under 50 characters").optional().or(z.literal("")),
  reference_no: z.string().trim().min(1, "Reference number is required").max(100, "Keep the reference number under 100 characters"),
  issued_date: sponsorshipDate,
  valid_until: sponsorshipDate,
  amount_limit: sponsorshipAmount,
  notes: z.string().trim().max(2000, "Keep the notes under 2000 characters").optional().or(z.literal("")),
}).strict().superRefine((d, ctx) => {
  // M-D1b: po_kind is set exactly when the type is PO (a government Local Order is a PO, D-PD-1).
  if (d.commitment_type === "PO" && d.po_kind === "") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["po_kind"], message: "Choose Purchase Order or Local Order" });
  }
  if (d.commitment_type !== "PO" && d.po_kind !== "") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["po_kind"], message: "Only a PO has a PO kind" });
  }
  // Both are YYYY-MM-DD, so string order is date order.
  if (d.issued_date && d.valid_until && d.valid_until < d.issued_date) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["valid_until"], message: "Valid until cannot be before the issued date" });
  }
});
export type SponsorshipCommitmentInput = z.infer<typeof sponsorshipCommitmentSchema>;

/** Once a linked invoice has left draft only these two fields may change (update_sponsorship_commitment, commitment_frozen). */
export const sponsorshipCommitmentNotesSchema = z.object({
  valid_until: sponsorshipDate,
  notes: z.string().trim().max(2000, "Keep the notes under 2000 characters").optional().or(z.literal("")),
}).strict();
export type SponsorshipCommitmentNotesInput = z.infer<typeof sponsorshipCommitmentNotesSchema>;

export const sponsorshipLinkSchema = z.object({
  commitment_id: z.string().trim().uuid("Choose a sponsorship reference"),
  quotation_id: z.string().trim().uuid(),
  expected_amount: sponsorshipAmount,
}).strict();
export type SponsorshipLinkInput = z.infer<typeof sponsorshipLinkSchema>;

/** The reason is optional, except when releasing a link from a quotation voided for revision (C537-3); the RPC enforces that. */
export const sponsorshipUnlinkSchema = z.object({
  commitment_id: z.string().trim().uuid(),
  quotation_id: z.string().trim().uuid(),
  reason: z.string().trim().max(500, "Keep the reason under 500 characters")
    .refine((value) => value === "" || value.length >= 10, "Give a reason of at least 10 characters"),
}).strict();
export type SponsorshipUnlinkInput = z.infer<typeof sponsorshipUnlinkSchema>;

export const sponsorshipCloseSchema = z.object({
  reason: z.string().trim().max(500, "Keep the reason under 500 characters"),
}).strict();

export const sponsorshipCancelSchema = z.object({ reason: sponsorshipReason }).strict();

/** M-D1d (D-PD-5): attend-before-payment exemption. No money effect; Admin role and Sponsorships edit (the RPC re-checks). */
export const operationalExemptionGrantSchema = z.object({
  invoice_id: z.string().trim().uuid(),
  reason: sponsorshipReason,
  reference_no: z.string().trim().min(1, "Reference number is required").max(100, "Keep the reference number under 100 characters"),
  commitment_id: z.string().trim().uuid("Choose a sponsorship reference").optional().or(z.literal("")),
}).strict();
export type OperationalExemptionGrantInput = z.infer<typeof operationalExemptionGrantSchema>;

export const operationalExemptionRevokeSchema = z.object({
  exemption_id: z.string().trim().uuid(),
  invoice_id: z.string().trim().uuid(),
  reason: sponsorshipReason,
}).strict();

/**
 * Sales CRM Phase 4B — sales_tasks mutations. Priority reuses the same
 * low/medium/high family as salesLeadFollowUpSchema (see
 * 20260814250000_sales_tasks.sql's comment — this is deliberate, not an
 * oversight of the low/normal/high/urgent set the task brief suggested).
 * Relations (lead/opportunity/quotation) are all optional and independent.
 */
export const salesTaskSchema = z.object({
  title: z.string().trim().min(2, "Title is required").max(200),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  due_at: z.string().trim().optional().or(z.literal("")),
  assigned_to: z.string().uuid().optional().or(z.literal("")),
  lead_metadata_id: z.string().uuid().optional().or(z.literal("")),
  opportunity_id: z.string().uuid().optional().or(z.literal("")),
  quotation_id: z.string().uuid().optional().or(z.literal("")),
});
export type SalesTaskInput = z.infer<typeof salesTaskSchema>;

// Marketing CRM catalog values mirror the checks in the corresponding
// migrations. Keep these arrays as the single source for filter/form options.
export const MARKETING_CAMPAIGN_CHANNELS = [
  "meta_ads", "facebook_organic", "instagram", "tiktok", "google",
  "whatsapp", "email", "website", "event", "referral", "other",
] as const;
export const MARKETING_CAMPAIGN_STATUSES = ["draft", "active", "completed", "archived"] as const;
export const MARKETING_CONTACT_STATUSES = ["new", "nurturing", "sales_ready", "promoted", "archived"] as const;
export const MARKETING_CONTACT_SOURCES = ["manual", "newsletter", "event", "referral", "import", "website", "other"] as const;
export const MARKETING_CONTACT_CONSENT_STATUSES = ["not_set", "opted_in", "opted_out"] as const;

export const marketingCampaignSchema = z.object({
  name: z.string().trim().min(1).max(160),
  channel: z.enum(MARKETING_CAMPAIGN_CHANNELS),
  status: z.enum(MARKETING_CAMPAIGN_STATUSES).default("draft"),
  objective: z.string().trim().max(1000).optional().or(z.literal("")),
  start_date: z.string().trim().optional().or(z.literal("")),
  end_date: z.string().trim().optional().or(z.literal("")),
  budget: z.coerce.number().nonnegative().nullable(),
  actual_spend: z.coerce.number().nonnegative().nullable(),
  owner_id: z.string().uuid().optional().or(z.literal("")),
  course_id: z.string().uuid().optional().or(z.literal("")),
  utm_campaign: z.string().trim().max(160).optional().or(z.literal("")),
  notes: z.string().trim().max(4000).optional().or(z.literal("")),
}).superRefine((value, ctx) => {
  if (value.start_date && value.end_date && value.end_date < value.start_date) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["end_date"], message: "End date must be on or after the start date" });
  }
});

export const leadAttributionSchema = z.object({
  source: z.enum(["facebook", "tiktok", "whatsapp", "website", "referral", "other"]),
  campaign_id: z.string().uuid().optional().or(z.literal("")),
  utm_source: z.string().trim().max(160).optional().or(z.literal("")),
  utm_medium: z.string().trim().max(160).optional().or(z.literal("")),
  utm_campaign: z.string().trim().max(160).optional().or(z.literal("")),
  utm_content: z.string().trim().max(160).optional().or(z.literal("")),
  utm_term: z.string().trim().max(160).optional().or(z.literal("")),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
});
export type LeadAttributionInput = z.infer<typeof leadAttributionSchema>;

export const marketingContactSchema = z.object({
  full_name: z.string().trim().max(160).optional().or(z.literal("")),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  company: z.string().trim().max(160).optional().or(z.literal("")),
  source: z.enum(MARKETING_CONTACT_SOURCES),
  source_campaign_id: z.string().uuid().optional().or(z.literal("")),
  owner_id: z.string().uuid().optional().or(z.literal("")),
  next_follow_up_at: dateTimeInput,
  consent_status: z.enum(MARKETING_CONTACT_CONSENT_STATUSES).default("not_set"),
  consent_source: z.string().trim().max(160).optional().or(z.literal("")),
  consented_at: dateTimeInput,
}).refine((value) => Boolean(value.email || value.phone), { message: "Email or phone is required", path: ["email"] });

export const marketingContactConsentSchema = z.object({
  consent_status: z.enum(MARKETING_CONTACT_CONSENT_STATUSES),
  consent_source: z.string().trim().max(160).optional().or(z.literal("")),
});
export const marketingContactNoteSchema = z.object({
  note: z.string().trim().min(1).max(3000),
});

// ===== Participant Feedback (Phase 1) =================================

/** Closed list of problem categories a participant may select. */
export const FEEDBACK_PROBLEM_CATEGORIES = [
  "registration",
  "trainer",
  "training_material",
  "practical_equipment",
  "venue",
  "food_refreshment",
  "schedule",
  "assessment_examination",
  "certificate",
  "staff_service",
  "others",
] as const;

const rating = z.coerce.number().int().min(1).max(5);
const npsScore = z.coerce.number().int().min(0).max(10);

/** Public feedback form payload — mirrors what feedback_submit accepts. */
export const feedbackSubmissionSchema = z.object({
  token: z.string().trim().min(1),
  q1: rating, q2: rating, q3: rating, q4: rating, q5: rating,
  q6: rating, q7: rating, q8: rating, q9: rating, q10: rating,
  nps: npsScore,
  liked_most: z.string().trim().max(2000).optional().or(z.literal("")),
  improve: z.string().trim().max(2000).optional().or(z.literal("")),
  had_problem: z.boolean().default(false),
  problem_category: z.enum(FEEDBACK_PROBLEM_CATEGORIES).optional().nullable(),
  problem_description: z.string().trim().max(2000).optional().or(z.literal("")),
});
export type FeedbackSubmissionInput = z.infer<typeof feedbackSubmissionSchema>;

/** Admin: generate feedback links for every eligible participant in a schedule. */
export const feedbackGenerateLinksSchema = z.object({
  schedule_id: z.string().uuid(),
});
export type FeedbackGenerateLinksInput = z.infer<typeof feedbackGenerateLinksSchema>;

/** Admin: reopen a submitted feedback so the participant may resubmit. */
export const feedbackReopenSchema = z.object({
  feedback_id: z.string().uuid(),
});
export type FeedbackReopenInput = z.infer<typeof feedbackReopenSchema>;

export const FEEDBACK_ISSUE_PRIORITIES = ["low", "medium", "high", "critical"] as const;
export const FEEDBACK_ISSUE_STATUSES = ["open", "in_progress", "resolved", "closed"] as const;
export const FEEDBACK_ACTION_STATUSES = [
  "open", "assigned", "in_progress", "resolved", "verified", "closed",
] as const;

export const feedbackIssueSchema = z.object({
  source_feedback_id: z.string().uuid().optional().nullable(),
  schedule_id: z.string().uuid().optional().nullable(),
  category: z.string().trim().max(120).optional().or(z.literal("")),
  department: z.string().trim().max(160).optional().or(z.literal("")),
  title: z.string().trim().min(3).max(240),
  description: z.string().trim().max(4000).optional().or(z.literal("")),
  priority: z.enum(FEEDBACK_ISSUE_PRIORITIES).default("medium"),
});
export type FeedbackIssueInput = z.infer<typeof feedbackIssueSchema>;

export const feedbackIssueStatusSchema = z.object({
  issue_id: z.string().uuid(),
  status: z.enum(FEEDBACK_ISSUE_STATUSES),
});
export type FeedbackIssueStatusInput = z.infer<typeof feedbackIssueStatusSchema>;

export const feedbackActionSchema = z.object({
  issue_id: z.string().uuid(),
  schedule_id: z.string().uuid().optional().nullable(),
  category: z.string().trim().max(120).optional().or(z.literal("")),
  department: z.string().trim().max(160).optional().or(z.literal("")),
  title: z.string().trim().min(3).max(240),
  description: z.string().trim().max(4000).optional().or(z.literal("")),
  priority: z.enum(FEEDBACK_ISSUE_PRIORITIES).default("medium"),
  assigned_to: z.string().uuid().optional().nullable(),
  due_date: z.string().trim().max(10).optional().or(z.literal("")),
});
export type FeedbackActionInput = z.infer<typeof feedbackActionSchema>;

export const feedbackActionTransitionSchema = z.object({
  action_id: z.string().uuid(),
  status: z.enum(FEEDBACK_ACTION_STATUSES),
  corrective_action: z.string().trim().max(4000).optional().or(z.literal("")),
  verification_note: z.string().trim().max(4000).optional().or(z.literal("")),
});
export type FeedbackActionTransitionInput = z.infer<typeof feedbackActionTransitionSchema>;

export const feedbackActionAssignSchema = z.object({
  action_id: z.string().uuid(),
  assigned_to: z.string().uuid().optional().nullable(),
});
export type FeedbackActionAssignInput = z.infer<typeof feedbackActionAssignSchema>;

export const legacyLinkParticipantSchema = z.object({
  row_id: z.string().uuid(),
  participant_id: z.string().uuid(),
});
export type LegacyLinkParticipantInput = z.infer<typeof legacyLinkParticipantSchema>;

export const legacyRejectRowSchema = z.object({
  row_id: z.string().uuid(),
  reason: z.string().trim().max(500).optional().or(z.literal("")),
});
export type LegacyRejectRowInput = z.infer<typeof legacyRejectRowSchema>;

export const legacyCourseMappingSchema = z.object({
  course_map_id: z.string().uuid(),
  course_id: z.string().uuid(),
});
export type LegacyCourseMappingInput = z.infer<typeof legacyCourseMappingSchema>;

/*
 * SF-UX02 B2 (N314-5): free-text digit rules for Document Settings, identical to public.save_document_settings_version /
 * app.document_settings_text_leaks_account (migration 20261208100000):
 *   - change_reason, bank_label and account_holder: no run of 8 or more digits at all;
 *   - quotation_default_terms and invoice_default_payment_terms: no digit group (digits joined by single spaces or
 *     hyphens) whose digits contain an account number of this or the previous version.
 * Kept in this file (not a separate module) because Node contract tests import schemas.ts without a TS resolver.
 */
export const LONG_DIGIT_RUN = /[0-9]{8,}/;

export function hasLongDigitRun(text: string): boolean {
  return LONG_DIGIT_RUN.test(text);
}

export function textLeaksAccount(text: string, accountNumbers: readonly string[]): boolean {
  const numbers = accountNumbers.filter((n) => typeof n === "string" && n.length >= 8);
  if (numbers.length === 0) return false;
  for (const match of text.matchAll(/[0-9](?:[ -]?[0-9])*/g)) {
    const digits = match[0].replace(/[^0-9]/g, "");
    if (numbers.some((n) => digits.includes(n))) return true;
  }
  return false;
}

/**
 * SF-UX02 B2: one Document Settings version, as the Super Admin form submits it. The database
 * (public.save_document_settings_version) re-checks every rule below. Messages are fixed strings: no message ever repeats
 * what was typed (N314-8). An account number is typed twice; "keep" copies the stored number server-side, so the browser
 * never holds it (N314-9).
 */
export const documentSettingsBankAccountSchema = z
  .object({
    bank_code: z.enum(["maybank", "cimb"]),
    mode: z.enum(["keep", "new"]),
    bank_label: z.string().trim().min(1, "Enter the bank name shown on invoices").max(80, "Use at most 80 characters")
      .refine((v) => !hasLongDigitRun(v), "Do not put an account number here"),
    account_holder: z.string().trim().min(1, "Enter the account holder").max(120, "Use at most 120 characters")
      .refine((v) => !hasLongDigitRun(v), "Do not put an account number here"),
    account_number: z.string().trim().optional().or(z.literal("")),
    account_number_confirm: z.string().trim().optional().or(z.literal("")),
    show_on_payable: z.boolean(),
    qr_account_attested: z.boolean(),
  })
  .superRefine((d, ctx) => {
    if (d.mode === "new") {
      if (!/^[0-9]{8,20}$/.test(d.account_number ?? "")) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["account_number"], message: "Enter 8 to 20 digits, with no spaces" });
      } else if (d.account_number !== d.account_number_confirm) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["account_number_confirm"], message: "The two account numbers do not match" });
      }
    }
    if (d.bank_code !== "maybank" && d.qr_account_attested) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["qr_account_attested"], message: "Only the Maybank account has a QR" });
    }
  });

export const documentSettingsVersionSchema = z
  .object({
    base_version: z.coerce.number().int().min(0),
    quotation_validity_days: z.coerce.number({ error: "Enter a number of days" }).int("Enter whole days").min(1, "Use 1 to 365 days").max(365, "Use 1 to 365 days"),
    quotation_default_terms: z.string().trim().min(1, "Enter the quotation terms").max(3000, "Use at most 3000 characters"),
    invoice_due_days: z.coerce.number({ error: "Enter a number of days" }).int("Enter whole days").min(1, "Use 1 to 90 days").max(90, "Use 1 to 90 days"),
    invoice_default_payment_terms: z.string().trim().min(1, "Enter the invoice payment terms").max(3000, "Use at most 3000 characters"),
    bank_accounts: z.array(documentSettingsBankAccountSchema).max(2),
    owner_attested: z.boolean(),
    change_reason: z.string().trim().min(5, "Give the reason in at least 5 characters").max(500, "Use at most 500 characters")
      .refine((v) => !hasLongDigitRun(v), "Do not put an account number here"),
  })
  .superRefine((d, ctx) => {
    const codes = d.bank_accounts.map((a) => a.bank_code);
    if (new Set(codes).size !== codes.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["bank_accounts"], message: "Each bank can be listed once" });
    }
    if (d.bank_accounts.length > 0 && !d.owner_attested) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["owner_attested"], message: "Confirm that the account details are correct" });
    }
    // Numbers typed in this save; the database also checks the previous version's numbers.
    const typed = d.bank_accounts.filter((a) => a.mode === "new" && a.account_number).map((a) => a.account_number as string);
    for (const field of ["quotation_default_terms", "invoice_default_payment_terms"] as const) {
      if (textLeaksAccount(d[field], typed)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: "Do not put an account number here" });
      }
    }
  });
export type DocumentSettingsVersionInput = z.infer<typeof documentSettingsVersionSchema>;

/** Helper to flatten Zod errors into a { field: message } map for forms. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
