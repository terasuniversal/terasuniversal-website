-- ROLLBACK for 20261201180000_training_t1d_training_read_module_parity.sql (local design artefact; separate Owner
-- approval required to run anywhere). Restores the eight SELECT policies to their exact pre-T1-d text (md5 of
-- pg_policies.qual pinned below). This RE-OPENS G6-F7 (role-only Training reads); use it only to contain a critical
-- operational regression. No data is changed by T1-d, so no data restore is needed.
set local lock_timeout = '5s';

alter policy course_schedules_select on public.course_schedules using (app.has_min_role('trainer'::user_role));
alter policy schedule_participants_select on public.schedule_participants using (app.has_min_role('trainer'::user_role));
alter policy attendance_select on public.attendance using (app.has_min_role('trainer'::user_role));
alter policy assessments_select on public.assessments using (app.has_min_role('trainer'::user_role));
alter policy participant_skill_results_select on public.participant_skill_results using (app.has_min_role('trainer'::user_role));
alter policy certificate_skill_results_select on public.certificate_skill_results using (app.has_min_role('trainer'::user_role));

alter policy schedule_assessors_read on public.schedule_assessors using (
  (app.has_min_role('trainer'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['schedules'::text, 'attendance'::text, 'assessment'::text, 'assessors'::text, 'dashboard'::text], 'view'::text) AS has_any_module_access)));

alter policy schedule_groups_read on public.schedule_groups using (
  (app.has_min_role('trainer'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['schedules'::text, 'attendance'::text, 'assessment'::text, 'assessors'::text, 'dashboard'::text], 'view'::text) AS has_any_module_access)));

do $t1d_rollback_post$
declare r record;
begin
  for r in select * from (values
      ('course_schedules_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('schedule_participants_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('attendance_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('assessments_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('participant_skill_results_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('certificate_skill_results_select', '7e90eec7ef8faf454108d5047de4643a'),
      ('schedule_assessors_read', 'ac86fe5259be4a899732a5329537d5c2'),
      ('schedule_groups_read', 'ac86fe5259be4a899732a5329537d5c2')
    ) as t(pol, md5) loop
    if (select md5(qual) from pg_policies where schemaname = 'public' and policyname = r.pol) is distinct from r.md5 then
      raise exception 't1d_rollback_failed: % does not match the pre-T1-d definition', r.pol using errcode = 'P0001';
    end if;
  end loop;
end;
$t1d_rollback_post$;
