-- ROLLBACK for 20261201170000_training_t1c_sales_handoff_isolation.sql (local design artefact; separate Owner approval
-- required to run anywhere). Restores the four Sales SELECT policies to their exact pre-T1-c text (the reviewed
-- Production/Staging definitions, md5 of pg_policies.qual pinned below) and drops public.training_handoff_refs.
-- The application code that calls training_handoff_refs must be reverted BEFORE this rollback is applied.
set local lock_timeout = '5s';

drop function if exists public.training_handoff_refs(uuid, uuid);

alter policy sales_quotations_select on public.sales_quotations using (
  (app.has_min_role('editor'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['sales'::text, 'sales_leads'::text, 'sales_opportunities'::text, 'sales_quotations'::text, 'sales_tasks'::text, 'sales_followups'::text, 'sales_reports'::text, 'invoices'::text, 'schedules'::text], 'view'::text) AS has_any_module_access)));

alter policy sales_opportunities_select on public.sales_opportunities using (
  (app.has_min_role('editor'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['sales'::text, 'sales_leads'::text, 'sales_opportunities'::text, 'sales_quotations'::text, 'sales_tasks'::text, 'sales_followups'::text, 'sales_reports'::text, 'companies'::text, 'invoices'::text, 'schedules'::text], 'view'::text) AS has_any_module_access)));

alter policy sales_quotation_items_select on public.sales_quotation_items using (
  (app.has_min_role('editor'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['sales'::text, 'sales_leads'::text, 'sales_opportunities'::text, 'sales_quotations'::text, 'sales_tasks'::text, 'sales_followups'::text, 'sales_reports'::text, 'invoices'::text, 'schedules'::text], 'view'::text) AS has_any_module_access)));

alter policy sales_activity_select on public.sales_activity using (
  (app.has_min_role('editor'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['sales'::text, 'sales_leads'::text, 'sales_opportunities'::text, 'sales_quotations'::text, 'sales_tasks'::text, 'sales_followups'::text, 'sales_reports'::text, 'companies'::text, 'invoices'::text, 'schedules'::text, 'marketing_contacts'::text], 'view'::text) AS has_any_module_access)));

do $t1c_rollback_post$
declare r record;
begin
  for r in select * from (values
      ($q$sales_quotations_select$q$, $q$19dd3ba8cad964a910bd17621e2d6add$q$),
      ($q$sales_opportunities_select$q$, $q$2a32c56f96bc5e9da8d4184bd964bda8$q$),
      ($q$sales_quotation_items_select$q$, $q$19dd3ba8cad964a910bd17621e2d6add$q$),
      ($q$sales_activity_select$q$, $q$3d7a97c0c4831486875febac222bfd21$q$)
    ) as t(pol, md5) loop
    if (select md5(qual) from pg_policies where schemaname = 'public' and policyname = r.pol) is distinct from r.md5 then
      raise exception 't1c_rollback_failed: % does not match the pre-T1-c definition', r.pol using errcode = 'P0001';
    end if;
  end loop;
  if to_regprocedure('public.training_handoff_refs(uuid,uuid)') is not null then
    raise exception 't1c_rollback_failed: training_handoff_refs still present' using errcode = 'P0001';
  end if;
end;
$t1c_rollback_post$;
