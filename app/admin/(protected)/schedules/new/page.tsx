import { requireModuleCapability } from "../../../../../lib/auth/session";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { PageHead } from "../../../../../components/admin/ui";
import { ScheduleForm } from "../ScheduleForm";
import { createSchedule } from "../actions";
import { loadCourseOptions, loadAssessorOptions, loadTrainerOptions } from "../options";
import { getAutomationSettings } from "../../automation/actions";

export const metadata = { title: "New Schedule — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

/**
 * Sales CRM Phase 3 handoff — when opened from a Won Opportunity's "Create
 * Training Schedule" action (opportunities/[id]/TrainingHandoffPanel.tsx),
 * `opportunityId` carries every other handoff param. All prefill values are
 * read straight from the URL rather than re-queried here, so this page
 * doesn't need to re-derive company/quotation/participant data — it only
 * needs the opportunity/quotation *numbers* for the banner text, which are
 * cheap single-row lookups.
 */
export default async function NewSchedulePage({
  searchParams,
}: {
  searchParams: Promise<{
    opportunityId?: string;
    quotationId?: string;
    courseId?: string;
    capacity?: string;
    venue?: string;
    notes?: string;
  }>;
}) {
  await requireModuleCapability("schedules", "edit");
  const sp = await searchParams;
  const [courses, settings, assessorOptions, trainerOptions] = await Promise.all([
    loadCourseOptions(),
    getAutomationSettings(),
    loadAssessorOptions(),
    loadTrainerOptions(),
  ]);

  let handoff: { opportunityId: string; quotationId?: string; opportunityNo?: string; quotationNo?: string } | undefined;
  let prefill: any = undefined;

  if (sp.opportunityId) {
    const supabase = await createSupabaseServerClient();
    // T1-c (G6-F1): Training staff no longer read Sales tables. training_handoff_refs returns only the handover
    // numbers for a Won opportunity (the quotation number only when it belongs to it); anything else is no row.
    const { data: refs, error: refsError } = await supabase.rpc("training_handoff_refs", {
      p_opportunity_id: sp.opportunityId,
      p_quotation_id: sp.quotationId || null,
    });
    if (refsError) console.error("schedules/new: training_handoff_refs failed", { code: refsError.code });
    const opp = !refsError && Array.isArray(refs) ? (refs[0] as { opportunity_no: string; quotation_no: string | null } | undefined) : undefined;
    if (opp) {
      handoff = {
        opportunityId: sp.opportunityId,
        quotationId: sp.quotationId || undefined,
        opportunityNo: opp.opportunity_no,
        quotationNo: opp.quotation_no ?? undefined,
      };
      prefill = {
        course_id: sp.courseId || "",
        capacity: sp.capacity || undefined,
        venue: sp.venue || "",
        notes: sp.notes || "",
        is_published: false,
      };
    }
  }

  return (
    <>
      <PageHead title="New Schedule" subtitle="A schedule code is generated automatically." />
      <ScheduleForm
        action={createSchedule}
        courses={courses}
        assessors={assessorOptions}
        trainers={trainerOptions}
        mode="create"
        defaultTrainingMode={settings.default_training_mode}
        schedule={prefill}
        handoff={handoff}
      />
    </>
  );
}
