-- Training T1-c: Sales data isolation for Training schedule permissions (G6-F1).
-- Approval: OWNER-CRM-T1-REMEDIATION-20261201 (Option A). LOCAL AND DOCKER ONLY until a separate GO.
-- Before: the SELECT policies of four Sales tables accepted ANY holder of the Training "schedules" module grant
-- (20261121120000_sales_crm_module_rls_hardening), so a Training Operations Editor (schedules=edit, no Sales grant)
-- could read whole rows of sales_quotations (customer contact, address, totals, terms), sales_opportunities (contact
-- person/e-mail/phone, estimated value), sales_quotation_items (price lines) and sales_activity (Sales timeline notes)
-- directly through the API. The only Training need was the Won-opportunity handover banner and timeline link
-- (schedules/new/page.tsx: opportunity_no, quotation_no; schedules/actions.ts: lead_metadata_id).
-- After:
--  * 'schedules' is removed from exactly those four SELECT policies; every other module in each list is unchanged, so
--    Sales, Finance (invoices), Companies and Marketing Contacts readers keep exactly their previous access.
--  * public.training_handoff_refs(opportunity, quotation) returns ONLY opportunity_no, quotation_no, is_won and
--    lead_metadata_id, for a caller who may create schedules (app.can_module('schedules','edit')), and only for a
--    Won, non-cancelled opportunity; quotation_no only when that quotation belongs to that opportunity. No contact
--    data, no values, no other Sales record. Unauthorised callers are refused (42501); unknown, non-Won or cancelled
--    opportunities return no row (no existence oracle). EXECUTE: authenticated only (not PUBLIC, not anon).
--  * The Training handover timeline write (sales_activity INSERT, type training_handoff_created) is NOT changed: it
--    is governed by sales_activity_insert -> app.can_insert_sales_activity (SECURITY DEFINER), which never needed
--    SELECT access.
-- Requires 20261201110000 (app.can_module) and 20261121120000 (the four policies, pinned below).

do $t1c_requires$
begin
  if to_regprocedure('app.can_module(text,text)') is null or to_regprocedure('app.has_any_module_access(text[],text)') is null
     or to_regprocedure('app.has_min_role(public.user_role)') is null then
    raise exception 't1c_precondition_failed: app.can_module / app.has_any_module_access / app.has_min_role missing - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('public.training_handoff_refs(uuid,uuid)') is not null then
    raise exception 't1c_precondition_failed: public.training_handoff_refs already exists - nothing changed' using errcode = 'P0001';
  end if;
end;
$t1c_requires$;

set local lock_timeout = '5s';

-- Pre-state pin: the four policies must be exactly the reviewed Production/Staging definitions (md5 of pg_policies.qual).
do $t1c_pre$
declare r record; p record;
begin
  for r in select * from (values
      ($q$sales_quotations$q$, $q$sales_quotations_select$q$, $q$19dd3ba8cad964a910bd17621e2d6add$q$),
      ($q$sales_opportunities$q$, $q$sales_opportunities_select$q$, $q$2a32c56f96bc5e9da8d4184bd964bda8$q$),
      ($q$sales_quotation_items$q$, $q$sales_quotation_items_select$q$, $q$19dd3ba8cad964a910bd17621e2d6add$q$),
      ($q$sales_activity$q$, $q$sales_activity_select$q$, $q$3d7a97c0c4831486875febac222bfd21$q$)
    ) as t(tbl, pol, md5) loop
    select * into p from pg_policies where schemaname = 'public' and tablename = r.tbl and policyname = r.pol;
    if p.policyname is null or p.cmd <> 'SELECT' or p.permissive <> 'PERMISSIVE' or p.roles::text <> '{authenticated}'
       or p.with_check is not null or md5(p.qual) is distinct from r.md5 then
      raise exception 't1c_precondition_failed: %.% is not the reviewed pre-state - nothing changed', r.tbl, r.pol using errcode = 'P0001';
    end if;
  end loop;
end;
$t1c_pre$;

alter policy sales_quotations_select on public.sales_quotations using (
  app.has_min_role('editor'::public.user_role) and (select app.has_any_module_access(array['sales', 'sales_leads',
    'sales_opportunities', 'sales_quotations', 'sales_tasks', 'sales_followups', 'sales_reports', 'invoices'], 'view')));

alter policy sales_opportunities_select on public.sales_opportunities using (
  app.has_min_role('editor'::public.user_role) and (select app.has_any_module_access(array['sales', 'sales_leads',
    'sales_opportunities', 'sales_quotations', 'sales_tasks', 'sales_followups', 'sales_reports', 'companies', 'invoices'], 'view')));

alter policy sales_quotation_items_select on public.sales_quotation_items using (
  app.has_min_role('editor'::public.user_role) and (select app.has_any_module_access(array['sales', 'sales_leads',
    'sales_opportunities', 'sales_quotations', 'sales_tasks', 'sales_followups', 'sales_reports', 'invoices'], 'view')));

alter policy sales_activity_select on public.sales_activity using (
  app.has_min_role('editor'::public.user_role) and (select app.has_any_module_access(array['sales', 'sales_leads',
    'sales_opportunities', 'sales_quotations', 'sales_tasks', 'sales_followups', 'sales_reports', 'companies', 'invoices',
    'marketing_contacts'], 'view')));

create function public.training_handoff_refs(p_opportunity_id uuid, p_quotation_id uuid default null)
returns table (opportunity_no text, quotation_no text, is_won boolean, lead_metadata_id uuid)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  -- Same right as creating a schedule (schedules/new and createSchedule): active, catalog-active module, Admin or
  -- Custom-access Editor with Schedules Edit. Sales-only, Finance-only and staff without Schedules Edit are refused.
  if not coalesce(app.can_module('schedules', 'edit'), false) then
    raise exception using errcode = '42501', message = 'not_authorized';
  end if;
  if p_opportunity_id is null then
    return;
  end if;
  return query
    select o.opportunity_no::text,
           (select q.quotation_no::text from public.sales_quotations q
             where p_quotation_id is not null and q.id = p_quotation_id and q.opportunity_id = o.id),
           (o.stage = 'won'),
           o.lead_metadata_id
      from public.sales_opportunities o
     where o.id = p_opportunity_id
       and o.stage = 'won'
       and o.cancelled_at is null;
end;
$function$;

revoke all on function public.training_handoff_refs(uuid, uuid) from public;
revoke all on function public.training_handoff_refs(uuid, uuid) from anon;
grant execute on function public.training_handoff_refs(uuid, uuid) to authenticated;

comment on function public.training_handoff_refs(uuid, uuid) is
  'T1-c (G6-F1): Training handover reference lookup. Returns only opportunity_no, quotation_no, is_won, lead_metadata_id for a Won, non-cancelled opportunity; caller needs Schedules Edit (app.can_module). Replaces direct Sales table reads by Training pages.';

-- Postcondition: no Sales SELECT policy still admits the schedules module; the RPC is SECURITY DEFINER with a fixed
-- search_path and is executable by authenticated only.
do $t1c_post$
declare r record;
begin
  for r in select * from (values
      ($q$sales_quotations_select$q$, $q$35cc5e53d7fe5dce31ec767449f47847$q$),
      ($q$sales_opportunities_select$q$, $q$214116377737c5bb4b5a0f545be854fb$q$),
      ($q$sales_quotation_items_select$q$, $q$35cc5e53d7fe5dce31ec767449f47847$q$),
      ($q$sales_activity_select$q$, $q$b093936d71ece3ffcadea53c37f49cda$q$)
    ) as t(pol, md5) loop
    if (select md5(qual) from pg_policies where schemaname = 'public' and policyname = r.pol) is distinct from r.md5 then
      raise exception 't1c_postcondition_failed: % is not the reviewed post-state', r.pol using errcode = 'P0001';
    end if;
  end loop;
  if exists (select 1 from pg_policies where schemaname = 'public'
              and policyname in ('sales_quotations_select', 'sales_opportunities_select', 'sales_quotation_items_select', 'sales_activity_select')
              and (qual like '%''schedules''%' or cmd <> 'SELECT' or roles::text <> '{authenticated}' or with_check is not null))
     or (select count(*) from pg_policies where schemaname = 'public'
              and policyname in ('sales_quotations_select', 'sales_opportunities_select', 'sales_quotation_items_select', 'sales_activity_select')) <> 4 then
    raise exception 't1c_postcondition_failed: Sales SELECT policies' using errcode = 'P0001';
  end if;
  if not (select p.prosecdef and p.proconfig = array['search_path=public, pg_temp'] from pg_proc p
           where p.oid = 'public.training_handoff_refs(uuid,uuid)'::regprocedure)
     or has_function_privilege('anon', 'public.training_handoff_refs(uuid,uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.training_handoff_refs(uuid,uuid)', 'execute')
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.training_handoff_refs(uuid,uuid)'::regprocedure and a.grantee = 0) then
    raise exception 't1c_postcondition_failed: training_handoff_refs security' using errcode = 'P0001';
  end if;
end;
$t1c_post$;
