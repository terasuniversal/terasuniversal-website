-- Training T1-d: Training read access follows the module grants (G6-F7).
-- Approval: OWNER-CRM-G6F7-LOCAL-20261201 (Option A, Website-reviewed design incl. Option B). LOCAL AND DOCKER ONLY
-- until a separate GO.
-- Before: the SELECT policies of six Training tables were app.has_min_role('trainer') only, so every active staff
-- account (editor or above, including a Custom Module Access editor with no Training grant, e.g. Sales-only,
-- Finance-only or Dashboard-only) could read every attendance, assessment and skill-result row directly through the
-- API, although the write policies of the same tables already require the module grant. schedule_assessors_read and
-- schedule_groups_read (T1-a) also admitted the 'dashboard' module, which the dashboard code never relies on (it loads
-- these rows only for holders of schedules / assessors).
-- After: each SELECT policy keeps its name, role (authenticated), PERMISSIVE and the has_min_role('trainer') floor,
-- and adds the existing pattern of certificates_select / schedule_assessors_read:
-- (SELECT app.has_any_module_access(ARRAY[<modules whose pages read the table>], 'view')). The module lists are the
-- reviewed reader inventory (G6F7_ASSESSMENT_AND_T1D_DESIGN.md section 5/7). Users without Custom Module Access keep
-- role-default access (has_module_access_level falls back to the catalog), so Super Admin, role-default editors and
-- Trainers are unchanged. Write policies, executor (i3e) policies, RPCs, helpers and grants are NOT changed.
-- Accepted limitations (Owner, W-1(a) and W-2): an Admin with only Automation (and no certificates/participants/
-- attendance/assessment grant) sees an incomplete certificate-eligibility count; an Admin without any Training or
-- Sales grant sees the registration queue without schedule details. Both are backlog items for application code.
-- Requires T1-a (20261201150000): it owns the module-based schedule_assessors_read / schedule_groups_read pinned below.

do $t1d_requires$
begin
  if to_regprocedure('app.has_any_module_access(text[],text)') is null or to_regprocedure('app.has_min_role(public.user_role)') is null then
    raise exception 't1d_precondition_failed: app.has_any_module_access / app.has_min_role missing - nothing changed' using errcode = 'P0001';
  end if;
end;
$t1d_requires$;

set local lock_timeout = '5s';

-- Pre-state pin: the eight policies must be exactly the reviewed definitions (md5 of pg_policies.qual).
do $t1d_pre$
declare r record;
begin
  for r in select * from (values
      ('course_schedules', 'course_schedules_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('schedule_participants', 'schedule_participants_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('attendance', 'attendance_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('assessments', 'assessments_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('participant_skill_results', 'participant_skill_results_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('certificate_skill_results', 'certificate_skill_results_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('schedule_assessors', 'schedule_assessors_read', 'ac86fe5259be4a899732a5329537d5c2'),
      ('schedule_groups', 'schedule_groups_read', 'ac86fe5259be4a899732a5329537d5c2')
    ) as t(tbl, pol, md5) loop
    if (select md5(qual) from pg_policies where schemaname = 'public' and tablename = r.tbl and policyname = r.pol
          and cmd = 'SELECT' and roles::text = '{authenticated}' and permissive = 'PERMISSIVE' and with_check is null)
       is distinct from r.md5 then
      raise exception 't1d_precondition_failed: %.% is not the reviewed pre-T1-d definition (T1-a applied?) - nothing changed', r.tbl, r.pol
        using errcode = 'P0001';
    end if;
  end loop;
end;
$t1d_pre$;

-- Every other policy on these tables (write policies, executor policies) must be byte-identical afterwards.
create temporary table t1d_other_policies on commit drop as
  select tablename, policyname, md5(coalesce(cmd, '') || '|' || roles::text || '|' || coalesce(qual, '') || '|' || coalesce(with_check, '') || '|' || permissive) h
  from pg_policies
  where schemaname = 'public'
    and tablename in ('course_schedules', 'schedule_participants', 'attendance', 'assessments', 'participant_skill_results',
                      'certificate_skill_results', 'schedule_assessors', 'schedule_groups')
    and policyname not in ('course_schedules_select', 'schedule_participants_select', 'attendance_select', 'assessments_select',
                           'participant_skill_results_select', 'certificate_skill_results_select', 'schedule_assessors_read', 'schedule_groups_read');

alter policy course_schedules_select on public.course_schedules using (
  (app.has_min_role('trainer'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['schedules'::text, 'attendance'::text, 'assessment'::text, 'assessors'::text, 'certificates'::text, 'participants'::text, 'companies'::text, 'feedback'::text, 'feedback_issues'::text, 'feedback_responses'::text, 'reports'::text, 'automation'::text, 'sales_leads'::text, 'sales_opportunities'::text, 'sales_reports'::text], 'view'::text) AS has_any_module_access)));

alter policy schedule_participants_select on public.schedule_participants using (
  (app.has_min_role('trainer'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['schedules'::text, 'attendance'::text, 'assessment'::text, 'certificates'::text, 'participants'::text, 'companies'::text, 'feedback'::text, 'sales_reports'::text], 'view'::text) AS has_any_module_access)));

alter policy attendance_select on public.attendance using (
  (app.has_min_role('trainer'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['attendance'::text, 'certificates'::text, 'participants'::text], 'view'::text) AS has_any_module_access)));

alter policy assessments_select on public.assessments using (
  (app.has_min_role('trainer'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['assessment'::text, 'certificates'::text, 'participants'::text], 'view'::text) AS has_any_module_access)));

alter policy participant_skill_results_select on public.participant_skill_results using (
  (app.has_min_role('trainer'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['assessment'::text, 'certificates'::text], 'view'::text) AS has_any_module_access)));

alter policy certificate_skill_results_select on public.certificate_skill_results using (
  (app.has_min_role('trainer'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['certificates'::text], 'view'::text) AS has_any_module_access)));

-- Option B: the T1-a lists without 'dashboard'.
alter policy schedule_assessors_read on public.schedule_assessors using (
  (app.has_min_role('trainer'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['schedules'::text, 'attendance'::text, 'assessment'::text, 'assessors'::text], 'view'::text) AS has_any_module_access)));

alter policy schedule_groups_read on public.schedule_groups using (
  (app.has_min_role('trainer'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['schedules'::text, 'attendance'::text, 'assessment'::text, 'assessors'::text], 'view'::text) AS has_any_module_access)));

-- Post-state pin.
do $t1d_post$
declare r record;
begin
  for r in select * from (values
      ('course_schedules', 'course_schedules_select', 'a8239809d5ea0d926968486dfafff003'),
      ('schedule_participants', 'schedule_participants_select', '987c85a1294ff4676b37e384be515ae3'),
      ('attendance', 'attendance_select', '18ae46f6e22438bf31fd76057538919f'),
      ('assessments', 'assessments_select', 'b0f2208706366fadd232b6542426f933'),
      ('participant_skill_results', 'participant_skill_results_select', '2818a3b9b937c9954621b9115d5a5b22'),
      ('certificate_skill_results', 'certificate_skill_results_select', '004b7969c19a63efe0b79c9283951706'),
      ('schedule_assessors', 'schedule_assessors_read', '48cfcb264770706d11b69aa86a32db66'),
      ('schedule_groups', 'schedule_groups_read', '48cfcb264770706d11b69aa86a32db66')
    ) as t(tbl, pol, md5) loop
    if (select md5(qual) from pg_policies where schemaname = 'public' and tablename = r.tbl and policyname = r.pol
          and cmd = 'SELECT' and roles::text = '{authenticated}' and permissive = 'PERMISSIVE' and with_check is null)
       is distinct from r.md5 then
      raise exception 't1d_postcondition_failed: %.% is not the reviewed post-T1-d definition', r.tbl, r.pol using errcode = 'P0001';
    end if;
  end loop;
  if exists (select 1 from t1d_other_policies o
               left join pg_policies p on p.schemaname = 'public' and p.tablename = o.tablename and p.policyname = o.policyname
              where p.policyname is null
                 or md5(coalesce(p.cmd, '') || '|' || p.roles::text || '|' || coalesce(p.qual, '') || '|' || coalesce(p.with_check, '') || '|' || p.permissive) <> o.h)
     or (select count(*) from pg_policies where schemaname = 'public'
           and tablename in ('course_schedules', 'schedule_participants', 'attendance', 'assessments', 'participant_skill_results',
                             'certificate_skill_results', 'schedule_assessors', 'schedule_groups'))
        <> (select count(*) from t1d_other_policies) + 8 then
    raise exception 't1d_postcondition_failed: another policy on a Training table changed' using errcode = 'P0001';
  end if;
end;
$t1d_post$;
