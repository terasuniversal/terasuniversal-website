-- SF-UX02 ONB-1 M-ONB1a: public.link_opportunity_company(uuid, uuid), a column-scoped path that links an existing
-- company to an opportunity. Approval: OWNER GO-ONB1-LOCAL (as-received e174f63a) - LOCAL FILE ONLY until a separate
-- GO-GIT / GO-Staging / GO-Prod. Design: ONB-1 plan v1 68cce9ff + v1.1 26cc449c (Website ACK, notes N-a..N-d);
-- Owner decisions O-1/O-2/O-3/O-5 1f8534a3, O-4 deferred 32010c3f.
-- Defect (BL-ONB-1): sales_opportunities_update (M-C0) excludes stage won/cancelled, so the Client Onboarding panel's
-- direct UPDATE of company_id on a Won opportunity is filtered to zero rows. The won RLS is NOT relaxed here.
-- What this adds: one SECURITY DEFINER function that sets company_id and updated_at only, nothing else.
--   Authorisation (O-5 / R-1): app.can_module('sales_opportunities','edit'), the same predicate the live UPDATE policy
--     uses for the stages it allows, plus app.is_editor(), the live companies_staff_read predicate (R-4: a caller can
--     only link a company it can see). Both read profiles role / is_active and the module grants. Fail -> 42501.
--   Stages (O-1 / R-5): new, qualified, quotation, negotiation, won. lost/archived -> onb1_opportunity_closed;
--     cancelled -> onb1_opportunity_cancelled.
--   Relink (O-3): out of scope. A different company already linked -> onb1_already_linked; the same company ->
--     status already_linked_same with no write and no activity row (R-6).
--   Lock order (N-a): advisory lock 'company:'||company_id in namespace 712001 (shared with q1c, which takes
--     company -> name), then the opportunity row SELECT ... FOR UPDATE, then the company check. This function holds only
--     the 'company:' key, so no cycle with q1c or with M-ONB1b (which holds only 'name:' / 'regno:' keys).
--   The guard trigger app.guard_sales_revenue_mutation (pin 8e44cd61) protects stage and won_at only; this function
--     changes neither and never sets app.sales_revenue_transition.
--   Copied predicate (N-c): app.is_editor() mirrors companies_staff_read (pin aa82bd4e). CHANGE BOTH TOGETHER.
-- Preconditions (CAT-READ_v2 Prod pins, RESULT 9e3ffb7c): sales_opportunities_update qual = check md5 bdf40f1e...,
--   exactly one UPDATE/ALL policy; guard 8e44cd61; can_module 50ea917f; is_editor 26c136a7; companies_staff_read
--   aa82bd4e; the function absent or already the reviewed post-state (re-run = no-op). Anything else = STOP.
-- Rollback: docs/security/crm-rbac/20261213090000_sfux02_onb1a_link_opportunity_company.rollback.sql.

set local lock_timeout = '5s';

do $onb1a_pre$
declare v_n int; v_q text; v_c text;
begin
  select count(*) into v_n from pg_policies
   where schemaname = 'public' and tablename = 'sales_opportunities' and cmd in ('UPDATE', 'ALL');
  select md5(coalesce(qual, '')), md5(coalesce(with_check, '')) into v_q, v_c from pg_policies
   where schemaname = 'public' and tablename = 'sales_opportunities' and policyname = 'sales_opportunities_update';
  if v_n <> 1 or v_q is distinct from 'bdf40f1e9fef9aae4e769d43df2a1af5' or v_c is distinct from 'bdf40f1e9fef9aae4e769d43df2a1af5' then
    raise exception 'onb1a_precondition_failed: sales_opportunities_update is not the reviewed M-C0 state' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.guard_sales_revenue_mutation()'::regprocedure)) <> '8e44cd61066cb9c2c45ec4820b732657' then
    raise exception 'onb1a_precondition_failed: guard_sales_revenue_mutation is not the reviewed c3b state' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.can_module(text,text)'::regprocedure)) <> '50ea917fdb67c57330874adebe94af76' then
    raise exception 'onb1a_precondition_failed: app.can_module is not the reviewed state' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.is_editor()'::regprocedure)) <> '26c136a7ff70197e2e8cc8505e765690' then
    raise exception 'onb1a_precondition_failed: app.is_editor is not the reviewed state' using errcode = 'P0001';
  end if;
  if (select md5(coalesce(qual, '')) from pg_policies
      where schemaname = 'public' and tablename = 'companies' and policyname = 'companies_staff_read') is distinct from 'aa82bd4e2529fbbb404b76318ac7352f' then
    raise exception 'onb1a_precondition_failed: companies_staff_read is not the reviewed state' using errcode = 'P0001';
  end if;
  if coalesce(md5(pg_get_functiondef(to_regprocedure('public.link_opportunity_company(uuid,uuid)'))), 'absent')
     not in ('absent', 'f028fd06e7b717877775137ceafb17dc') then
    raise exception 'onb1a_precondition_failed: link_opportunity_company exists and is not the reviewed post-state' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'link_opportunity_company'
               and p.oid <> coalesce(to_regprocedure('public.link_opportunity_company(uuid,uuid)'), 0::oid)) then
    raise exception 'onb1a_precondition_failed: unexpected overload of link_opportunity_company' using errcode = 'P0001';
  end if;
end
$onb1a_pre$;

create or replace function public.link_opportunity_company(p_opportunity_id uuid, p_company_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Advisory-lock namespace shared with q1c Finance intake (c_lock_ns there). Keep both in step.
  c_lock_ns constant integer := 712001;
  v_actor uuid := auth.uid();
  v_opp record;
  v_company record;
  v_n int;
begin
  if v_actor is null
     or not coalesce(app.can_module('sales_opportunities', 'edit'), false)
     or not coalesce(app.is_editor(), false) then
    raise exception 'onb1_forbidden' using errcode = '42501';
  end if;
  if p_opportunity_id is null or p_company_id is null then
    raise exception 'onb1_invalid_input' using errcode = 'P0001';
  end if;

  -- N-a: advisory lock first, then the opportunity row, then the company.
  perform pg_advisory_xact_lock(c_lock_ns, hashtext('company:' || p_company_id::text));

  select o.id, o.stage, o.company_id, o.lead_metadata_id into v_opp
  from public.sales_opportunities o
  where o.id = p_opportunity_id
  for update;
  if not found then
    raise exception 'onb1_opportunity_not_found' using errcode = 'P0001';
  end if;
  if v_opp.stage = 'cancelled' then
    raise exception 'onb1_opportunity_cancelled' using errcode = 'P0001';
  end if;
  if v_opp.stage not in ('new', 'qualified', 'quotation', 'negotiation', 'won') then
    raise exception 'onb1_opportunity_closed' using errcode = 'P0001';
  end if;

  -- R-4: live, and visible under companies_staff_read (app.is_editor(), checked above for the caller).
  select c.id, c.company_name into v_company
  from public.companies c
  where c.id = p_company_id and c.deleted_at is null;
  if not found then
    raise exception 'onb1_company_not_found' using errcode = 'P0001';
  end if;

  if v_opp.company_id is not null then
    if v_opp.company_id = p_company_id then
      return jsonb_build_object('status', 'already_linked_same', 'opportunity_id', p_opportunity_id, 'company_id', p_company_id);
    end if;
    raise exception 'onb1_already_linked' using errcode = 'P0001';
  end if;

  update public.sales_opportunities o
     set company_id = p_company_id, updated_at = now()
   where o.id = p_opportunity_id and o.company_id is null;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception 'onb1_link_not_applied' using errcode = 'P0001';
  end if;

  if v_opp.lead_metadata_id is not null then
    insert into public.sales_activity (lead_metadata_id, opportunity_id, type, note, actor_id)
    values (v_opp.lead_metadata_id, p_opportunity_id, 'company_linked', 'Linked to company ' || v_company.company_name, v_actor);
  end if;

  return jsonb_build_object('status', 'linked', 'opportunity_id', p_opportunity_id, 'company_id', p_company_id);
end;
$$;

alter function public.link_opportunity_company(uuid, uuid) owner to postgres;
revoke all on function public.link_opportunity_company(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.link_opportunity_company(uuid, uuid) to authenticated;

do $onb1a_post$
begin
  if not (select p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres' and p.proconfig = array['search_path=""']
                 and coalesce(p.proacl::text, '') = '{postgres=X/postgres,authenticated=X/postgres}'
          from pg_proc p where p.oid = to_regprocedure('public.link_opportunity_company(uuid,uuid)')) then
    raise exception 'onb1a_postcondition_failed: definer/owner/search_path/ACL' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('public.link_opportunity_company(uuid,uuid)'::regprocedure)) <> 'f028fd06e7b717877775137ceafb17dc' then
    raise exception 'onb1a_postcondition_failed: link_opportunity_company is not the reviewed post-state' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'sales_opportunities' and cmd in ('UPDATE', 'ALL')) <> 1
     or (select md5(coalesce(qual, '')) from pg_policies where schemaname = 'public' and tablename = 'sales_opportunities'
           and policyname = 'sales_opportunities_update') <> 'bdf40f1e9fef9aae4e769d43df2a1af5' then
    raise exception 'onb1a_postcondition_failed: won RLS changed' using errcode = 'P0001';
  end if;
end
$onb1a_post$;
