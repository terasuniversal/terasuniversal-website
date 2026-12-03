"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { requireRole, requireModuleAccess, hasModuleCapability } from "../../../../../lib/auth/session";
import { isAdmin } from "../../../../../lib/auth/rbac";
import { salesTaskSchema, fieldErrors } from "../../../../../lib/validation/schemas";
import {
  parseTaskDueDateTimeLocal,
  taskActionReturnHref,
  taskQueueContextFromForm,
  taskQueueReturnHref,
  taskStatusTransition,
} from "../../../../../lib/sales/task-queue";

export type TaskFormState = { errors?: Record<string, string>; message?: string };
export type TaskActionState = { errors?: Record<string, string>; message?: string };

function revalidateTasks(taskId?: string) {
  revalidatePath("/admin/sales/tasks");
  revalidatePath("/admin/sales");
  if (taskId) revalidatePath(`/admin/sales/tasks/${taskId}`);
}

function readForm(formData: FormData) {
  const v = (k: string) => {
    const x = formData.get(k);
    return x === null ? "" : String(x).trim();
  };
  return {
    title: v("title"),
    description: v("description"),
    priority: (v("priority") || "medium") as any,
    due_at: v("due_at"),
    assigned_to: v("assigned_to"),
    lead_metadata_id: v("lead_metadata_id"),
    opportunity_id: v("opportunity_id"),
    quotation_id: v("quotation_id"),
  };
}

/**
 * A task may be linked to none, one, or several of lead/opportunity/
 * quotation (Task 9) — but sales_activity.lead_metadata_id is NOT NULL, so
 * logging a task event requires resolving one via whichever relation is
 * actually set, following the existing FK chain
 * (quotation -> opportunity -> lead) rather than assuming it's on the task
 * directly.
 */
async function resolveLeadMetadataId(
  supabase: any,
  refs: { lead_metadata_id: string | null; opportunity_id: string | null; quotation_id: string | null }
): Promise<string | null> {
  if (refs.lead_metadata_id) return refs.lead_metadata_id;
  if (refs.opportunity_id) {
    const { data } = await supabase.from("sales_opportunities").select("lead_metadata_id").eq("id", refs.opportunity_id).maybeSingle();
    if (data?.lead_metadata_id) return data.lead_metadata_id;
  }
  if (refs.quotation_id) {
    const { data } = await supabase
      .from("sales_quotations")
      .select("sales_opportunities(lead_metadata_id)")
      .eq("id", refs.quotation_id)
      .maybeSingle();
    const leadId = (data as any)?.sales_opportunities?.lead_metadata_id;
    if (leadId) return leadId;
  }
  return null;
}

async function logTaskActivity(supabase: any, taskId: string, leadMetadataId: string | null, type: string, note: string, actorId: string, refs: { opportunity_id: string | null; quotation_id: string | null }): Promise<boolean> {
  if (!leadMetadataId) return true; // No Sales entity relation — the table's own audit trigger is the record of this event.
  const { error } = await supabase.from("sales_activity").insert({
    lead_metadata_id: leadMetadataId,
    opportunity_id: refs.opportunity_id,
    quotation_id: refs.quotation_id,
    type,
    note,
    actor_id: actorId,
  });
  if (error) console.error("sales task activity insert failed", { type, code: error.code });
  return !error;
}

export async function createTask(_prev: TaskFormState, formData: FormData): Promise<TaskFormState> {
  const profile = await requireRole("editor");
  await requireModuleAccess("sales_tasks", "edit");
  const raw = readForm(formData);
  const parsed = salesTaskSchema.safeParse(raw);
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const dueAt = parsed.data.due_at ? parseTaskDueDateTimeLocal(parsed.data.due_at) : null;
  if (parsed.data.due_at && !dueAt) return { errors: { due_at: "Enter a valid due date and time." } };

  const assignedTo = parsed.data.assigned_to || null;
  // Assigning to someone else = managing others' tasks: admin role (as before) or sales_tasks at Admin level.
  if (assignedTo && assignedTo !== profile.id && !(isAdmin(profile.role) || (await hasModuleCapability("sales_tasks", "admin", profile)))) {
    return { message: "Assigning a task to another staff member requires Admin access. You can still create it assigned to yourself." };
  }

  const supabase = await createSupabaseServerClient();
  const refs = {
    lead_metadata_id: parsed.data.lead_metadata_id || null,
    opportunity_id: parsed.data.opportunity_id || null,
    quotation_id: parsed.data.quotation_id || null,
  };
  const { data: created, error } = await supabase
    .from("sales_tasks")
    .insert({
      title: parsed.data.title,
      description: parsed.data.description || null,
      priority: parsed.data.priority,
      due_at: dueAt,
      assigned_to: assignedTo ?? profile.id,
      ...refs,
    })
    .select("id")
    .single();
  if (error) return { message: error.message };

  const leadMetadataId = await resolveLeadMetadataId(supabase, refs);
  // The task exists now; returning to the form would invite a duplicate, so the redirect
  // stands and carries a fixed warning when the timeline write failed.
  const logged = await logTaskActivity(supabase, created.id, leadMetadataId, "task_created", `Task created: ${parsed.data.title}`, profile.id, refs);

  revalidateTasks(created.id);
  redirect(logged ? "/admin/sales/tasks" : "/admin/sales/tasks?feedback=created-activity-warning");
}

export async function updateTask(taskId: string, _prev: TaskFormState, formData: FormData): Promise<TaskFormState> {
  const profile = await requireRole("editor");
  await requireModuleAccess("sales_tasks", "edit");

  if (formData.get("intent") === "reschedule") {
    const rawDueAt = formData.get("due_at");
    const dueAt = typeof rawDueAt === "string" ? parseTaskDueDateTimeLocal(rawDueAt) : null;
    if (!dueAt) return { errors: { due_at: "Enter a valid due date and time." } };

    const supabase = await createSupabaseServerClient();
    const { data: task, error: readError } = await supabase
      .from("sales_tasks")
      .select("status, assigned_to, created_by")
      .eq("id", taskId)
      .is("deleted_at", null)
      .maybeSingle();
    if (readError || !task) return { message: "Task could not be loaded. Refresh and try again." };
    if (!(isAdmin(profile.role) || (await hasModuleCapability("sales_tasks", "admin", profile))) && task.assigned_to !== profile.id && task.created_by !== profile.id) {
      return { message: "You do not have permission to reschedule this task." };
    }
    if (task.status !== "open" && task.status !== "in_progress") {
      return { message: "Only open tasks can be rescheduled." };
    }

    const { data: updated, error } = await supabase
      .from("sales_tasks")
      .update({ due_at: dueAt })
      .eq("id", taskId)
      .eq("status", task.status)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) return { message: "Unable to update the task due date. Try again." };
    if (!updated) return { message: "This task changed while you were working. Refresh and try again." };

    revalidateTasks(taskId);
    redirect(taskActionReturnHref(formData, taskId, "rescheduled"));
  }

  const parsed = salesTaskSchema.safeParse(readForm(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const dueAt = parsed.data.due_at ? parseTaskDueDateTimeLocal(parsed.data.due_at) : null;
  if (parsed.data.due_at && !dueAt) return { errors: { due_at: "Enter a valid due date and time." } };

  const assignedTo = parsed.data.assigned_to || null;
  if (assignedTo && !(isAdmin(profile.role) || (await hasModuleCapability("sales_tasks", "admin", profile)))) {
    const { data: existing } = await (await createSupabaseServerClient()).from("sales_tasks").select("assigned_to").eq("id", taskId).maybeSingle();
    if (assignedTo !== profile.id && assignedTo !== existing?.assigned_to) {
      return { message: "Reassigning a task to another staff member requires Admin access." };
    }
  }

  const supabase = await createSupabaseServerClient();
  // Completed and cancelled tasks are read-only until reopened through the status workflow (UAT F-UAT-3); the
  // status filter on the update also closes the race with a concurrent completion.
  const { data: current, error: currentError } = await supabase
    .from("sales_tasks")
    .select("status")
    .eq("id", taskId)
    .is("deleted_at", null)
    .maybeSingle();
  if (currentError) return { message: "Task could not be loaded. Refresh and try again." };
  if (current && current.status !== "open" && current.status !== "in_progress") {
    return { message: "Completed or cancelled tasks are read-only. Reopen the task to edit it." };
  }
  const { data: updated, error } = await supabase
    .from("sales_tasks")
    .update({
      title: parsed.data.title,
      description: parsed.data.description || null,
      priority: parsed.data.priority,
      due_at: dueAt,
      assigned_to: assignedTo,
      lead_metadata_id: parsed.data.lead_metadata_id || null,
      opportunity_id: parsed.data.opportunity_id || null,
      quotation_id: parsed.data.quotation_id || null,
    })
    .eq("id", taskId)
    .in("status", ["open", "in_progress"])
    .select("id")
    .maybeSingle();
  if (error) return { message: error.message };
  if (!updated) return { message: "Task not found, or you don't have permission to edit it (only the owner or an Admin can)." };

  revalidateTasks(taskId);
  // Edit form posts return_mode=detail: land back on this task with the "updated" notice (same pattern as the
  // status actions); other callers keep the queue return.
  redirect(taskActionReturnHref(formData, taskId, "updated"));
}

/**
 * Status transitions — a single action covering in_progress/completed/
 * cancelled/reopened (back to open). Only the three terminal-adjacent
 * transitions log sales_activity (Task 12); in_progress does not, since
 * it's not one of the four listed meaningful event types.
 */
export async function setTaskStatus(
  taskId: string,
  newStatus: "in_progress" | "completed" | "cancelled" | "open",
  _prev: TaskActionState,
  formData: FormData,
): Promise<TaskActionState> {
  const profile = await requireRole("editor");
  await requireModuleAccess("sales_tasks", "edit");
  const supabase = await createSupabaseServerClient();

  const { data: task, error: readError } = await supabase
    .from("sales_tasks")
    .select("title, status, lead_metadata_id, opportunity_id, quotation_id, assigned_to, created_by")
    .eq("id", taskId)
    .is("deleted_at", null)
    .maybeSingle();
  if (readError || !task) return { message: "Task could not be loaded. Refresh and try again." };
  if (!(isAdmin(profile.role) || (await hasModuleCapability("sales_tasks", "admin", profile))) && task.assigned_to !== profile.id && task.created_by !== profile.id) {
    return { message: "You do not have permission to change this task." };
  }

  const currentStatus = task.status as "open" | "in_progress" | "completed" | "cancelled";
  const transition = taskStatusTransition(currentStatus, newStatus);
  if (transition === "invalid") return { message: "This task can no longer be changed to that status." };
  if (transition === "already_completed") {
    redirect(taskActionReturnHref(formData, taskId, "completed"));
  }

  const patch: Record<string, unknown> = { status: newStatus };
  patch.completed_at = newStatus === "completed" ? new Date().toISOString() : null;

  const { data: updated, error } = await supabase
    .from("sales_tasks")
    .update(patch)
    .eq("id", taskId)
    .eq("status", currentStatus)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) return { message: "Unable to update the task status. Try again." };
  if (!updated) return { message: "This task changed while you were working. Refresh and try again." };

  const refs = { opportunity_id: task.opportunity_id, quotation_id: task.quotation_id };
  const eventByStatus: Record<string, string | null> = {
    completed: "task_completed",
    cancelled: "task_cancelled",
    open: task.status === "completed" || task.status === "cancelled" ? "task_reopened" : null,
    in_progress: null,
  };
  const eventType = eventByStatus[newStatus];
  const activitySaved = eventType
    ? await logTaskActivity(supabase, taskId, task.lead_metadata_id, eventType, `${task.title} — ${newStatus.replace("_", " ")}`, profile.id, refs)
    : true;

  revalidateTasks(taskId);
  const feedback = !activitySaved ? "activity-warning" : newStatus === "completed" ? "completed" : "updated";
  redirect(taskActionReturnHref(formData, taskId, feedback));
}

/** Soft-delete. Admin with Tasks edit (as before) or sales_tasks at Admin level; Sales Staff (Edit) cannot delete
 * tasks - they cancel them. Prefer cancelling a task over deleting it; this exists for genuine mistakes. */
export async function deleteTask(taskId: string): Promise<{ message?: string }> {
  const profile = await requireRole("editor");
  await requireModuleAccess("sales_tasks", "edit");
  if (!(isAdmin(profile.role) || (await hasModuleCapability("sales_tasks", "admin", profile)))) redirect("/admin/no-access");
  const supabase = await createSupabaseServerClient();
  // SF-FT02 W2 (B5-APP): the result is checked; a task that is already deleted, missing or hidden by RLS is reported.
  const { data: deleted, error } = await supabase
    .from("sales_tasks")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", taskId)
    .is("deleted_at", null)
    .select("id");
  if (error) {
    console.error("sales task delete failed", { code: error.code ?? null });
    return { message: "Unable to delete the task. Try again." };
  }
  if (!deleted || deleted.length === 0) return { message: "This task was not deleted. It may already be deleted or you may not have access. Reload the page." };
  revalidateTasks();
  return {};
}
