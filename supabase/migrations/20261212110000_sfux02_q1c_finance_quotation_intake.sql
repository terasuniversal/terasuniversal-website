-- SF-UX02 Q1 M-Q1c (Q1 L-1 v1.1 83fbfdc1 §4.1(2); C530-1, R532-1, R532-2, N534-1/2; readiness v1.1 6e589aab §3, §11
-- QC-2, QC-5). Additive: three functions, no table, policy or existing function changes.
--   app.normalize_company_name(text): company-name key for duplicate detection. IMMUTABLE, not SECURITY DEFINER, no
--     EXECUTE for any client role (only the intake below calls it).
--   public.is_quotable_opportunity(uuid): boolean only. The same eligibility as list_quotable_opportunities (Q0a) and
--     the same gate (sales_quotations edit). Used by the quotation pages for users who cannot read the opportunity row,
--     so an archived or test opportunity cannot be quoted (and so re-opened) through a hand-typed URL (QC-2).
--   public.create_finance_quotation_intake(...): new customer -> internal lead (intake_channel 'finance_intake') ->
--     opportunity -> draft quotation, in one transaction, for a holder of sales_quotations edit. The caller never
--     names a lead, opportunity, owner, stage, source or test flag; it can only create a new lead for itself.
-- Error contract (N534-2): the gate raises 42501 'forbidden' first; only genuine input errors become
-- P0001 'invalid_input:<field>'; a 42501 from any step is never caught or translated. Duplicate open opportunity:
-- P0001 'open_opportunity_exists' with the opportunity number only in DETAIL.
-- Rollback: docs/security/crm-rbac/20261212110000_sfux02_q1c_finance_quotation_intake.rollback.sql

set local lock_timeout = '5s';

do $q1c_pre$
declare
  v_lead_md5 text;
begin
  if to_regprocedure('public.convert_lead_to_opportunity_core(uuid,text,date,numeric)') is null
     or (select coalesce(p.proacl::text, '') from pg_proc p
         where p.oid = to_regprocedure('public.convert_lead_to_opportunity_core(uuid,text,date,numeric)')) <> '{postgres=X/postgres}' then
    raise exception 'q1c_precondition_failed: M-Q1b core missing or granted to a client role - nothing changed' using errcode = 'P0001';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public'
                 and table_name = 'sales_internal_lead_sources' and column_name = 'intake_channel') then
    raise exception 'q1c_precondition_failed: M-Q1a intake_channel missing - nothing changed' using errcode = 'P0001';
  end if;
  -- C530-1 / T-18: the exact 9-argument lead core must exist.
  if to_regprocedure('public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)') is null then
    raise exception 'q1c_precondition_failed: create_internal_sales_lead_unguarded(9 args) missing - nothing changed' using errcode = 'P0001';
  end if;
  -- QC-5: exactly two accepted pins for the frozen lead core (C522-3, N643-1): cd779aa7 local/Staging (LF line endings),
  -- 5d7138b9 Production (the same body with CRLF line endings, F-Q0A-1). Anything else is an unreviewed body.
  v_lead_md5 := md5(pg_get_functiondef('public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)'::regprocedure));
  if v_lead_md5 not in ('cd779aa7e31bbf78352d0454aa84e4b1', '5d7138b9b5200873f62559ed81fd7e1d') then
    raise exception 'q1c_precondition_failed: create_internal_sales_lead_unguarded is not a reviewed body (md5 %) - nothing changed', v_lead_md5 using errcode = 'P0001';
  end if;
  if to_regprocedure('public.create_quotation_with_items(uuid,jsonb,jsonb,uuid)') is null
     or to_regprocedure('app.quotation_reserve_request(uuid,uuid,text,text)') is null
     or to_regprocedure('public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)') is null
     or to_regprocedure('app.can_module(text,text)') is null then
    raise exception 'q1c_precondition_failed: quotation/audit/permission helpers missing - nothing changed' using errcode = 'P0001';
  end if;
  -- One signature per name, so PostgREST never has to choose between overloads.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where (n.nspname = 'public' and p.proname = 'create_finance_quotation_intake'
                    and pg_get_function_identity_arguments(p.oid) <> 'p_customer jsonb, p_title text, p_header jsonb, p_items jsonb, p_request_id uuid, p_override_reason text')
                or (n.nspname = 'public' and p.proname = 'is_quotable_opportunity'
                    and pg_get_function_identity_arguments(p.oid) <> 'p_opportunity_id uuid')
                or (n.nspname = 'app' and p.proname = 'normalize_company_name'
                    and pg_get_function_identity_arguments(p.oid) <> 'p_name text')) then
    raise exception 'q1c_precondition_failed: unexpected overload present - nothing changed' using errcode = 'P0001';
  end if;
end;
$q1c_pre$;

-- Lower case; dots and apostrophes are dropped ("A.B.C" = "ABC"); every other run of non-alphanumeric characters becomes
-- one space; trimmed; then trailing legal-form words are removed ("ABC Sdn. Bhd." = "abc sdn bhd" = "ABC"). NULL when
-- nothing is left.
create or replace function app.normalize_company_name(p_name text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(
           btrim(regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '[.''’]', '', 'g'), '[^[:alnum:]]+', ' ', 'g')),
           '(\s(sdn bhd|sdnbhd|bhd|berhad|plt|enterprise))+$', '')), '');
$$;

create or replace function public.is_quotable_opportunity(p_opportunity_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.can_module('sales_quotations', 'edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_opportunity_id is null then
    raise exception 'invalid_input:opportunity' using errcode = 'P0001';
  end if;
  -- Same predicate as list_quotable_opportunities (20261211090000): open stages only, never a test chain.
  return exists (
    select 1 from public.sales_opportunities o
    where o.id = p_opportunity_id
      and o.stage not in ('won', 'lost', 'cancelled', 'archived')
      and o.is_test = false);
end;
$$;

create or replace function public.create_finance_quotation_intake(
  p_customer jsonb, p_title text, p_header jsonb, p_items jsonb, p_request_id uuid, p_override_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '15s'
as $$
declare
  -- Advisory-lock namespace for Finance intake duplicate detection (any fixed value; used nowhere else).
  c_lock_ns constant integer := 712001;
  -- Quotation header keys the caller may send. The customer fields are set here from p_customer, and nothing that names
  -- a lead, opportunity or owner is accepted (T-14).
  c_header_allowed constant text[] := array['valid_until', 'currency', 'discount', 'sst_applicable', 'sst_rate', 'terms',
    'notes', 'training_service_address'];
  v_actor uuid := auth.uid();
  v_company_id uuid;
  v_company_name text;
  v_contact text;
  v_email_in text;
  v_phone_in text;
  v_email text;
  v_phone text;
  v_billing text;
  v_title text;
  v_override text;
  v_norm text;
  v_course text;
  v_fp text;
  v_replay uuid;
  v_match_no text;
  v_lead uuid;
  v_source uuid;
  v_opp uuid;
  v_qt uuid;
  v_n integer;
  v_header jsonb;
begin
  -- 1. Gate first (N534-2). can_module already requires an active editor (or admin) with the module at edit level.
  if v_actor is null or not app.can_module('sales_quotations', 'edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'unsupported_isolation_level' using errcode = 'P0001';
  end if;

  -- 2. Input contract (R532-1, C513-3, C530-1), all before any lock or write.
  if p_request_id is null then
    raise exception 'invalid_input:request' using errcode = 'P0001';
  end if;
  if p_customer is null or jsonb_typeof(p_customer) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_customer) as k
                where k not in ('company_id', 'company_name', 'contact_name', 'email', 'phone', 'billing_address'))
     or exists (select 1 from jsonb_each(p_customer) as e where jsonb_typeof(e.value) not in ('string', 'null')) then
    raise exception 'invalid_input:customer' using errcode = 'P0001';
  end if;
  if p_header is not null and (jsonb_typeof(p_header) <> 'object'
       or exists (select 1 from jsonb_object_keys(p_header) as k where k <> all (c_header_allowed))) then
    raise exception 'invalid_input:header' using errcode = 'P0001';
  end if;

  -- Company: exactly one of an existing company id or a new company name.
  if nullif(btrim(p_customer ->> 'company_id'), '') is not null then
    if (p_customer ->> 'company_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'invalid_input:customer' using errcode = 'P0001';
    end if;
    v_company_id := (p_customer ->> 'company_id')::uuid;
  end if;
  v_company_name := nullif(btrim(p_customer ->> 'company_name'), '');
  if (v_company_id is null) = (v_company_name is null) then
    raise exception 'invalid_input:customer' using errcode = 'P0001';
  end if;

  -- Contact name: not empty after trimming any whitespace (N534-1); the lead table allows 1..120 characters.
  v_contact := regexp_replace(coalesce(p_customer ->> 'contact_name', ''), '^\s+|\s+$', '', 'g');
  if v_contact = '' or char_length(v_contact) > 120 then
    raise exception 'invalid_input:customer' using errcode = 'P0001';
  end if;

  -- Contact method and e-mail: exactly the lead core's rules and expressions (20260911090000, N534-1), so the core
  -- cannot reject what passes here.
  v_email_in := p_customer ->> 'email';
  v_phone_in := p_customer ->> 'phone';
  if nullif(trim(coalesce(v_email_in, '')), '') is null
     and nullif(trim(coalesce(v_phone_in, '')), '') is null then
    raise exception 'invalid_input:customer' using errcode = 'P0001';
  end if;
  v_email := nullif(lower(trim(coalesce(v_email_in, ''))), '');
  v_phone := nullif(trim(coalesce(v_phone_in, '')), '');
  if v_email is not null and v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'invalid_input:customer' using errcode = 'P0001';
  end if;
  -- Column limits of the lead and quotation tables, so a long value is an input error, not a constraint failure.
  if (v_email is not null and char_length(v_email) not between 3 and 254)
     or (v_phone is not null and char_length(v_phone) > 40)
     or (v_company_name is not null and char_length(v_company_name) > 160) then
    raise exception 'invalid_input:customer' using errcode = 'P0001';
  end if;
  v_billing := nullif(btrim(p_customer ->> 'billing_address'), '');
  if v_billing is not null and char_length(v_billing) > 1000 then
    raise exception 'invalid_input:customer' using errcode = 'P0001';
  end if;

  if v_company_id is not null then
    select c.company_name into v_company_name
    from public.companies c where c.id = v_company_id and c.deleted_at is null;
    if not found then
      raise exception 'invalid_input:company' using errcode = 'P0001';
    end if;
    v_company_name := nullif(btrim(v_company_name), '');
  end if;
  v_norm := app.normalize_company_name(v_company_name);
  if v_company_id is null and v_norm is null then
    raise exception 'invalid_input:customer' using errcode = 'P0001';
  end if;

  v_title := btrim(coalesce(p_title, ''));
  if v_title = '' or char_length(v_title) > 200 then
    raise exception 'invalid_input:title' using errcode = 'P0001';
  end if;
  if p_override_reason is not null then
    v_override := btrim(p_override_reason);
    if char_length(v_override) not between 10 and 500 then
      raise exception 'invalid_input:override_reason' using errcode = 'P0001';
    end if;
  end if;

  -- 3. Idempotency: the request key is reserved with a fingerprint of this intake ('finance_intake|' keeps it apart
  -- from any create_quotation_with_items fingerprint). A replay returns the same quotation without a second lead.
  v_fp := encode(sha256(convert_to('finance_intake|' || jsonb_build_object(
            'customer', p_customer, 'title', v_title, 'header', coalesce(p_header, '{}'::jsonb),
            'items', coalesce(p_items, 'null'::jsonb), 'override', v_override)::text, 'UTF8')), 'hex');
  v_replay := app.quotation_reserve_request(v_actor, p_request_id, 'create', v_fp);
  if v_replay is not null then
    return jsonb_build_object('quotation_id', v_replay,
      'opportunity_id', (select q.opportunity_id from public.sales_quotations q where q.id = v_replay));
  end if;

  -- 4. Duplicate detection under two advisory locks taken in a fixed order (company id, then name).
  if v_company_id is not null then
    perform pg_advisory_xact_lock(c_lock_ns, hashtext('company:' || v_company_id::text));
  end if;
  if v_norm is not null then
    perform pg_advisory_xact_lock(c_lock_ns, hashtext('name:' || v_norm));
  end if;
  select o.opportunity_no into v_match_no
  from public.sales_opportunities o
  where o.stage not in ('won', 'lost', 'cancelled', 'archived')
    and o.is_test = false
    and ((v_company_id is not null and o.company_id = v_company_id)
         or (v_norm is not null and app.normalize_company_name(o.company_name) = v_norm))
  order by o.created_at desc, o.id
  limit 1;
  if v_match_no is not null and v_override is null then
    raise exception 'open_opportunity_exists' using errcode = 'P0001', detail = v_match_no;
  end if;

  -- 5. Lead: the frozen core, exact 9-argument call (C530-1); attribution arguments always NULL. Its editor gate runs
  -- for this caller; a 42501 from it propagates unchanged. Only its two input errors are mapped (R532-1).
  select nullif(left(btrim(i.value ->> 'course_name_snapshot'), 160), '') into v_course
  from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) with ordinality as i(value, n)
  where jsonb_typeof(i.value) = 'object' and nullif(btrim(i.value ->> 'course_name_snapshot'), '') is not null
  order by i.n
  limit 1;
  begin
    v_lead := public.create_internal_sales_lead_unguarded(v_contact, v_email_in, v_phone_in, v_company_name, v_course, null,
                                                          NULL::text, NULL::uuid, NULL::text);
  exception when sqlstate 'P0001' then
    if sqlerrm in ('contact_method_required', 'invalid_email') then
      raise exception 'invalid_input:customer' using errcode = 'P0001';
    end if;
    raise;
  end;

  select m.source_id into v_source
  from public.sales_lead_metadata m where m.id = v_lead and m.lead_source = 'internal';
  update public.sales_internal_lead_sources set intake_channel = 'finance_intake' where id = v_source;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception 'intake_channel_not_set' using errcode = 'P0001';
  end if;

  -- 6. Opportunity: the private core, only ever for the lead created above in this transaction (C522-1).
  v_opp := public.convert_lead_to_opportunity_core(v_lead, v_title, null, null);
  if v_company_id is not null then
    update public.sales_opportunities set company_id = v_company_id, updated_at = clock_timestamp() where id = v_opp;
  end if;

  -- 7. Quotation: the governed RPC (its own gate, validation, idempotency and audit). The customer on the quotation is
  -- the customer entered here; registration number and, when not entered, billing address fall back to the company.
  v_header := coalesce(p_header, '{}'::jsonb)
              || jsonb_build_object('customer_company_name', v_company_name, 'customer_contact_name', v_contact,
                                    'customer_email', v_email, 'customer_phone', v_phone)
              || case when v_billing is not null then jsonb_build_object('billing_address', v_billing) else '{}'::jsonb end;
  v_qt := public.create_quotation_with_items(v_opp, v_header, p_items, md5('finance_intake:' || p_request_id::text)::uuid);

  update public.sales_quotation_requests set quotation_id = v_qt
  where created_by = v_actor and request_id = p_request_id;
  update public.sales_opportunities
  set estimated_value = (select q.total from public.sales_quotations q where q.id = v_qt), updated_at = clock_timestamp()
  where id = v_opp;

  -- 8. Audit (no contact data). A duplicate override is recorded on the new chain with its reason (an existing
  -- activity type, so no schema change) and flagged in the audit event.
  if v_match_no is not null then
    insert into public.sales_activity (lead_metadata_id, opportunity_id, type, note, actor_id, metadata)
    values (v_lead, v_opp, 'note_added',
            'Finance intake duplicate override (open ' || v_match_no || '): ' || v_override, v_actor,
            jsonb_build_object('kind', 'finance_intake_duplicate_override', 'matched_opportunity_no', v_match_no));
  end if;
  perform public.log_event_as_service(
    v_actor, (select p.email from public.profiles p where p.id = v_actor), 'create'::public.audit_action,
    'sales_opportunities', v_opp::text, 'Finance quotation intake',
    jsonb_build_object('event', 'finance_quotation_intake', 'quotation_id', v_qt, 'opportunity_id', v_opp,
                       'lead_metadata_id', v_lead, 'override', v_match_no is not null));

  return jsonb_build_object('quotation_id', v_qt, 'opportunity_id', v_opp);
end;
$$;

alter function app.normalize_company_name(text) owner to postgres;
alter function public.is_quotable_opportunity(uuid) owner to postgres;
alter function public.create_finance_quotation_intake(jsonb, text, jsonb, jsonb, uuid, text) owner to postgres;

revoke all on function app.normalize_company_name(text) from public, anon, authenticated, service_role;
revoke all on function public.is_quotable_opportunity(uuid) from public, anon, authenticated, service_role;
revoke all on function public.create_finance_quotation_intake(jsonb, text, jsonb, jsonb, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.is_quotable_opportunity(uuid) to authenticated;
grant execute on function public.create_finance_quotation_intake(jsonb, text, jsonb, jsonb, uuid, text) to authenticated;

do $q1c_post$
begin
  if not (select p.provolatile = 'i' and not p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres'
                 and coalesce(p.proacl::text, '') = '{postgres=X/postgres}'
          from pg_proc p where p.oid = to_regprocedure('app.normalize_company_name(text)')) then
    raise exception 'q1c_postcondition_failed: normalize_company_name immutable/invoker/owner/ACL' using errcode = 'P0001';
  end if;
  if not (select p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres' and p.proconfig[1] = 'search_path=""'
                 and coalesce(p.proacl::text, '') = '{postgres=X/postgres,authenticated=X/postgres}'
          from pg_proc p where p.oid = to_regprocedure('public.is_quotable_opportunity(uuid)'))
     or not (select p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres' and p.proconfig[1] = 'search_path=""'
                    and coalesce(p.proacl::text, '') = '{postgres=X/postgres,authenticated=X/postgres}'
             from pg_proc p where p.oid = to_regprocedure('public.create_finance_quotation_intake(jsonb,text,jsonb,jsonb,uuid,text)')) then
    raise exception 'q1c_postcondition_failed: definer/owner/search_path/ACL' using errcode = 'P0001';
  end if;
  -- T-15: the core has exactly two callers.
  if (select array_agg(p.proname::text order by p.proname::text) from pg_proc p
      where p.prosrc like '%convert_lead_to_opportunity_core(%'
        and p.oid <> to_regprocedure('public.convert_lead_to_opportunity_core(uuid,text,date,numeric)'))
     is distinct from array['convert_lead_to_opportunity_unguarded', 'create_finance_quotation_intake'] then
    raise exception 'q1c_postcondition_failed: unexpected caller of convert_lead_to_opportunity_core' using errcode = 'P0001';
  end if;
  -- T-18 / C530-1.
  if to_regprocedure('public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)') is null then
    raise exception 'q1c_postcondition_failed: lead core signature' using errcode = 'P0001';
  end if;
  if (select coalesce(p.proacl::text, '') from pg_proc p
      where p.oid = to_regprocedure('public.convert_lead_to_opportunity_core(uuid,text,date,numeric)')) <> '{postgres=X/postgres}' then
    raise exception 'q1c_postcondition_failed: core ACL' using errcode = 'P0001';
  end if;
end;
$q1c_post$;
