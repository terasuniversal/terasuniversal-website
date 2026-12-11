-- ROLLBACK for 20261211100000_sfux02_q0b_finance_read_narrowing.sql (SF-UX02 Q0 M-Q0b; local design artefact, separate
-- Owner approval required to run anywhere). Restores sales_opportunities_select and sales_lead_metadata_select to their
-- exact pre-M-Q0b text (md5 of pg_policies.qual pinned below). Refuses unless both policies are exactly the M-Q0b
-- post-state (or already the restored pre-state, so a re-run changes nothing), so it never overwrites a later change.
-- The application may stay on the M-Q0a RPCs: they work under either policy text. Roll this back before the M-Q0a
-- rollback (which refuses while this narrowing is in place).

do $q0b_rollback_pre$
declare r record;
begin
  for r in select * from (values
      ($q$sales_opportunities_select$q$, $q$2136ffd6eac645c562caaa4c0d42de08$q$, $q$214116377737c5bb4b5a0f545be854fb$q$),
      ($q$sales_lead_metadata_select$q$, $q$569dda2130d98d6e5be5480cf58e6c82$q$, $q$eca6494b1a606018eba9dd85d9f08e05$q$)
    ) as t(pol, md5, md5_pre) loop
    if coalesce((select md5(qual) from pg_policies where schemaname = 'public' and policyname = r.pol), '<missing>') not in (r.md5, r.md5_pre) then
      raise exception 'q0b_rollback_refused: % is not the M-Q0b post-state - nothing changed', r.pol using errcode = 'P0001';
    end if;
  end loop;
end;
$q0b_rollback_pre$;

set local lock_timeout = '5s';

alter policy sales_opportunities_select on public.sales_opportunities using (
  (app.has_min_role('editor'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['sales'::text, 'sales_leads'::text, 'sales_opportunities'::text, 'sales_quotations'::text, 'sales_tasks'::text, 'sales_followups'::text, 'sales_reports'::text, 'companies'::text, 'invoices'::text], 'view'::text) AS has_any_module_access)));

alter policy sales_lead_metadata_select on public.sales_lead_metadata using (
  (app.has_min_role('editor'::user_role) AND ( SELECT app.has_any_module_access(ARRAY['sales'::text, 'sales_leads'::text, 'sales_opportunities'::text, 'sales_tasks'::text, 'sales_followups'::text, 'sales_reports'::text, 'marketing_contacts'::text], 'view'::text) AS has_any_module_access)));

do $q0b_rollback_post$
declare r record;
begin
  for r in select * from (values
      ($q$sales_opportunities_select$q$, $q$214116377737c5bb4b5a0f545be854fb$q$),
      ($q$sales_lead_metadata_select$q$, $q$eca6494b1a606018eba9dd85d9f08e05$q$)
    ) as t(pol, md5) loop
    if (select md5(qual) from pg_policies where schemaname = 'public' and policyname = r.pol) is distinct from r.md5 then
      raise exception 'q0b_rollback_postcondition_failed: % is not the pre-M-Q0b text', r.pol using errcode = 'P0001';
    end if;
  end loop;
end;
$q0b_rollback_post$;
