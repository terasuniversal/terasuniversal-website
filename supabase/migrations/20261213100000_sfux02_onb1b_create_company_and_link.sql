-- SF-UX02 ONB-1 M-ONB1b: public.create_company_and_link_opportunity(uuid, jsonb), which creates a company and links it
-- to an opportunity in ONE transaction, so a failed link can never leave an orphan company. Approval: OWNER
-- GO-ONB1-LOCAL (as-received e174f63a) - LOCAL FILE ONLY until a separate GO-GIT / GO-Staging / GO-Prod.
-- Design: ONB-1 plan v1 68cce9ff + v1.1 26cc449c (Website ACK, notes N-a..N-d); Owner O-1/O-2/O-3/O-5 1f8534a3,
-- O-4 (registration-number unique index) deferred 32010c3f.
-- Authorisation (O-5 / R-1): mirrors the live companies INSERT policy exactly - app.is_admin() AND
--   public.has_module_access_level('companies','edit') (pin 591e7620) - plus app.can_module('sales_opportunities','edit')
--   for the link, plus app.is_active(). No widening: a Custom-access editor with companies:edit is refused here exactly as
--   the direct INSERT refuses it (T13). Copied predicate (N-c): CHANGE BOTH TOGETHER with companies_admin_insert.
-- Duplicates (O-2 / R-2): reuses app.normalize_company_name (q1c, pin e606d223) - no second normaliser. Hard reject:
--   onb1_duplicate_name / onb1_duplicate_regno, DETAIL = the existing company id, nothing written.
--   registration_no is compared as lower(btrim(...)); stricter than a lower(registration_no) index would be (N-b). No
--   unique index exists on Production (CAT-READ i4); adding one is the deferred O-4 item, with its own GO.
-- Lock order (N-a): advisory 'name:'||normalised name, then 'regno:'||normalised regno (both namespace 712001, shared
--   with q1c, which takes company -> name), then the opportunity SELECT ... FOR UPDATE, then the duplicate check and the
--   writes. This function never takes a 'company:' key, so there is no cycle with q1c or M-ONB1a.
-- Stages, relink and notices as M-ONB1a (O-1, O-3, R-6). Columns: the same whitelist as companies/actions.ts FIELDS;
--   any other key in p_company is ignored. Input is validated by companySchema (Zod) in the app first.
-- Preconditions (CAT-READ_v2 Prod pins, RESULT 9e3ffb7c): companies_admin_insert check md5 591e7620...; is_admin
--   05df3af7; has_module_access_level e8bfd6dc; can_module 50ea917f; normalize_company_name e606d223 (invoker, owner
--   postgres); guard 8e44cd61; sales_opportunities_update bdf40f1e; the function absent or already the reviewed
--   post-state. Anything else = STOP. Independent of M-ONB1a (no call between them).
-- Rollback: docs/security/crm-rbac/20261213100000_sfux02_onb1b_create_company_and_link.rollback.sql.

set local lock_timeout = '5s';

do $onb1b_pre$
declare v_n int;
begin
  select count(*) into v_n from pg_policies
   where schemaname = 'public' and tablename = 'sales_opportunities' and cmd in ('UPDATE', 'ALL');
  if v_n <> 1 or (select md5(coalesce(qual, '')) || md5(coalesce(with_check, '')) from pg_policies
                  where schemaname = 'public' and tablename = 'sales_opportunities' and policyname = 'sales_opportunities_update')
                 is distinct from 'bdf40f1e9fef9aae4e769d43df2a1af5bdf40f1e9fef9aae4e769d43df2a1af5' then
    raise exception 'onb1b_precondition_failed: sales_opportunities_update is not the reviewed M-C0 state' using errcode = 'P0001';
  end if;
  if (select md5(coalesce(with_check, '')) from pg_policies
      where schemaname = 'public' and tablename = 'companies' and policyname = 'companies_admin_insert' and cmd = 'INSERT')
     is distinct from '591e7620755b7589e6e00d425387792a' then
    raise exception 'onb1b_precondition_failed: companies_admin_insert is not the reviewed state' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.is_admin()'::regprocedure)) <> '05df3af76a09da18292dde6a289eca14'
     or md5(pg_get_functiondef('public.has_module_access_level(text,text)'::regprocedure)) <> 'e8bfd6dc1056d5ef621f0e8f6b44df5c'
     or md5(pg_get_functiondef('app.can_module(text,text)'::regprocedure)) <> '50ea917fdb67c57330874adebe94af76'
     or md5(pg_get_functiondef('app.guard_sales_revenue_mutation()'::regprocedure)) <> '8e44cd61066cb9c2c45ec4820b732657' then
    raise exception 'onb1b_precondition_failed: an authorisation helper or the guard is not the reviewed state' using errcode = 'P0001';
  end if;
  if not coalesce((select md5(pg_get_functiondef(p.oid)) = 'e606d22333ea4c23030924e946839c49' and not p.prosecdef
                          and pg_get_userbyid(p.proowner) = 'postgres'
                   from pg_proc p where p.oid = to_regprocedure('app.normalize_company_name(text)')), false) then
    raise exception 'onb1b_precondition_failed: app.normalize_company_name (q1c) missing or not the reviewed state' using errcode = 'P0001';
  end if;
  if coalesce(md5(pg_get_functiondef(to_regprocedure('public.create_company_and_link_opportunity(uuid,jsonb)'))), 'absent')
     not in ('absent', '4b52326b05b1f8dc9db01a252563a021') then
    raise exception 'onb1b_precondition_failed: create_company_and_link_opportunity exists and is not the reviewed post-state' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'create_company_and_link_opportunity'
               and p.oid <> coalesce(to_regprocedure('public.create_company_and_link_opportunity(uuid,jsonb)'), 0::oid)) then
    raise exception 'onb1b_precondition_failed: unexpected overload of create_company_and_link_opportunity' using errcode = 'P0001';
  end if;
end
$onb1b_pre$;

create or replace function public.create_company_and_link_opportunity(p_opportunity_id uuid, p_company jsonb)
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
  v_name text;
  v_norm text;
  v_regno text;
  v_regno_key text;
  v_opp record;
  v_existing uuid;
  v_company_id uuid;
  v_n int;
begin
  -- Mirrors companies_admin_insert (is_admin AND companies:edit) plus opportunities edit for the link. CHANGE BOTH TOGETHER.
  if v_actor is null
     or not coalesce(app.is_active(), false)
     or not coalesce(app.is_admin(), false)
     or not coalesce(public.has_module_access_level('companies', 'edit'), false)
     or not coalesce(app.can_module('sales_opportunities', 'edit'), false) then
    raise exception 'onb1_forbidden' using errcode = '42501';
  end if;
  if p_opportunity_id is null or p_company is null or jsonb_typeof(p_company) <> 'object' then
    raise exception 'onb1_invalid_input' using errcode = 'P0001';
  end if;
  v_name := nullif(btrim(p_company ->> 'company_name'), '');
  v_norm := app.normalize_company_name(v_name);
  if v_name is null or v_norm is null then
    raise exception 'onb1_invalid_input' using errcode = 'P0001';
  end if;
  v_regno := nullif(btrim(p_company ->> 'registration_no'), '');
  v_regno_key := lower(v_regno);

  -- N-a: advisory locks first (name, then regno), then the opportunity row, then the duplicate check.
  perform pg_advisory_xact_lock(c_lock_ns, hashtext('name:' || v_norm));
  if v_regno_key is not null then
    perform pg_advisory_xact_lock(c_lock_ns, hashtext('regno:' || v_regno_key));
  end if;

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
  if v_opp.company_id is not null then
    raise exception 'onb1_already_linked' using errcode = 'P0001';
  end if;

  select c.id into v_existing from public.companies c
  where c.deleted_at is null and app.normalize_company_name(c.company_name) = v_norm
  order by c.created_at, c.id limit 1;
  if v_existing is not null then
    raise exception 'onb1_duplicate_name' using errcode = 'P0001', detail = v_existing::text;
  end if;
  if v_regno_key is not null then
    select c.id into v_existing from public.companies c
    where c.deleted_at is null and lower(btrim(c.registration_no)) = v_regno_key
    order by c.created_at, c.id limit 1;
    if v_existing is not null then
      raise exception 'onb1_duplicate_regno' using errcode = 'P0001', detail = v_existing::text;
    end if;
  end if;

  insert into public.companies (company_name, registration_no, industry, company_type, address, postcode, city, state,
                                country, phone, email, website, person_in_charge, pic_position, pic_phone, pic_email,
                                billing_address, status, remarks)
  select v_name, v_regno, r.industry, r.company_type, r.address, r.postcode, r.city, r.state,
         coalesce(r.country, 'Malaysia'), r.phone, r.email, r.website, r.person_in_charge, r.pic_position, r.pic_phone,
         r.pic_email, r.billing_address, coalesce(r.status, 'active'::public.company_status), r.remarks
  from jsonb_populate_record(null::public.companies,
         (select coalesce(jsonb_object_agg(k, case when jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '' then 'null'::jsonb else v end), '{}'::jsonb)
          from jsonb_each(p_company) as e(k, v)
          where k in ('industry', 'company_type', 'address', 'postcode', 'city', 'state', 'country', 'phone', 'email',
                      'website', 'person_in_charge', 'pic_position', 'pic_phone', 'pic_email', 'billing_address',
                      'status', 'remarks'))) as r
  returning id into v_company_id;

  update public.sales_opportunities o
     set company_id = v_company_id, updated_at = now()
   where o.id = p_opportunity_id and o.company_id is null;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    -- Raising rolls back the company insert too: no orphan.
    raise exception 'onb1_link_not_applied' using errcode = 'P0001';
  end if;

  if v_opp.lead_metadata_id is not null then
    insert into public.sales_activity (lead_metadata_id, opportunity_id, type, note, actor_id)
    values (v_opp.lead_metadata_id, p_opportunity_id, 'company_created', 'Company "' || v_name || '" created and linked', v_actor);
  end if;

  return jsonb_build_object('status', 'created_linked', 'opportunity_id', p_opportunity_id, 'company_id', v_company_id);
end;
$$;

alter function public.create_company_and_link_opportunity(uuid, jsonb) owner to postgres;
revoke all on function public.create_company_and_link_opportunity(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.create_company_and_link_opportunity(uuid, jsonb) to authenticated;

do $onb1b_post$
begin
  if not (select p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres' and p.proconfig = array['search_path=""']
                 and coalesce(p.proacl::text, '') = '{postgres=X/postgres,authenticated=X/postgres}'
          from pg_proc p where p.oid = to_regprocedure('public.create_company_and_link_opportunity(uuid,jsonb)')) then
    raise exception 'onb1b_postcondition_failed: definer/owner/search_path/ACL' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('public.create_company_and_link_opportunity(uuid,jsonb)'::regprocedure)) <> '4b52326b05b1f8dc9db01a252563a021' then
    raise exception 'onb1b_postcondition_failed: create_company_and_link_opportunity is not the reviewed post-state' using errcode = 'P0001';
  end if;
  if (select md5(coalesce(with_check, '')) from pg_policies
      where schemaname = 'public' and tablename = 'companies' and policyname = 'companies_admin_insert') <> '591e7620755b7589e6e00d425387792a' then
    raise exception 'onb1b_postcondition_failed: companies_admin_insert changed' using errcode = 'P0001';
  end if;
end
$onb1b_post$;
