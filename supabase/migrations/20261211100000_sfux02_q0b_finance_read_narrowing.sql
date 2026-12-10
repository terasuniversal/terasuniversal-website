-- SF-UX02 Q0 M-Q0b (Q0 L-1 v1.2 §3.1; Owner GO-A 544cc6e7). One logical change: narrow two SELECT policies so the
-- Finance, Quotations, Sales Reports, Invoices and Companies module grants no longer open sales_opportunities rows
-- (contact_person / contact_email / contact_phone, F513-1) or sales_lead_metadata rows.
-- Before (pinned by md5 below):
--  * sales_opportunities_select admitted sales, sales_leads, sales_opportunities, sales_quotations, sales_tasks,
--    sales_followups, sales_reports, companies, invoices (view) + editor.
--  * sales_lead_metadata_select admitted sales, sales_leads, sales_opportunities, sales_tasks, sales_followups,
--    sales_reports, marketing_contacts (view) + editor.
-- After:
--  * sales_opportunities_select: sales, sales_leads, sales_opportunities, sales_tasks, sales_followups (+ editor).
--    'companies' is removed too (C526-1(a)): kept, any future companies:view grant would silently reopen every
--    opportunity contact.
--  * sales_lead_metadata_select: sales_reports removed; everything else unchanged.
-- The pages these modules use read through the M-Q0a definer RPCs (get_opportunity_refs,
-- get_quotation_customer_fallback, get_sales_report_metrics), so they keep working. No other policy, grant or function
-- changes. INSERT/UPDATE policies on both tables are untouched.
-- Requires 20261211090000 (M-Q0a) and the application release that uses it; apply in its own window after that release
-- is verified (Q0 L-1 v1.2 §3.4). Rollback: docs/security/crm-rbac/20261211100000_sfux02_q0b_finance_read_narrowing.rollback.sql

do $q0b_requires$
begin
  if to_regprocedure('app.has_min_role(public.user_role)') is null
     or to_regprocedure('app.has_any_module_access(text[],text)') is null then
    raise exception 'q0b_precondition_failed: permission helpers missing - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('public.get_opportunity_refs(uuid[])') is null
     or to_regprocedure('public.get_quotation_customer_fallback(uuid)') is null
     or to_regprocedure('public.get_sales_report_metrics(timestamptz,timestamptz)') is null
     or to_regprocedure('public.list_quotable_opportunities(text,integer,integer)') is null then
    raise exception 'q0b_precondition_failed: M-Q0a read RPCs missing - nothing changed' using errcode = 'P0001';
  end if;
end;
$q0b_requires$;

set local lock_timeout = '5s';

-- Pre-state pin: both policies must be exactly the reviewed definitions (md5 of pg_policies.qual), or already exactly
-- this migration's post-state (a re-run then re-applies the same text and changes nothing).
do $q0b_pre$
declare r record; p record;
begin
  for r in select * from (values
      ($q$sales_opportunities$q$, $q$sales_opportunities_select$q$, $q$214116377737c5bb4b5a0f545be854fb$q$, $q$2136ffd6eac645c562caaa4c0d42de08$q$),
      ($q$sales_lead_metadata$q$, $q$sales_lead_metadata_select$q$, $q$eca6494b1a606018eba9dd85d9f08e05$q$, $q$569dda2130d98d6e5be5480cf58e6c82$q$)
    ) as t(tbl, pol, md5, md5_post) loop
    select * into p from pg_policies where schemaname = 'public' and tablename = r.tbl and policyname = r.pol;
    if p.policyname is null or p.cmd <> 'SELECT' or p.permissive <> 'PERMISSIVE' or p.roles::text <> '{authenticated}'
       or p.with_check is not null or md5(p.qual) not in (r.md5, r.md5_post) then
      raise exception 'q0b_precondition_failed: %.% is not the reviewed pre-state - nothing changed', r.tbl, r.pol using errcode = 'P0001';
    end if;
  end loop;
  -- No other SELECT policy may exist on these tables: a second permissive policy would keep the rows open.
  if (select count(*) from pg_policies where schemaname = 'public' and tablename in ('sales_opportunities', 'sales_lead_metadata')
        and cmd in ('SELECT', 'ALL')) <> 2 then
    raise exception 'q0b_precondition_failed: unexpected extra SELECT/ALL policy - nothing changed' using errcode = 'P0001';
  end if;
end;
$q0b_pre$;

alter policy sales_opportunities_select on public.sales_opportunities using (
  app.has_min_role('editor'::public.user_role) and (select app.has_any_module_access(array['sales', 'sales_leads',
    'sales_opportunities', 'sales_tasks', 'sales_followups'], 'view')));

alter policy sales_lead_metadata_select on public.sales_lead_metadata using (
  app.has_min_role('editor'::public.user_role) and (select app.has_any_module_access(array['sales', 'sales_leads',
    'sales_opportunities', 'sales_tasks', 'sales_followups', 'marketing_contacts'], 'view')));

-- Postcondition: the reviewed post-state text, and none of the removed modules left in either policy.
do $q0b_post$
declare r record;
begin
  for r in select * from (values
      ($q$sales_opportunities_select$q$, $q$2136ffd6eac645c562caaa4c0d42de08$q$),
      ($q$sales_lead_metadata_select$q$, $q$569dda2130d98d6e5be5480cf58e6c82$q$)
    ) as t(pol, md5) loop
    if (select md5(qual) from pg_policies where schemaname = 'public' and policyname = r.pol) is distinct from r.md5 then
      raise exception 'q0b_postcondition_failed: % is not the reviewed post-state', r.pol using errcode = 'P0001';
    end if;
  end loop;
  if exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'sales_opportunities_select'
              and (qual like '%''sales_quotations''%' or qual like '%''sales_reports''%' or qual like '%''invoices''%'
                   or qual like '%''companies''%'))
     or exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'sales_lead_metadata_select'
              and qual like '%''sales_reports''%')
     or (select count(*) from pg_policies where schemaname = 'public' and tablename in ('sales_opportunities', 'sales_lead_metadata')
              and cmd in ('SELECT', 'ALL') and permissive = 'PERMISSIVE' and roles::text = '{authenticated}' and with_check is null) <> 2 then
    raise exception 'q0b_postcondition_failed: narrowed policies' using errcode = 'P0001';
  end if;
end;
$q0b_post$;
