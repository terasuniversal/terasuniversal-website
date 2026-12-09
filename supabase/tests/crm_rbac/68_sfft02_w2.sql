-- SF-FT02 W2 database checks (OWNER-CRM-W2-LOCAL-20261203, OWNER-CRM-W2-D10-20261203). Local Docker fixture only,
-- synthetic data. Runs after 10_seed .. 60_t1 (and 65_sfft02_b1, whose helpers it does not need). stg.w2 = 'post' asserts
-- the migrated state (20261203100000 .. 20261203130000); anything else asserts the unchanged pre-state, where every
-- W2 defect is reproduced (the checks are written so that the pre-state FAILS the post expectations and vice versa).
-- Output: one 'CHECK PASS <label>' or 'CHECK FAIL <label> (detail)' notice per assertion; 'MATRIX|...' rows for the
-- nine-persona authorisation matrix. Details carry error codes and counts only (no personal data).
\set ON_ERROR_STOP on

create or replace function rbac_test.w2_check(p_label text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
begin
  raise notice '%', case when coalesce(p_ok, false) then 'CHECK PASS ' else 'CHECK FAIL ' end || p_label
    || case when coalesce(p_detail, '') <> '' then ' (' || p_detail || ')' else '' end;
end $$;

-- Runs p_sql as persona p_code through the API role, in a subtransaction that is KEPT on success.
-- Returns 'ok' or 'err:<sqlstate>:<message>'.
create or replace function rbac_test.w2_as(p_code text, p_sql text) returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform rbac_test.claims(p_code);
    execute format('set local role %I', case p_code when 'AN' then 'anon' when 'SR' then 'service_role' else 'authenticated' end);
    execute p_sql;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
    return 'ok';
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
    return 'err:' || v_state || ':' || left(v_msg, 80);
  end;
end $$;

-- Runs p_sql as postgres (maintenance / bulk path), kept on success. Same result shape.
create or replace function rbac_test.w2_pg(p_sql text) returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    execute p_sql;
    return 'ok';
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    return 'err:' || v_state || ':' || left(v_msg, 80);
  end;
end $$;

create or replace function rbac_test.w2_expect(p_label text, p_result text, p_pattern text) returns void language sql as $$
  select rbac_test.w2_check(p_label, p_result like p_pattern, p_result);
$$;

-- Two extra personas for the nine-persona matrix (design section 9).
insert into rbac_test.persona values
 ('AD', 'aaaaaaaa-0000-4000-8000-000000000068', 'admin',  true, false, '{}', 'Admin, access control off'),
 ('FA', 'aaaaaaaa-0000-4000-8000-000000000069', 'editor', true, true,  '{"invoices":"admin","hrdf_claims":"edit","sales_quotations":"view","sales_reports":"view"}', 'Finance editor, invoices=admin');
insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@rbac.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'RBAC ' || code)
from rbac_test.persona where code in ('AD', 'FA');
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = x.active, access_control_enabled = x.acl
from rbac_test.persona x where x.uid = p.id and x.code in ('AD', 'FA');
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from rbac_test.persona x, jsonb_each(x.modules) m where x.code in ('AD', 'FA');

-- Fixture: a quotation of p_amount in p_status on a new opportunity, created by Super Admin (identified maintenance
-- actor, so the FH transition audit has an actor). p_valid_until is set while the quotation is still a draft.
create or replace function rbac_test.w2_quote(p_status text, p_amount numeric default 100, p_valid_until date default null) returns uuid language plpgsql as $$
declare v_opp uuid; v_q uuid; v_tag text := left(replace(gen_random_uuid()::text, '-', ''), 10);
begin
  perform rbac_test.claims('SA');
  v_opp := public.convert_lead_to_opportunity(
    public.create_internal_sales_lead('W2 ' || v_tag, 'w2' || v_tag || '@rbac.invalid', null, 'W2 Co ' || v_tag, 'WAH', null, null, null, null),
    'W2 Opp ' || v_tag, current_date + 30, p_amount);
  insert into public.sales_quotations (opportunity_id, customer_company_name, status, created_by, subtotal, total, valid_until)
    values (v_opp, 'W2 Co', 'draft', 'aaaaaaaa-0000-4000-8000-000000000001', p_amount, p_amount, p_valid_until) returning id into v_q;
  insert into public.sales_quotation_items (quotation_id, description, quantity, unit, unit_price) values (v_q, 'W2 line', 1, 'pax', p_amount);
  if p_status <> 'draft' then
    update public.sales_quotations set status = 'sent', sent_at = now() where id = v_q;
  end if;
  if p_status in ('accepted', 'cancelled') then
    perform public.accept_quotation(v_q);
  end if;
  if p_status = 'rejected' then
    update public.sales_quotations set status = 'rejected', rejected_at = now(), rejection_reason = 'W2 fixture' where id = v_q;
  elsif p_status = 'expired' then
    -- No workflow writes expired (FH R3 refuses sent -> expired); legacy rows exist, so the fixture writes it around the
    -- triggers as postgres.
    set local session_replication_role = replica;
    update public.sales_quotations set status = 'expired' where id = v_q;
    set local session_replication_role = origin;
  elsif p_status = 'cancelled' then
    -- the governed reversal path (postgres + app.sales_revenue_transition = reverse), as the revenue guard requires
    perform set_config('app.sales_revenue_transition', 'reverse', true);
    update public.sales_quotations set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'W2 fixture' where id = v_q;
    perform set_config('app.sales_revenue_transition', '', true);
  elsif p_status = 'superseded' then
    update public.sales_quotations set status = 'superseded', superseded_at = now() where id = v_q;
  end if;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
  return v_q;
end $$;

-- Fixture: an invoice (draft or issued, unpaid) from a new accepted quotation, created by Super Admin.
create or replace function rbac_test.w2_invoice(p_issued boolean) returns uuid language plpgsql as $$
declare v_q uuid; v_inv uuid;
begin
  v_q := rbac_test.w2_quote('accepted', 500);
  perform rbac_test.claims('SA');
  v_inv := public.create_invoice_from_quotation(v_q);
  if p_issued then perform public.issue_invoice(v_inv); end if;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
  return v_inv;
end $$;

create or replace function rbac_test.w2_items_json(p_amount numeric default 100) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('description', 'W2 RPC line', 'quantity', 1, 'unit', 'pax', 'unit_price', p_amount));
$$;

create or replace function rbac_test.w2_status(p_q uuid) returns text language sql as $$ select status from public.sales_quotations where id = p_q $$;
create or replace function rbac_test.w2_items(p_q uuid) returns bigint language sql as $$ select count(*) from public.sales_quotation_items where quotation_id = p_q $$;
create or replace function rbac_test.w2_audit(p_entity text, p_id uuid) returns bigint language sql as $$
  select count(*) from public.audit_logs where entity_type = p_entity and entity_id = p_id::text $$;

do $w2$
declare
  v_post boolean := current_setting('stg.w2', true) = 'post';
  v_r text; v_q uuid; v_q2 uuid; v_d uuid; v_d2 uuid; v_s uuid; v_n bigint; v_n2 bigint; v_id uuid; v_id2 uuid; v_req uuid;
  v_st text; v_today date := (now() at time zone 'Asia/Kuala_Lumpur')::date; v_tz text; v_inv uuid; v_lead uuid;
  v_o1 uuid; v_o2 uuid; v_qa uuid; v_qb uuid; v_ua timestamptz; v_ub timestamptz; v_ta numeric; v_tb numeric; v_cnt record;
  v_status text; v_a bigint; v_b bigint; v_c bigint; v_l bigint;
begin
  raise notice 'W2 stage: %', case when v_post then 'post' else 'pre' end;

  ---------------------------------------------------------------------------------------------------------------
  -- 1. Catalog: objects, ACL (R1-3), triggers.
  perform rbac_test.w2_check('CAT W2-M1 objects present', v_post = (to_regprocedure('public.mark_quotation_sent(uuid)') is not null
    and exists (select 1 from pg_trigger where tgname = 'trg_guard_quotation_lifecycle')
    and exists (select 1 from pg_trigger where tgname = 'trg_guard_quotation_item_draft_only')));
  if v_post then
    perform rbac_test.w2_check('CAT RPC ACL F/T/F (anon/authenticated/service_role)', not exists (
      select 1 from unnest(array['public.create_quotation_with_items(uuid,jsonb,jsonb,uuid)', 'public.replace_quotation_draft(uuid,jsonb,jsonb,timestamptz)',
        'public.create_quotation_revision(uuid,uuid)', 'public.mark_quotation_sent(uuid)']) s
      where has_function_privilege('anon', s::regprocedure, 'EXECUTE') or not has_function_privilege('authenticated', s::regprocedure, 'EXECUTE')
         or has_function_privilege('service_role', s::regprocedure, 'EXECUTE')));
    perform rbac_test.w2_check('CAT helpers and trigger functions F/F/F', not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'app' and (p.proname like 'quotation\_%' or p.proname in ('guard_quotation_item_draft_only', 'guard_quotation_lifecycle'))
        and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')
             or has_function_privilege('service_role', p.oid, 'EXECUTE'))));
    perform rbac_test.w2_check('CAT ledger: RLS on, no policy, no client privilege', (select relrowsecurity from pg_class where oid = 'public.sales_quotation_requests'::regclass)
      and not exists (select 1 from pg_policy where polrelid = 'public.sales_quotation_requests'::regclass)
      and not has_table_privilege('authenticated', 'public.sales_quotation_requests', 'SELECT,INSERT,UPDATE,DELETE')
      and not has_table_privilege('service_role', 'public.sales_quotation_requests', 'SELECT,INSERT,UPDATE,DELETE')
      and not has_table_privilege('anon', 'public.sales_quotation_requests', 'SELECT,INSERT,UPDATE,DELETE'));
    perform rbac_test.w2_check('CAT unguarded/wrappers ACL unchanged', not has_function_privilege('authenticated', 'public.accept_quotation_unguarded(uuid)', 'EXECUTE')
      and not has_function_privilege('authenticated', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.accept_quotation(uuid)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.cancel_invoice(uuid,text)', 'EXECUTE')
      and md5(pg_get_functiondef('public.cancel_invoice(uuid,text)'::regprocedure)) = '9d3ea5d5a9ba5f5ceb8a5f683aff5648'
      and md5(pg_get_functiondef('public.accept_quotation(uuid)'::regprocedure)) = '7df1e78fde398a8e01f61a88f842176d');
    v_q := rbac_test.w2_quote('draft');
    perform rbac_test.w2_expect('CAT service_role cannot call mark_quotation_sent (R1-3)', rbac_test.w2_as('SR', format('select public.mark_quotation_sent(%L)', v_q)), 'err:42501:%');
    perform rbac_test.w2_expect('CAT anon cannot call mark_quotation_sent', rbac_test.w2_as('AN', format('select public.mark_quotation_sent(%L)', v_q)), 'err:42501:%');
  end if;

  ---------------------------------------------------------------------------------------------------------------
  -- 2. Lifecycle: direct INSERT with sent / accepted status (API and maintenance paths).
  select id into v_o1 from rbac_test.ids where k = 'opp_open';
  v_r := rbac_test.w2_as('SS', format($s$insert into public.sales_quotations (opportunity_id, customer_company_name, status, subtotal, total, created_by) values (%L, 'W2', 'sent', 1, 1, 'aaaaaaaa-0000-4000-8000-000000000003')$s$, v_o1));
  perform rbac_test.w2_check('LC1 SS direct INSERT status=sent refused', case when v_post then v_r like 'err:42501:quotation_direct_write_forbidden%' else v_r like 'err:%' end, v_r);
  v_r := rbac_test.w2_as('SS', format($s$insert into public.sales_quotations (opportunity_id, customer_company_name, status, subtotal, total, created_by) values (%L, 'W2', 'accepted', 1, 1, 'aaaaaaaa-0000-4000-8000-000000000003')$s$, v_o1));
  perform rbac_test.w2_expect('LC2 SS direct INSERT status=accepted refused', v_r, 'err:%');
  v_r := rbac_test.w2_pg(format($s$insert into public.sales_quotations (opportunity_id, customer_company_name, status, subtotal, total, created_by) values (%L, 'W2', 'sent', 1, 1, 'aaaaaaaa-0000-4000-8000-000000000001')$s$, v_o1));
  perform rbac_test.w2_check('LC3 maintenance INSERT status=sent refused', case when v_post then v_r like 'err:P0001:quotation_must_start_as_draft%' else v_r like 'err:%' end, v_r);
  v_r := rbac_test.w2_pg(format($s$insert into public.sales_quotations (opportunity_id, customer_company_name, status, created_by) select %L, 'W2 bulk', s, 'aaaaaaaa-0000-4000-8000-000000000001' from unnest(array['draft','rejected']) s$s$, v_o1));
  perform rbac_test.w2_check('LC4 bulk INSERT containing a non-draft row refused as a whole', case when v_post then v_r like 'err:P0001:quotation_must_start_as_draft%' else v_r like 'err:%' end, v_r);
  v_r := rbac_test.w2_as('SS', format($s$insert into public.sales_quotations (opportunity_id, customer_company_name, status, created_by) values (%L, 'W2 ok', 'draft', 'aaaaaaaa-0000-4000-8000-000000000003')$s$, v_o1));
  -- FH R1 (Website section 91, matrix T02 delta): a direct client INSERT, even of a draft, is refused after W2.
  perform rbac_test.w2_check('LC5 SS direct INSERT draft: allowed before W2, refused after (FH R1)',
    case when v_post then v_r like 'err:42501:quotation_direct_write_forbidden%' else v_r = 'ok' end, v_r);

  -- 3. Lifecycle: no non-draft status may return to draft (O-W2-2).
  foreach v_st in array array['sent', 'rejected', 'expired', 'superseded', 'cancelled', 'accepted'] loop
    v_q := rbac_test.w2_quote(v_st);
    v_r := rbac_test.w2_as('SS', format($s$update public.sales_quotations set status = 'draft' where id = %L$s$, v_q));
    -- 'ok' means RLS hid the row from SS (0 rows updated); the invariant is that the status did not change.
    perform rbac_test.w2_check('LC6 SS ' || v_st || ' -> draft refused or invisible', rbac_test.w2_status(v_q) = v_st
      and (v_r = 'ok' or v_r like 'err:P0001:quotation_status_transition_forbidden%' or v_r like 'err:42501:quotation_direct_write_forbidden%'
           or (not v_post and v_r like 'err:%')), v_r || ' now ' || rbac_test.w2_status(v_q));
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set status = 'draft' where id = %L$s$, v_q));
    perform rbac_test.w2_check('LC7 maintenance ' || v_st || ' -> draft refused', rbac_test.w2_status(v_q) = v_st
      and v_r like 'err:P0001:quotation_status_transition_forbidden%', v_r);
  end loop;
  select count(*) into v_n from public.sales_quotations where status <> 'draft';
  v_r := rbac_test.w2_pg($s$update public.sales_quotations set status = 'draft' where status <> 'draft'$s$);
  select count(*) into v_n2 from public.sales_quotations where status <> 'draft';
  perform rbac_test.w2_check('LC8 bulk reversal to draft refused, nothing changed', v_r like 'err:P0001:quotation_status_transition_forbidden%' and v_n = v_n2, v_r || ' ' || v_n || '/' || v_n2);

  -- 4. Send validation cannot be bypassed by a direct status write (A-1 / D88-1).
  v_d := rbac_test.w2_quote('draft', 100);
  v_r := rbac_test.w2_as('SS', format($s$insert into public.sales_quotation_items (quotation_id, description, quantity, unit, unit_price) values (%L, 'extra', 1, 'pax', 50)$s$, v_d));
  perform rbac_test.w2_expect('LC9 SS adds an item to a draft (allowed)', v_r, 'ok');
  v_r := rbac_test.w2_as('SS', format($s$update public.sales_quotations set status = 'sent', sent_at = now() where id = %L$s$, v_d));
  perform rbac_test.w2_check('LC10 SS direct draft -> sent with item total 150 vs subtotal 100 refused (P7)', rbac_test.w2_status(v_d) = 'draft'
    and v_r like case when v_post then 'err:42501:quotation_direct_write_forbidden%' else 'err:P0001:quotation_items_total_mismatch%' end, v_r);
  if v_post then
    v_r := rbac_test.w2_as('SS', format('select public.mark_quotation_sent(%L)', v_d));
    perform rbac_test.w2_check('LC11 SS mark_quotation_sent on the mismatched draft refused (A-1)', rbac_test.w2_status(v_d) = 'draft'
      and v_r like 'err:P0001:quotation_items_total_mismatch%' and rbac_test.w2_audit('sales_quotations', v_d) = 0, v_r);
  end if;
  v_r := rbac_test.w2_as('SS', format($s$update public.sales_quotations set subtotal = 150, total = 150, status = 'sent', sent_at = now() where id = %L$s$, v_d));
  perform rbac_test.w2_check('LC12 SS direct draft -> sent with a consistent header: allowed before W2, refused after (FH R1)',
    case when v_post then v_r like 'err:42501:quotation_direct_write_forbidden%' and rbac_test.w2_status(v_d) = 'draft'
         else v_r = 'ok' and rbac_test.w2_status(v_d) = 'sent' end, v_r);
  v_d := rbac_test.w2_quote('draft', 100);
  perform rbac_test.claims('SA');
  v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set status = 'sent', sent_at = now() where id = %L$s$, v_d));
  perform rbac_test.w2_expect('LC13 maintenance (identified actor) draft -> sent of a consistent quotation allowed', v_r, 'ok');

  -- 5. Precision and rounding boundaries (line_total = round(quantity * unit_price - discount, 2), half away from zero).
  v_d := rbac_test.w2_quote('draft', 0.01);
  perform rbac_test.w2_pg(format($s$delete from public.sales_quotation_items where quotation_id = %L$s$, v_d));
  perform rbac_test.w2_pg(format($s$insert into public.sales_quotation_items (quotation_id, description, quantity, unit, unit_price, discount) values
    (%1$L, 'a', 3, 'pax', 33.33, 0), (%1$L, 'b', 0.5, 'pax', 0.03, 0), (%1$L, 'c', 1.5, 'pax', 0.01, 0.01)$s$, v_d));
  -- 99.99 + round(0.015, 2) = 0.02 + round(0.015 - 0.01, 2) = 0.01  =>  100.02
  select sum(line_total) into v_ta from public.sales_quotation_items where quotation_id = v_d;
  perform rbac_test.w2_check('PR1 generated line totals round half away from zero (sum 100.02)', v_ta = 100.02, v_ta::text);
  perform rbac_test.claims('SA');
  v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set subtotal = 100.01, total = 100.01, status = 'sent', sent_at = now() where id = %L$s$, v_d));
  perform rbac_test.w2_check('PR2 subtotal 0.01 below the item total refused at send', v_r like 'err:P0001:quotation_items_total_mismatch%', v_r);
  v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set subtotal = 100.03, total = 100.03, status = 'sent', sent_at = now() where id = %L$s$, v_d));
  perform rbac_test.w2_check('PR3 subtotal 0.01 above the item total refused at send', v_r like 'err:P0001:quotation_items_total_mismatch%', v_r);
  v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set subtotal = 100.02, total = 100.02, status = 'sent', sent_at = now() where id = %L$s$, v_d));
  perform rbac_test.w2_check('PR4 exact item total sends', v_r = 'ok' and rbac_test.w2_status(v_d) = 'sent', v_r);
  v_d := rbac_test.w2_quote('draft', 0);
  perform rbac_test.w2_pg(format($s$delete from public.sales_quotation_items where quotation_id = %L$s$, v_d));
  perform rbac_test.claims('SA');
  v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set status = 'sent', sent_at = now() where id = %L$s$, v_d));
  perform rbac_test.w2_check('PR5 empty draft with subtotal 0 sends (no new item-count policy)', v_r = 'ok', v_r);

  ---------------------------------------------------------------------------------------------------------------
  -- 6. Draft-only items (A5 / W2-OBS-1) for every non-draft status, API and maintenance paths.
  foreach v_st in array array['sent', 'accepted', 'rejected', 'expired', 'superseded', 'cancelled'] loop
    v_q := rbac_test.w2_quote(v_st, 200);
    v_n := rbac_test.w2_items(v_q); select sum(line_total) into v_ta from public.sales_quotation_items where quotation_id = v_q;
    v_r := rbac_test.w2_as('SS', format($s$insert into public.sales_quotation_items (quotation_id, description, quantity, unit, unit_price) values (%L, 'inject', 1, 'pax', 99999)$s$, v_q));
    perform rbac_test.w2_check('IT1 SS INSERT item on ' || v_st || ' refused', v_r like 'err:P0001:quotation_items_not_draft%', v_r);
    v_r := rbac_test.w2_as('SS', format($s$update public.sales_quotation_items set unit_price = 1 where quotation_id = %L$s$, v_q));
    perform rbac_test.w2_check('IT2 SS UPDATE item on ' || v_st || ' refused or invisible', v_r like 'err:P0001:quotation_items_not_draft%' or (v_st = 'accepted' and v_r = 'ok'), v_r);
    v_r := rbac_test.w2_as('SS', format($s$delete from public.sales_quotation_items where quotation_id = %L$s$, v_q));
    perform rbac_test.w2_check('IT3 SS DELETE item on ' || v_st || ' refused or invisible', v_r like 'err:P0001:quotation_items_not_draft%' or (v_st = 'accepted' and v_r = 'ok'), v_r);
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotation_items set unit_price = 1 where quotation_id = %L$s$, v_q));
    perform rbac_test.w2_check('IT4 maintenance UPDATE item on ' || v_st || ' refused', v_r like 'err:P0001:quotation_items_not_draft%', v_r);
    v_r := rbac_test.w2_pg(format($s$delete from public.sales_quotation_items where quotation_id = %L$s$, v_q));
    perform rbac_test.w2_check('IT5 maintenance DELETE item on ' || v_st || ' refused', v_r like 'err:P0001:quotation_items_not_draft%', v_r);
    select sum(line_total) into v_tb from public.sales_quotation_items where quotation_id = v_q;
    perform rbac_test.w2_check('IT6 items of ' || v_st || ' unchanged', rbac_test.w2_items(v_q) = v_n and v_ta = v_tb, v_n || '/' || rbac_test.w2_items(v_q));
  end loop;
  select count(*), sum(line_total) into v_n, v_ta from public.sales_quotation_items;
  v_r := rbac_test.w2_pg($s$update public.sales_quotation_items set description = description || ''$s$);
  perform rbac_test.w2_check('IT7 bulk UPDATE over all items refused (non-draft rows present)', v_r like 'err:P0001:quotation_items_not_draft%', v_r);
  v_r := rbac_test.w2_pg($s$delete from public.sales_quotation_items i using public.sales_quotations q where q.id = i.quotation_id and q.status = 'sent'$s$);
  select count(*), sum(line_total) into v_n2, v_tb from public.sales_quotation_items;
  perform rbac_test.w2_check('IT8 bulk DELETE of sent items refused; item table unchanged', v_r like 'err:P0001:quotation_items_not_draft%' and v_n = v_n2 and v_ta = v_tb, v_r);
  v_d := rbac_test.w2_quote('draft', 10);
  v_r := rbac_test.w2_as('SS', format($s$insert into public.sales_quotation_items (quotation_id, description, quantity, unit, unit_price) values (%L, 'ok', 1, 'pax', 5)$s$, v_d));
  perform rbac_test.w2_expect('IT9 SS INSERT item on draft allowed', v_r, 'ok');
  v_r := rbac_test.w2_as('SS', format($s$update public.sales_quotation_items set unit_price = 6 where quotation_id = %L and description = 'ok'$s$, v_d));
  perform rbac_test.w2_expect('IT10 SS UPDATE item on draft allowed', v_r, 'ok');
  v_r := rbac_test.w2_as('SS', format($s$delete from public.sales_quotation_items where quotation_id = %L and description = 'ok'$s$, v_d));
  perform rbac_test.w2_check('IT11 SS DELETE item on draft allowed', v_r = 'ok' and rbac_test.w2_items(v_d) = 1, v_r);
  v_r := rbac_test.w2_pg($s$insert into public.sales_quotation_items (quotation_id, description, quantity, unit, unit_price) values (gen_random_uuid(), 'orphan', 1, 'pax', 1)$s$);
  perform rbac_test.w2_check('IT12 INSERT item for a missing quotation refused', v_r like 'err:%', v_r);

  -- 7. quotation_id reassignment cannot move an item into or out of a non-draft quotation.
  v_d := rbac_test.w2_quote('draft', 10); v_d2 := rbac_test.w2_quote('draft', 20); v_s := rbac_test.w2_quote('sent', 30);
  v_r := rbac_test.w2_as('SS', format($s$update public.sales_quotation_items set quotation_id = %L where quotation_id = %L$s$, v_s, v_d));
  perform rbac_test.w2_check('MV1 move item draft -> sent refused', v_r like 'err:P0001:quotation_items_not_draft%' and rbac_test.w2_items(v_s) = 1, v_r);
  v_r := rbac_test.w2_as('SS', format($s$update public.sales_quotation_items set quotation_id = %L where quotation_id = %L$s$, v_d, v_s));
  perform rbac_test.w2_check('MV2 move item sent -> draft refused', v_r like 'err:P0001:quotation_items_not_draft%' and rbac_test.w2_items(v_s) = 1, v_r);
  v_r := rbac_test.w2_pg(format($s$update public.sales_quotation_items set quotation_id = %L where quotation_id = %L$s$, v_d, v_s));
  perform rbac_test.w2_check('MV3 maintenance move sent -> draft refused', v_r like 'err:P0001:quotation_items_not_draft%', v_r);
  v_r := rbac_test.w2_as('SS', format($s$update public.sales_quotation_items set quotation_id = %L where quotation_id = %L$s$, v_d2, v_d));
  perform rbac_test.w2_check('MV4 move item draft -> draft allowed', v_r = 'ok' and rbac_test.w2_items(v_d2) = 2, v_r);

  -- 8. Authorised deletion (R1-2, C10): a draft with items, and (maintenance) a sent quotation, delete with their items.
  v_d := rbac_test.w2_quote('draft', 10);
  v_r := rbac_test.w2_pg(format('delete from public.sales_quotations where id = %L', v_d));
  perform rbac_test.w2_check('DL1 delete draft quotation with items (cascade) allowed', v_r = 'ok' and rbac_test.w2_items(v_d) = 0, v_r);
  v_s := rbac_test.w2_quote('sent', 10);
  v_r := rbac_test.w2_pg(format('delete from public.sales_quotations where id = %L', v_s));
  perform rbac_test.w2_check('DL2 maintenance delete of a sent quotation with items allowed (parent gone)', v_r = 'ok' and rbac_test.w2_items(v_s) = 0, v_r);
  -- Production: authenticated has no DELETE privilege (42501). Staging: it has the privilege but no DELETE policy, so RLS
  -- deletes 0 rows ('ok'). The invariant on both lineages is that the quotation still exists.
  v_d := rbac_test.w2_quote('draft', 10);
  v_r := rbac_test.w2_as('SS', format('delete from public.sales_quotations where id = %L', v_d));
  perform rbac_test.w2_check('DL3 SS cannot delete quotations (unchanged by W2)', (v_r = 'ok' or v_r like 'err:42501:%')
    and rbac_test.w2_status(v_d) = 'draft' and rbac_test.w2_items(v_d) = 1, v_r);

  if not v_post then
    raise notice 'W2 stage pre: RPC, acceptance, audit and cancellation checks need W2 objects; skipped';
    return;
  end if;

  ---------------------------------------------------------------------------------------------------------------
  -- 9. RPCs: create / replace / send / revise, atomic, audited with the real actor (A2), idempotent.
  select id into v_o1 from rbac_test.ids where k = 'opp_open';
  v_req := gen_random_uuid();
  select count(*) into v_a from public.audit_logs;
  v_r := rbac_test.w2_as('SS', format($s$select set_config('w2.id', public.create_quotation_with_items(%L, '{"valid_until":"2099-12-31"}'::jsonb, %L::jsonb, %L)::text, true)$s$,
    v_o1, rbac_test.w2_items_json(120), v_req));
  v_id := nullif(current_setting('w2.id', true), '')::uuid;
  perform rbac_test.w2_check('RPC1 SS create_quotation_with_items', v_r = 'ok' and rbac_test.w2_status(v_id) = 'draft' and rbac_test.w2_items(v_id) = 1
    and (select subtotal from public.sales_quotations where id = v_id) = 120, v_r);
  perform rbac_test.w2_check('RPC2 create: exactly one audit row, actor SS, action create', (select count(*) from public.audit_logs) = v_a + 1
    and (select count(*) from public.audit_logs where entity_type = 'sales_quotations' and entity_id = v_id::text and action = 'create'
         and actor_id = 'aaaaaaaa-0000-4000-8000-000000000003' and metadata ? 'item_count' and not metadata ? 'customer_email'
         and (metadata ->> 'revision_no')::int = (select revision_no from public.sales_quotations where id = v_id)) = 1);
  perform rbac_test.w2_check('RPC3 create: ledger row published, activity row written',
    (select quotation_id from public.sales_quotation_requests where request_id = v_req) = v_id
    and (select count(*) from public.sales_activity where quotation_id = v_id and type = 'quotation_created') = 1);
  v_r := rbac_test.w2_as('SS', format($s$select set_config('w2.id2', public.create_quotation_with_items(%L, '{"valid_until":"2099-12-31"}'::jsonb, %L::jsonb, %L)::text, true)$s$,
    v_o1, rbac_test.w2_items_json(120), v_req));
  perform rbac_test.w2_check('RPC4 replay of the same request returns the same id, no second audit row',
    v_r = 'ok' and current_setting('w2.id2', true) = v_id::text and rbac_test.w2_audit('sales_quotations', v_id) = 1, v_r);
  v_r := rbac_test.w2_as('SS', format($s$select public.create_quotation_with_items(%L, '{}'::jsonb, %L::jsonb, %L)$s$, v_o1, rbac_test.w2_items_json(121), v_req));
  perform rbac_test.w2_expect('RPC5 same request id, different payload: idempotency_key_reused', v_r, 'err:P0001:idempotency_key_reused%');
  select count(*) into v_n from public.sales_quotations; select count(*) into v_a from public.audit_logs; select count(*) into v_l from public.sales_quotation_requests;
  v_r := rbac_test.w2_as('SS', format($s$select public.create_quotation_with_items(%L, '{}'::jsonb, '[{"description":"ok","quantity":1,"unit":"pax","unit_price":1},{"description":"bad","quantity":1,"unit":"pax","unit_price":1.005}]'::jsonb, %L)$s$, v_o1, gen_random_uuid()));
  perform rbac_test.w2_check('RPC6 invalid second item: nothing written (header, items, ledger, audit)', v_r like 'err:P0001:invalid_input:items[2].unit_price%'
    and (select count(*) from public.sales_quotations) = v_n and (select count(*) from public.audit_logs) = v_a
    and (select count(*) from public.sales_quotation_requests) = v_l, v_r);
  -- A7 / R1-2: an authorised delete of an RPC-created quotation is not blocked by its ledger row (ON DELETE CASCADE).
  -- Its timeline row (sales_activity, written by createQuotation before W2 too) keeps the pre-existing NO ACTION FK, so
  -- the only blocker is that baseline FK (DL4a); with the timeline row removed the delete succeeds and the ledger row
  -- goes with it (DL4b). W2 adds no new blocker.
  v_d := rbac_test.w2_quote('draft');
  v_req := gen_random_uuid();
  v_r := rbac_test.w2_as('SS', format($s$select set_config('w2.dl4', public.create_quotation_with_items(%L, '{}'::jsonb, %L::jsonb, %L)::text, true)$s$,
    (select opportunity_id from public.sales_quotations where id = v_d), rbac_test.w2_items_json(10), v_req));
  v_id2 := nullif(current_setting('w2.dl4', true), '')::uuid;
  begin
    delete from public.sales_quotations where id = v_id2;
    v_r := 'ok';
  exception when foreign_key_violation then
    get stacked diagnostics v_r = constraint_name;
  end;
  perform rbac_test.w2_check('DL4a only the baseline timeline FK blocks deleting an RPC-created draft, not the ledger', v_r = 'sales_activity_quotation_id_fkey'
    and rbac_test.w2_status(v_id2) = 'draft', v_r);
  v_r := rbac_test.w2_pg(format('delete from public.sales_activity where quotation_id = %L', v_id2));
  v_r := v_r || '/' || rbac_test.w2_pg(format('delete from public.sales_quotations where id = %L', v_id2));
  perform rbac_test.w2_check('DL4b with its timeline row removed the RPC-created draft deletes and its ledger row cascades (A7)', v_r = 'ok/ok'
    and rbac_test.w2_status(v_id2) is null and not exists (select 1 from public.sales_quotation_requests where request_id = v_req), v_r);
  -- replace
  v_ua := (select updated_at from public.sales_quotations where id = v_id);
  v_r := rbac_test.w2_as('SS', format($s$select public.replace_quotation_draft(%L, '{"discount":10}'::jsonb, %L::jsonb, %L)$s$, v_id,
    '[{"description":"a","quantity":2,"unit":"pax","unit_price":50},{"description":"b","quantity":1,"unit":"day","unit_price":25.5}]', v_ua));
  perform rbac_test.w2_check('RPC7 replace_quotation_draft: header recomputed from items', v_r = 'ok' and rbac_test.w2_items(v_id) = 2
    and (select subtotal = 125.5 and discount = 10 and total = 115.5 from public.sales_quotations where id = v_id)
    and rbac_test.w2_audit('sales_quotations', v_id) = 2, v_r);
  v_r := rbac_test.w2_as('SS', format($s$select public.replace_quotation_draft(%L, '{}'::jsonb, %L::jsonb, %L)$s$, v_id, rbac_test.w2_items_json(1), v_ua));
  perform rbac_test.w2_expect('RPC8 replace with a stale version: quotation_stale', v_r, 'err:P0001:quotation_stale%');
  -- send
  v_r := rbac_test.w2_as('SS', format('select public.mark_quotation_sent(%L)', v_id));
  perform rbac_test.w2_check('RPC9 mark_quotation_sent: sent, activity and audit rows (RPC row + FH transition row)', v_r = 'ok' and rbac_test.w2_status(v_id) = 'sent'
    and rbac_test.w2_audit('sales_quotations', v_id) = 4
    and (select count(*) from public.sales_activity where quotation_id = v_id and type = 'quotation_sent') = 1, v_r);
  v_r := rbac_test.w2_as('SS', format($s$select public.replace_quotation_draft(%L, '{}'::jsonb, %L::jsonb, now())$s$, v_id, rbac_test.w2_items_json(1)));
  perform rbac_test.w2_expect('RPC10 replace on a sent quotation: quotation_not_draft', v_r, 'err:P0001:quotation_not_draft%');
  -- revise
  v_req := gen_random_uuid();
  v_r := rbac_test.w2_as('SS', format($s$select set_config('w2.rev', public.create_quotation_revision(%L, %L)::text, true)$s$, v_id, v_req));
  v_id2 := nullif(current_setting('w2.rev', true), '')::uuid;
  perform rbac_test.w2_check('RPC11 create_quotation_revision: new draft, next revision of the same number, with copied items and totals, source superseded',
    v_r = 'ok' and rbac_test.w2_status(v_id2) = 'draft' and rbac_test.w2_status(v_id) = 'superseded'
    and (select q2.revision_no = q1.revision_no + 1 and q2.parent_quotation_id = v_id and q2.quotation_no = q1.quotation_no and q2.subtotal = 125.5
         from public.sales_quotations q1, public.sales_quotations q2 where q1.id = v_id and q2.id = v_id2)
    and rbac_test.w2_items(v_id2) = 2 and rbac_test.w2_audit('sales_quotations', v_id2) = 1,
    v_r || ' src=' || coalesce(rbac_test.w2_status(v_id), '-') || ' new=' || coalesce(rbac_test.w2_status(v_id2), '-')
    || ' rev=' || coalesce((select revision_no::text || '/' || coalesce(subtotal::text, '-') from public.sales_quotations where id = v_id2), '-')
    || ' items=' || rbac_test.w2_items(v_id2) || ' audit=' || rbac_test.w2_audit('sales_quotations', v_id2));
  v_r := rbac_test.w2_as('SS', format('select public.create_quotation_revision(%L, gen_random_uuid())', v_id));
  perform rbac_test.w2_expect('RPC12 revising a superseded quotation refused', v_r, 'err:P0001:invalid_transition%');
  v_r := rbac_test.w2_as('SS', format('select public.mark_quotation_sent(%L)', v_id2));
  perform rbac_test.w2_expect('RPC13 the revision can be sent', v_r, 'ok');

  -- 10. Audit failure rolls the whole RPC back (A2). A fixture trigger makes every quotation audit insert fail.
  -- The sent fixture of AU3 is built before the failing audit fixture: under FH its draft -> sent is audited too.
  v_s := rbac_test.w2_quote('sent', 10);
  create function rbac_test.w2_fail_audit() returns trigger language plpgsql as $f$
  begin
    if new.entity_type = 'sales_quotations' then raise exception 'w2_fixture_audit_failure'; end if;
    return new;
  end $f$;
  create trigger w2_fail_audit before insert on public.audit_logs for each row execute function rbac_test.w2_fail_audit();
  select count(*) into v_n from public.sales_quotations; select count(*) into v_n2 from public.sales_quotation_items;
  select count(*) into v_l from public.sales_quotation_requests; select count(*) into v_c from public.sales_activity;
  v_r := rbac_test.w2_as('SS', format($s$select public.create_quotation_with_items(%L, '{}'::jsonb, %L::jsonb, gen_random_uuid())$s$, v_o1, rbac_test.w2_items_json(10)));
  perform rbac_test.w2_check('AU1 create with failing audit: error, nothing written', v_r like 'err:%w2_fixture_audit_failure%'
    and (select count(*) from public.sales_quotations) = v_n and (select count(*) from public.sales_quotation_items) = v_n2
    and (select count(*) from public.sales_quotation_requests) = v_l and (select count(*) from public.sales_activity) = v_c, v_r);
  v_d := rbac_test.w2_quote('draft', 10);
  v_r := rbac_test.w2_as('SS', format('select public.mark_quotation_sent(%L)', v_d));
  perform rbac_test.w2_check('AU2 send with failing audit: still draft, no activity', v_r like 'err:%w2_fixture_audit_failure%' and rbac_test.w2_status(v_d) = 'draft'
    and (select count(*) from public.sales_activity where quotation_id = v_d) = 0, v_r);
  select count(*) into v_n from public.sales_quotations;
  v_r := rbac_test.w2_as('SS', format('select public.create_quotation_revision(%L, gen_random_uuid())', v_s));
  perform rbac_test.w2_check('AU3 revise with failing audit: source still sent, no revision row', v_r like 'err:%w2_fixture_audit_failure%'
    and rbac_test.w2_status(v_s) = 'sent' and (select count(*) from public.sales_quotations) = v_n, v_r);
  v_ua := (select updated_at from public.sales_quotations where id = v_d);
  v_r := rbac_test.w2_as('SS', format($s$select public.replace_quotation_draft(%L, '{}'::jsonb, %L::jsonb, %L)$s$, v_d, rbac_test.w2_items_json(77), v_ua));
  perform rbac_test.w2_check('AU4 replace with failing audit: draft unchanged', v_r like 'err:%w2_fixture_audit_failure%'
    and (select subtotal from public.sales_quotations where id = v_d) = 10 and (select updated_at from public.sales_quotations where id = v_d) = v_ua, v_r);
  drop trigger w2_fail_audit on public.audit_logs;
  drop function rbac_test.w2_fail_audit();

  ---------------------------------------------------------------------------------------------------------------
  -- 11. Acceptance integrity (W2-M2): status, expiry (MYT, under three session time zones), item total.
  foreach v_tz in array array['UTC', 'Pacific/Kiritimati', 'Etc/GMT+12'] loop
    perform set_config('timezone', v_tz, true);
    v_q := rbac_test.w2_quote('sent', 100, v_today - 1);
    v_r := rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_q));
    perform rbac_test.w2_check('AC1 [' || v_tz || '] valid_until = yesterday (MYT) refused: quotation_expired', v_r like 'err:P0001:quotation_expired%' and rbac_test.w2_status(v_q) = 'sent', v_r);
    v_q := rbac_test.w2_quote('sent', 100, v_today);
    v_r := rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_q));
    perform rbac_test.w2_check('AC2 [' || v_tz || '] valid_until = today (MYT) accepted', v_r = 'ok' and rbac_test.w2_status(v_q) = 'accepted', v_r);
    v_q := rbac_test.w2_quote('sent', 100, v_today + 1);
    v_r := rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_q));
    perform rbac_test.w2_check('AC3 [' || v_tz || '] valid_until = tomorrow (MYT) accepted', v_r = 'ok', v_r);
  end loop;
  perform set_config('timezone', 'UTC', true);
  perform rbac_test.w2_check('AC4 MYT boundary: 16:30Z is the next MYT day, 15:59Z the same day',
    ('2026-12-03 16:30:00+00'::timestamptz at time zone 'Asia/Kuala_Lumpur')::date = date '2026-12-04'
    and ('2026-12-03 15:59:00+00'::timestamptz at time zone 'Asia/Kuala_Lumpur')::date = date '2026-12-03');
  v_q := rbac_test.w2_quote('sent', 100);
  v_r := rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_q));
  perform rbac_test.w2_check('AC5 valid_until NULL accepted (unchanged)', v_r = 'ok', v_r);
  -- Item total mismatch on a sent quotation. Only reachable around the guards, so the fixture bypasses triggers as postgres.
  v_q := rbac_test.w2_quote('sent', 100);
  set local session_replication_role = replica;
  update public.sales_quotation_items set unit_price = 5000 where quotation_id = v_q;
  set local session_replication_role = origin;
  select count(*) into v_n from public.sales_activity;
  v_r := rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_q));
  perform rbac_test.w2_check('AC6 accept with item total 5000 vs subtotal 100 refused, nothing changed', v_r like 'err:P0001:quotation_items_total_mismatch%'
    and rbac_test.w2_status(v_q) = 'sent' and (select count(*) from public.sales_activity) = v_n
    and (select stage from public.sales_opportunities o join public.sales_quotations q on q.opportunity_id = o.id where q.id = v_q) <> 'won', v_r);
  -- LC-2: maintenance SQL with the governed acceptance marker (not the RPC) is refused on the same mismatch.
  perform rbac_test.claims('SA');
  perform set_config('app.sales_revenue_transition', 'accept', true);
  v_r := rbac_test.w2_pg(format('update public.sales_quotations set status = %L, accepted_at = now() where id = %L', 'accepted', v_q));
  perform set_config('app.sales_revenue_transition', '', true);
  perform rbac_test.w2_check('AC6b governed-marker acceptance with mismatched items refused (LC-2)', v_r like 'err:P0001:quotation_items_total_mismatch%'
    and rbac_test.w2_status(v_q) = 'sent', v_r);
  v_q := rbac_test.w2_quote('sent', 100);
  perform rbac_test.claims('SA');
  select count(*) into v_a from public.audit_logs;
  perform set_config('app.sales_revenue_transition', 'accept', true);
  v_r := rbac_test.w2_pg(format('update public.sales_quotations set status = %L, accepted_at = now() where id = %L', 'accepted', v_q));
  perform set_config('app.sales_revenue_transition', '', true);
  perform rbac_test.w2_check('AC6c governed-marker acceptance (identified actor) of a consistent quotation allowed, one FH audit row',
    v_r = 'ok' and rbac_test.w2_status(v_q) = 'accepted' and (select count(*) from public.audit_logs) = v_a + 1, v_r);
  -- FH R11: the same acceptance without an identified actor is refused (fail closed), nothing changes.
  v_q := rbac_test.w2_quote('sent', 100);
  select count(*) into v_a from public.audit_logs;
  perform set_config('app.sales_revenue_transition', 'accept', true);
  v_r := rbac_test.w2_pg(format('update public.sales_quotations set status = %L, accepted_at = now() where id = %L', 'accepted', v_q));
  perform set_config('app.sales_revenue_transition', '', true);
  perform rbac_test.w2_check('AC6d governed-marker acceptance without an actor refused (audit_actor_required), still sent, no audit',
    v_r like 'err:42501:audit_actor_required%' and rbac_test.w2_status(v_q) = 'sent' and (select count(*) from public.audit_logs) = v_a, v_r);
  -- Website D91 item 4: identified actor, no governed marker. The lifecycle guard passes and writes its audit row, then
  -- the revenue guard refuses; the statement rolls back with its audit row.
  perform rbac_test.claims('SA');
  v_r := rbac_test.w2_pg(format('update public.sales_quotations set status = %L, accepted_at = now() where id = %L', 'accepted', v_q));
  perform rbac_test.w2_check('AC6e acceptance with an actor but without the governed marker refused by the revenue guard, audit rows 0',
    v_r like 'err:P0001:quotation_acceptance_requires_governed_rpc%' and rbac_test.w2_status(v_q) = 'sent' and (select count(*) from public.audit_logs) = v_a, v_r);
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
  -- D-W2-11 A (FH): header subtotal and discount are no longer writable on a sent quotation (Q3), by any path.
  v_q := rbac_test.w2_quote('sent', 100);
  v_r := rbac_test.w2_as('SS', format('update public.sales_quotations set subtotal = subtotal + 100, discount = discount + 100 where id = %L', v_q));
  perform rbac_test.w2_check('AC7 (D-W2-11 A) SS shifts subtotal+discount on sent: refused (R1)', v_r like 'err:42501:quotation_direct_write_forbidden%', v_r);
  perform rbac_test.claims('SA');
  v_r := rbac_test.w2_pg(format('update public.sales_quotations set subtotal = subtotal + 100, discount = discount + 100 where id = %L', v_q));
  perform rbac_test.w2_check('AC8 (D-W2-11 A) maintenance shifts subtotal+discount on sent: refused (R8), header unchanged',
    v_r like 'err:P0001:quotation_header_immutable_after_draft%' and (select subtotal = 100 and discount = 0 from public.sales_quotations where id = v_q), v_r);
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
  v_q := rbac_test.w2_quote('draft', 100);
  v_r := rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_q));
  perform rbac_test.w2_expect('AC9 accept a draft refused (status)', v_r, 'err:P0001:invalid_transition%');

  -- 12. Invoice generation copies items that add up; the accepted quotation's items cannot change afterwards.
  v_inv := rbac_test.w2_invoice(false);
  select quotation_id into v_q from public.invoices where id = v_inv;
  perform rbac_test.w2_check('INV1 invoice items add up to the invoice subtotal and to the quotation',
    (select sum(line_total) from public.invoice_items where invoice_id = v_inv) = (select subtotal from public.invoices where id = v_inv)
    and (select subtotal from public.invoices where id = v_inv) = (select subtotal from public.sales_quotations where id = v_q));
  v_r := rbac_test.w2_as('SS', format($s$insert into public.sales_quotation_items (quotation_id, description, quantity, unit, unit_price) values (%L, 'late', 1, 'pax', 1)$s$, v_q));
  perform rbac_test.w2_expect('INV2 item added to the invoiced quotation refused', v_r, 'err:P0001:quotation_items_not_draft%');

  ---------------------------------------------------------------------------------------------------------------
  -- 13. O-SF-3 (W2-M3): the is_test cascade is audited with the real actor; children change is_test only.
  perform rbac_test.claims('SA');
  v_lead := public.create_internal_sales_lead('W2 cascade', 'w2cascade@rbac.invalid', null, 'W2 Cascade', 'WAH', null, null, null, null);
  v_o1 := public.convert_lead_to_opportunity(v_lead, 'W2 cascade 1', current_date + 30, 100);
  -- sales_opportunities.lead_metadata_id is UNIQUE: a lead has at most one opportunity, which here has two quotations.
  insert into public.sales_quotations (opportunity_id, customer_company_name, status, created_by, subtotal, total)
    values (v_o1, 'W2', 'draft', 'aaaaaaaa-0000-4000-8000-000000000001', 0, 0) returning id into v_qa;
  insert into public.sales_quotations (opportunity_id, customer_company_name, status, created_by, subtotal, total)
    values (v_o1, 'W2', 'draft', 'aaaaaaaa-0000-4000-8000-000000000001', 0, 0) returning id into v_qb;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
  select updated_at, total into v_ua, v_ta from public.sales_quotations where id = v_qa;
  select updated_at into v_ub from public.sales_opportunities where id = v_o1;
  v_r := rbac_test.w2_pg(format('update public.sales_lead_metadata set is_test = true where id = %L', v_lead));
  perform rbac_test.w2_check('IS1 cascade without an actor (maintenance SQL) refused (fail closed, 42501)', v_r like 'err:42501:%'
    and not (select is_test from public.sales_lead_metadata where id = v_lead) and not (select is_test from public.sales_opportunities where id = v_o1), v_r);
  select count(*) into v_a from public.audit_logs;
  v_r := rbac_test.w2_as('SA', format('select public.mark_lead_test(%L, true)', v_lead));
  perform rbac_test.w2_check('IS2 mark_lead_test cascades to the opportunity and its 2 quotations', v_r = 'ok'
    and (select bool_and(is_test) from public.sales_opportunities where lead_metadata_id = v_lead)
    and (select bool_and(is_test) from public.sales_quotations where id in (v_qa, v_qb)), v_r);
  perform rbac_test.w2_check('IS3 audit rows: B1 lead row + lead cascade (child_count 1) + opportunity cascade (child_count 2), actor SA',
    (select count(*) from public.audit_logs) = v_a + 3
    and (select count(*) from public.audit_logs where entity_type = 'sales_lead_metadata' and entity_id = v_lead::text and summary like 'is_test propagated%'
         and (metadata ->> 'child_count')::int = 1 and metadata ->> 'child_table' = 'sales_opportunities' and actor_id = 'aaaaaaaa-0000-4000-8000-000000000001') = 1
    and (select count(*) from public.audit_logs where entity_type = 'sales_opportunities' and entity_id = v_o1::text and metadata ->> 'child_table' = 'sales_quotations'
         and (metadata ->> 'child_count')::int = 2 and (metadata ->> 'is_test_new')::boolean and not (metadata ->> 'is_test_old')::boolean
         and actor_id = 'aaaaaaaa-0000-4000-8000-000000000001') = 1,
    ((select count(*) from public.audit_logs) - v_a)::text);
  perform rbac_test.w2_check('IS4 children: updated_at and amounts unchanged',
    (select updated_at = v_ua and total = v_ta from public.sales_quotations where id = v_qa)
    and (select updated_at from public.sales_opportunities where id = v_o1) = v_ub);
  select count(*) into v_a from public.audit_logs;
  v_r := rbac_test.w2_as('SA', format('select public.mark_lead_test(%L, true)', v_lead));
  perform rbac_test.w2_check('IS5 no change, no cascade audit (only the B1 row)', v_r = 'ok' and (select count(*) from public.audit_logs) = v_a + 1, v_r);
  perform rbac_test.claims('SA');
  v_lead := public.create_internal_sales_lead('W2 lonely', 'w2lonely@rbac.invalid', null, 'W2 Lonely', 'WAH', null, null, null, null);
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
  select count(*) into v_a from public.audit_logs;
  v_r := rbac_test.w2_pg(format('update public.sales_lead_metadata set is_test = true where id = %L', v_lead));
  perform rbac_test.w2_check('IS6 lead without opportunities: maintenance flip allowed, no cascade audit', v_r = 'ok' and (select count(*) from public.audit_logs) = v_a, v_r);

  ---------------------------------------------------------------------------------------------------------------
  -- 14. Invoice cancellation (W2-M4, R1-6) and eligibility preserved.
  v_inv := rbac_test.w2_invoice(true);
  perform set_config('app.invoice_trusted_write', 'on', true);
  update public.invoices set amount_paid = 1 where id = v_inv;
  perform set_config('app.invoice_trusted_write', '', true);
  v_r := rbac_test.w2_as('FS', format('select public.cancel_invoice(%L, null)', v_inv));
  perform rbac_test.w2_expect('CX1 FS issued with a payment: cannot_cancel_invoice_with_payments (eligibility first)', v_r, 'err:P0001:cannot_cancel_invoice_with_payments%');
  v_r := rbac_test.w2_as('FA', format('select public.cancel_invoice(%L, null)', v_inv));
  perform rbac_test.w2_expect('CX2 FA (admin) issued with a payment: still refused', v_r, 'err:P0001:cannot_cancel_invoice_with_payments%');
  v_inv := rbac_test.w2_invoice(true);
  insert into public.invoice_payments (id, invoice_id, payment_provider, amount, currency, status, provider_bill_code, payment_url, created_by)
    values (gen_random_uuid(), v_inv, 'toyyibpay', 500, 'MYR', 'pending', 'W2BILL', 'https://dev.toyyibpay.com/W2BILL', 'aaaaaaaa-0000-4000-8000-000000000001');
  v_r := rbac_test.w2_as('FA', format('select public.cancel_invoice(%L, null)', v_inv));
  perform rbac_test.w2_expect('CX3 FA with a pending ToyyibPay attempt: active_toyyibpay_attempt (unchanged)', v_r, 'err:P0001:active_toyyibpay_attempt%');
  v_inv := rbac_test.w2_invoice(true);
  -- SF-UX02 M-C2: a 10..500 reason is mandatory; CX1-CX3 keep null to prove the existing refusals still come first.
  v_r := rbac_test.w2_as('FA', format('select public.cancel_invoice(%L, %L)', v_inv, case when current_setting('stg.c2', true) = 'post' then 'W2 fixture cancel' end));
  perform rbac_test.w2_check('CX4 FA cancels an issued unpaid invoice; one audit row, actor FA', v_r = 'ok'
    and (select status from public.invoices where id = v_inv) = 'cancelled'
    and (select count(*) from public.audit_logs where entity_type = 'invoices' and entity_id = v_inv::text and actor_id = 'aaaaaaaa-0000-4000-8000-000000000069') = 1, v_r);
  v_r := rbac_test.w2_as('FS', format('select public.cancel_invoice(%L, null)', v_inv));
  perform rbac_test.w2_expect('CX5 already cancelled: already_cancelled (unchanged)', v_r, 'err:P0001:already_cancelled%');

  ---------------------------------------------------------------------------------------------------------------
  -- 16. Final hardening FH (OWNER-CRM-W2-FINAL-HARDENING-20261203, Website section 91): R0..R11 of
  --     app.guard_quotation_lifecycle, Q1..Q7 regression, timestamp spoofing, maintenance, audit, invoice integrity and
  --     the W1 application write sequence against the W2 database (D91-1 iii).
  declare
    v_from text; v_to text; v_set text; v_api text; v_x uuid; v_y uuid; v_opp uuid; v_k int;
    v_allowed text[] := array['draft>sent', 'sent>accepted', 'sent>rejected', 'sent>superseded', 'rejected>superseded',
                              'expired>superseded', 'accepted>cancelled']
                        -- SF-UX02 M-C1 (stg.c1 = 'post'): sent -> cancelled (void_quotation) joins the allowlist.
                        || case when current_setting('stg.c1', true) = 'post' then array['sent>cancelled'] else '{}'::text[] end;
    v_got text[] := '{}'; v_bad text[] := '{}';
    v_qn bigint; v_in bigint; v_an bigint; v_on text;
  begin
    perform rbac_test.w2_check('FH0 R0 guard is SECURITY INVOKER and its trigger is enabled',
      (select not prosecdef from pg_proc where oid = 'app.guard_quotation_lifecycle()'::regprocedure)
      and exists (select 1 from pg_trigger where tgname = 'trg_guard_quotation_lifecycle' and tgenabled = 'O'));

    -- FH1 (R3 / D-W2-12 A): every ordered pair of the 7 statuses, maintenance with an identified actor, the governed
    -- revenue markers and correctly set lifecycle fields. Exactly the allowlist may succeed.
    foreach v_from in array array['draft', 'sent', 'accepted', 'rejected', 'expired', 'superseded', 'cancelled'] loop
      foreach v_to in array array['draft', 'sent', 'accepted', 'rejected', 'expired', 'superseded', 'cancelled'] loop
        continue when v_from = v_to;
        v_x := rbac_test.w2_quote(v_from, 100);
        v_set := format('status = %L', v_to) || case v_to when 'sent' then ', sent_at = now()' when 'accepted' then ', accepted_at = now()'
          when 'rejected' then ', rejected_at = now(), rejection_reason = ''FH''' when 'superseded' then ', superseded_at = now()'
          when 'cancelled' then ', cancelled_at = now(), cancellation_reason = ''FH''' || case when current_setting('stg.c1', true) = 'post' then ', cancelled_by = ''aaaaaaaa-0000-4000-8000-000000000001''' else '' end else '' end;
        perform rbac_test.claims('SA');
        perform set_config('app.sales_revenue_transition', case v_to when 'accepted' then 'accept' when 'cancelled' then 'reverse' else '' end, true);
        v_r := rbac_test.w2_pg(format('update public.sales_quotations set %s where id = %L', v_set, v_x));
        perform set_config('app.sales_revenue_transition', '', true);
        if v_r = 'ok' then
          v_got := v_got || (v_from || '>' || v_to);
        elsif v_r not like 'err:P0001:quotation_status_transition_forbidden%' then
          v_bad := v_bad || (v_from || '>' || v_to || '=' || v_r);
        end if;
      end loop;
    end loop;
    perform rbac_test.w2_check('FH1 7x7 transition matrix: exactly the allowlisted pairs succeed (7; 8 with M-C1), the others are quotation_status_transition_forbidden',
      (select array_agg(x order by x) from unnest(v_got) x) = (select array_agg(x order by x) from unnest(v_allowed) x) and cardinality(v_bad) = 0,
      array_to_string(v_got, ',') || ' | ' || array_to_string(v_bad, ','));
    v_bad := '{}';

    -- FH-Q1 (D-W2-11 A): the B5 bypass is closed on every path; D91-3: a sent quotation past valid_until can still be
    -- rejected or revised, only acceptance is refused.
    v_x := rbac_test.w2_quote('sent', 100, v_today - 1);
    v_r := rbac_test.w2_as('SS', format('update public.sales_quotations set valid_until = %L where id = %L', v_today + 30, v_x));
    perform rbac_test.w2_check('FH-Q1a SS extends valid_until of an expired sent quotation: refused (R1)',
      v_r like 'err:42501:quotation_direct_write_forbidden%' and (select valid_until from public.sales_quotations where id = v_x) = v_today - 1, v_r);
    perform rbac_test.claims('SA');
    v_r := rbac_test.w2_pg(format('update public.sales_quotations set valid_until = %L where id = %L', v_today + 30, v_x));
    perform rbac_test.w2_check('FH-Q1b maintenance extends valid_until after draft: refused (R8)', v_r like 'err:P0001:quotation_header_immutable_after_draft%', v_r);
    v_r := rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_x));
    perform rbac_test.w2_check('FH-Q1c acceptance still refused: quotation_expired (B5 intact)', v_r like 'err:P0001:quotation_expired%' and rbac_test.w2_status(v_x) = 'sent', v_r);
    perform rbac_test.claims('SA');
    perform set_config('app.sales_revenue_transition', 'accept', true);
    v_r := rbac_test.w2_pg(format('update public.sales_quotations set status = %L, accepted_at = now() where id = %L', 'accepted', v_x));
    perform set_config('app.sales_revenue_transition', '', true);
    perform rbac_test.w2_check('FH-Q1d (R10) governed-marker maintenance acceptance of an expired quotation refused: quotation_expired',
      v_r like 'err:P0001:quotation_expired%' and rbac_test.w2_status(v_x) = 'sent', v_r);
    v_r := rbac_test.w2_as('SS', format('select public.reject_quotation(%L, %L)', v_x, 'FH past validity'));
    perform rbac_test.w2_check('FH-Q1e (D91-3) a sent quotation past valid_until can be rejected', v_r = 'ok' and rbac_test.w2_status(v_x) = 'rejected', v_r);
    v_x := rbac_test.w2_quote('sent', 100, v_today - 1);
    v_r := rbac_test.w2_as('SS', format('select public.create_quotation_revision(%L, gen_random_uuid())', v_x));
    perform rbac_test.w2_check('FH-Q1f (D91-3) a sent quotation past valid_until can be revised', v_r = 'ok' and rbac_test.w2_status(v_x) = 'superseded', v_r);

    -- FH-Q2 / R8 (D-W2-11 A, D89-2 A+): every commercial and document column is locked after draft, for every
    -- non-draft status, on the API path (R1) and the maintenance path (R8, or the older snapshot guards first).
    foreach v_from in array array['sent', 'accepted', 'rejected', 'expired', 'superseded', 'cancelled'] loop
      v_x := rbac_test.w2_quote(v_from, 100);
      foreach v_set in array array['valid_until = current_date + 365', 'currency = ''SGD''', 'subtotal = subtotal + 100, discount = discount + 100',
          'discount = discount + 1, total = total - 1', 'terms = ''FH terms''', 'notes = ''FH notes''', 'issue_date = issue_date - 1',
          'training_details = ''{"fh": 1}''::jsonb', 'sst_rate = 8', 'customer_email = ''fh@rbac.invalid''', 'billing_address = ''FH''',
          'tax_label_snapshot = ''FH'''] loop
        v_api := rbac_test.w2_as('SS', format('update public.sales_quotations set %s where id = %L', v_set, v_x));
        perform rbac_test.claims('SA');
        v_r := rbac_test.w2_pg(format('update public.sales_quotations set %s where id = %L', v_set, v_x));
        perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
        if not ((v_api like 'err:42501:quotation_direct_write_forbidden%' or v_api like 'err:P0001:%immutable%' or (v_from in ('accepted', 'cancelled') and v_api = 'ok'))
                and v_r like 'err:P0001:%immutable%') then
          v_bad := v_bad || (v_from || ':' || v_set || '=' || v_api || '/' || v_r);
        end if;
      end loop;
    end loop;
    perform rbac_test.w2_check('FH-Q2 12 commercial/document edits x 6 non-draft statuses: API refused by R1 or the earlier snapshot guard (or RLS-invisible on accepted/cancelled), maintenance refused',
      cardinality(v_bad) = 0, array_to_string(v_bad, ' ; '));
    v_bad := '{}';
    -- Visible proof that no locked value moved (RLS-invisible API writes change nothing).
    perform rbac_test.w2_check('FH-Q2b no non-draft fixture quotation carries an FH value',
      not exists (select 1 from public.sales_quotations where status <> 'draft' and (terms = 'FH terms' or notes = 'FH notes' or currency = 'SGD'
        or customer_email = 'fh@rbac.invalid' or billing_address = 'FH' or tax_label_snapshot = 'FH' or training_details ? 'fh')));

    -- FH-Q6 / R7 (D89-1 A): identity is immutable on every status, including draft.
    select id into v_opp from rbac_test.ids where k = 'opp_open';
    foreach v_from in array array['draft', 'sent', 'rejected'] loop
      v_x := rbac_test.w2_quote(v_from, 100);
      foreach v_set in array array[format('opportunity_id = %L', v_opp), 'quotation_no = quotation_no || ''-FH''', 'revision_no = revision_no + 7',
          format('parent_quotation_id = %L', v_x), 'created_by = ''aaaaaaaa-0000-4000-8000-000000000003''', 'created_at = created_at - interval ''1 day''',
          'id = gen_random_uuid()'] loop
        v_api := rbac_test.w2_as('SS', format('update public.sales_quotations set %s where id = %L', v_set, v_x));
        perform rbac_test.claims('SA');
        v_r := rbac_test.w2_pg(format('update public.sales_quotations set %s where id = %L', v_set, v_x));
        perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
        if not (v_api like 'err:42501:quotation_direct_write_forbidden%' and v_r like 'err:P0001:quotation_identity_immutable%') then
          v_bad := v_bad || (v_from || ':' || v_set || '=' || v_api || '/' || v_r);
        end if;
      end loop;
    end loop;
    perform rbac_test.w2_check('FH-Q6 7 identity columns x draft/sent/rejected: API refused (R1), maintenance quotation_identity_immutable (R7)',
      cardinality(v_bad) = 0, array_to_string(v_bad, ' ; '));
    v_bad := '{}';

    -- FH-Q7 (D-W2-12 A): no reopening of expired / rejected / superseded, with or without a new valid_until; API and
    -- maintenance.
    foreach v_from in array array['expired', 'rejected', 'superseded'] loop
      v_x := rbac_test.w2_quote(v_from, 100);
      v_api := rbac_test.w2_as('SS', format('update public.sales_quotations set status = %L, sent_at = now() where id = %L', 'sent', v_x));
      perform rbac_test.claims('SA');
      v_r := rbac_test.w2_pg(format('update public.sales_quotations set status = %L, sent_at = now() where id = %L', 'sent', v_x));
      v_set := rbac_test.w2_pg(format('update public.sales_quotations set status = %L, sent_at = now(), valid_until = current_date + 30 where id = %L', 'sent', v_x));
      perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
      v_y := v_x;
      v_api := v_api || '/' || rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_x));
      perform rbac_test.w2_check('FH-Q7 ' || v_from || ' -> sent refused (API, maintenance, maintenance + new valid_until) and still not acceptable',
        v_api like 'err:42501:quotation_direct_write_forbidden%/err:P0001:invalid_transition%'
        and v_r like 'err:P0001:quotation_status_transition_forbidden%' and v_set like 'err:P0001:quotation_status_transition_forbidden%'
        and rbac_test.w2_status(v_x) = v_from, v_api || ' | ' || v_r || ' | ' || v_set);
    end loop;

    -- FH-TS (R2, R4, R5, R6): lifecycle fields and timestamps cannot be spoofed by maintenance with an identified actor.
    perform rbac_test.claims('SA');
    v_x := rbac_test.w2_quote('draft', 100); perform rbac_test.claims('SA');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set status = 'sent', sent_at = now() - interval '1 day' where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS1 draft -> sent with a back-dated sent_at refused', v_r, 'err:P0001:quotation_timestamp_invalid%');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set status = 'sent', sent_at = clock_timestamp() + interval '1 day' where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS2 draft -> sent with a future sent_at refused', v_r, 'err:P0001:quotation_timestamp_invalid%');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set status = 'sent' where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS3 draft -> sent without sent_at refused', v_r, 'err:P0001:quotation_lifecycle_field_forbidden%');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set accepted_at = now() where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS4 accepted_at on a draft without the transition refused', v_r, 'err:P0001:quotation_lifecycle_field_forbidden%');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set updated_at = now() - interval '1 day' where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS5 back-dated updated_at on a draft refused', v_r, 'err:P0001:quotation_timestamp_invalid%');
    v_x := rbac_test.w2_quote('sent', 100); perform rbac_test.claims('SA');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set updated_at = clock_timestamp() where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS6 updated_at on a sent quotation without a transition refused', v_r, 'err:P0001:quotation_timestamp_invalid%');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set sent_at = clock_timestamp() where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS7 sent_at rewritten on a sent quotation refused', v_r, 'err:P0001:quotation_lifecycle_field_forbidden%');
    perform set_config('app.sales_revenue_transition', 'accept', true);
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set status = 'accepted', accepted_at = now() - interval '30 days' where id = %L$s$, v_x));
    perform set_config('app.sales_revenue_transition', '', true);
    perform rbac_test.w2_expect('FH-TS8 governed-marker acceptance with a back-dated accepted_at refused', v_r, 'err:P0001:quotation_timestamp_invalid%');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set status = 'rejected', rejected_at = now(), rejection_reason = '  ' where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS9 rejection with a blank reason refused', v_r, 'err:P0001:quotation_lifecycle_field_forbidden%');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set status = 'rejected', rejected_at = now() + interval '1 hour', rejection_reason = 'FH' where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS10 rejection with a future rejected_at refused', v_r, 'err:P0001:quotation_timestamp_invalid%');
    v_x := rbac_test.w2_quote('rejected', 100); perform rbac_test.claims('SA');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set rejection_reason = 'rewritten' where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS11 rejection_reason rewritten on a rejected quotation refused', v_r, 'err:P0001:quotation_lifecycle_field_forbidden%');
    v_x := rbac_test.w2_quote('cancelled', 100); perform rbac_test.claims('SA');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set cancellation_reason = 'rewritten' where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS12 cancellation_reason rewritten on a cancelled quotation refused', v_r, 'err:P0001:quotation_lifecycle_field_forbidden%');
    v_r := rbac_test.w2_pg(format($s$insert into public.sales_quotations (opportunity_id, customer_company_name, status, created_by, sent_at) values (%L, 'FH', 'draft', 'aaaaaaaa-0000-4000-8000-000000000001', now())$s$, v_opp));
    perform rbac_test.w2_expect('FH-TS13 INSERT of a draft carrying sent_at refused (R2)', v_r, 'err:P0001:quotation_lifecycle_field_forbidden%');
    v_x := rbac_test.w2_quote('sent', 100); perform rbac_test.claims('SA');
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set is_test = not is_test where id = %L$s$, v_x));
    perform rbac_test.w2_expect('FH-TS14 is_test flipped away from its opportunity refused (R6)', v_r, 'err:P0001:quotation_is_test_not_propagated%');
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
    v_r := rbac_test.w2_pg(format($s$update public.sales_quotations set status = 'rejected', rejected_at = now(), rejection_reason = 'FH' where id = %L$s$, v_x));
    perform rbac_test.w2_check('FH-TS15 maintenance transition without an identified actor refused (R11 audit_actor_required), still sent',
      v_r like 'err:42501:audit_actor_required%' and rbac_test.w2_status(v_x) = 'sent', v_r);

    -- FH-SR (D91-2): service_role bypasses RLS, so R1 is its only barrier; anon is refused too.
    v_x := rbac_test.w2_quote('draft', 100);
    v_r := rbac_test.w2_as('SR', format($s$insert into public.sales_quotations (opportunity_id, customer_company_name, status) values (%L, 'FH SR', 'draft')$s$, v_opp));
    perform rbac_test.w2_expect('FH-SR1 service_role direct INSERT refused (R1)', v_r, 'err:42501:%');
    v_r := rbac_test.w2_as('SR', format($s$update public.sales_quotations set notes = 'FH SR' where id = %L$s$, v_x));
    perform rbac_test.w2_check('FH-SR2 service_role direct UPDATE of a draft refused (R1)', v_r like 'err:42501:%'
      and (select notes is distinct from 'FH SR' from public.sales_quotations where id = v_x), v_r);
    v_y := rbac_test.w2_quote('sent', 100);
    v_r := rbac_test.w2_as('SR', format($s$update public.sales_quotations set valid_until = current_date + 99, status = 'accepted', accepted_at = now() where id = %L$s$, v_y));
    perform rbac_test.w2_check('FH-SR3 service_role direct acceptance with a new valid_until refused, still sent', v_r like 'err:42501:%' and rbac_test.w2_status(v_y) = 'sent', v_r);
    v_r := rbac_test.w2_as('AN', format($s$update public.sales_quotations set notes = 'FH AN' where id = %L$s$, v_x));
    perform rbac_test.w2_check('FH-SR4 anon direct UPDATE changes nothing', (v_r = 'ok' or v_r like 'err:42501:%')
      and (select notes is distinct from 'FH AN' from public.sales_quotations where id = v_x), v_r);
    v_r := rbac_test.w2_as('SS', format($s$update public.sales_quotations set notes = 'FH SS' where id = %L$s$, v_x));
    perform rbac_test.w2_check('FH-SR5 SS direct UPDATE of a draft refused (R1, matrix T03 delta)', v_r like 'err:42501:quotation_direct_write_forbidden%', v_r);

    -- FH-AUD (R11, Website D91): audit rows per transition through the governed paths: mark_sent 2, revision 2,
    -- accept 1, reject 1, reverse 1.
    perform rbac_test.claims('SA');
    v_x := rbac_test.w2_quote('draft', 100);
    select count(*) into v_a from public.audit_logs;
    v_r := rbac_test.w2_as('SS', format('select public.mark_quotation_sent(%L)', v_x));
    v_b := (select count(*) from public.audit_logs) - v_a;
    perform rbac_test.w2_check('FH-AUD1 mark_quotation_sent writes 2 audit rows (RPC + FH transition, actor SS)', v_r = 'ok' and v_b = 2
      and (select count(*) from public.audit_logs where entity_id = v_x::text and actor_id = 'aaaaaaaa-0000-4000-8000-000000000003'
           and metadata ->> 'source' = 'trg_guard_quotation_lifecycle' and metadata ->> 'status_from' = 'draft' and metadata ->> 'status_to' = 'sent') = 1, v_r || ' rows=' || v_b);
    select count(*) into v_a from public.audit_logs;
    v_r := rbac_test.w2_as('SS', format('select public.create_quotation_revision(%L, gen_random_uuid())', v_x));
    v_b := (select count(*) from public.audit_logs) - v_a;
    perform rbac_test.w2_check('FH-AUD2 create_quotation_revision writes 2 audit rows', v_r = 'ok' and v_b = 2, v_r || ' rows=' || v_b);
    v_x := rbac_test.w2_quote('sent', 100);
    select count(*) into v_a from public.audit_logs;
    v_r := rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_x));
    v_b := (select count(*) from public.audit_logs) - v_a;
    perform rbac_test.w2_check('FH-AUD3 accept_quotation writes 1 audit row (FH, actor SS)', v_r = 'ok' and v_b = 1
      and (select count(*) from public.audit_logs where entity_id = v_x::text and actor_id = 'aaaaaaaa-0000-4000-8000-000000000003' and metadata ->> 'status_to' = 'accepted') = 1, v_r || ' rows=' || v_b);
    select opportunity_id into v_y from public.sales_quotations where id = v_x;
    perform rbac_test.claims('SA');
    select count(*) into v_a from public.audit_logs;
    v_r := rbac_test.w2_pg(format('select public.reverse_won_opportunity(%L, %L)', v_y, 'FH reversal'));
    v_b := (select count(*) from public.audit_logs) - v_a;
    perform rbac_test.w2_check('FH-AUD4 reverse_won_opportunity (SA) writes 1 audit row; quotation cancelled', v_r = 'ok' and v_b = 1
      and rbac_test.w2_status(v_x) = 'cancelled', v_r || ' rows=' || v_b);
    v_x := rbac_test.w2_quote('sent', 100);
    select count(*) into v_a from public.audit_logs;
    v_r := rbac_test.w2_as('SS', format('select public.reject_quotation(%L, %L)', v_x, 'FH reject'));
    v_b := (select count(*) from public.audit_logs) - v_a;
    perform rbac_test.w2_check('FH-AUD5 reject_quotation writes 1 audit row', v_r = 'ok' and v_b = 1 and rbac_test.w2_status(v_x) = 'rejected', v_r || ' rows=' || v_b);

    -- FH-AUF (R11): an audit failure aborts accept / reject / reverse atomically (nothing changes anywhere).
    create function rbac_test.w2_fail_audit_fh() returns trigger language plpgsql as $f$
    begin
      if new.entity_type = 'sales_quotations' then raise exception 'w2_fixture_audit_failure'; end if;
      return new;
    end $f$;
    v_x := rbac_test.w2_quote('sent', 100);
    v_y := rbac_test.w2_quote('sent', 100);
    v_opp := (select opportunity_id from public.sales_quotations where id = v_x);
    v_d := rbac_test.w2_quote('accepted', 100);
    create trigger w2_fail_audit_fh before insert on public.audit_logs for each row execute function rbac_test.w2_fail_audit_fh();
    select count(*) into v_c from public.sales_activity;
    v_r := rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_x));
    perform rbac_test.w2_check('FH-AUF1 accept with failing audit: still sent, opportunity not won, no activity row', v_r like 'err:%w2_fixture_audit_failure%'
      and rbac_test.w2_status(v_x) = 'sent' and (select stage from public.sales_opportunities where id = v_opp) <> 'won'
      and (select count(*) from public.sales_activity) = v_c, v_r);
    v_r := rbac_test.w2_as('SS', format('select public.reject_quotation(%L, %L)', v_y, 'FH'));
    perform rbac_test.w2_check('FH-AUF2 reject with failing audit: still sent, no activity row', v_r like 'err:%w2_fixture_audit_failure%'
      and rbac_test.w2_status(v_y) = 'sent' and (select count(*) from public.sales_activity) = v_c, v_r);
    perform rbac_test.claims('SA');
    v_r := rbac_test.w2_pg(format('select public.reverse_won_opportunity(%L, %L)', (select opportunity_id from public.sales_quotations where id = v_d), 'FH'));
    perform rbac_test.w2_check('FH-AUF3 reverse with failing audit: quotation still accepted, opportunity still won', v_r like 'err:%w2_fixture_audit_failure%'
      and rbac_test.w2_status(v_d) = 'accepted'
      and (select o.stage from public.sales_opportunities o join public.sales_quotations q on q.opportunity_id = o.id where q.id = v_d) = 'won', v_r);
    drop trigger w2_fail_audit_fh on public.audit_logs;
    drop function rbac_test.w2_fail_audit_fh();
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);

    -- FH-INV (section 5 of the Owner instruction): a fresh RPC-built quotation with two lines, a discount and SST, sent,
    -- accepted and invoiced; then every quotation-derived invoice in the fixture matches its quotation and items.
    -- The fixture quotation is built first: a volatile call inside the WHERE clause would run once per scanned row.
    v_y := rbac_test.w2_quote('draft', 1);
    select opportunity_id into v_y from public.sales_quotations where id = v_y;
    v_r := rbac_test.w2_as('SS', format($s$select set_config('w2.fhinv', public.create_quotation_with_items(%L, '{"discount": 12.5, "valid_until": "2099-12-31"}'::jsonb,
      '[{"description":"FH a","quantity":3,"unit":"pax","unit_price":33.33},{"description":"FH b","quantity":1.5,"unit":"day","unit_price":101.01}]'::jsonb, gen_random_uuid())::text, true)$s$,
      v_y));
    v_x := nullif(current_setting('w2.fhinv', true), '')::uuid;
    v_r := v_r || '/' || rbac_test.w2_as('SS', format('select public.mark_quotation_sent(%L)', v_x));
    v_r := v_r || '/' || rbac_test.w2_as('SS', format('select public.accept_quotation(%L)', v_x));
    v_r := v_r || '/' || rbac_test.w2_as('SA', format($s$select set_config('w2.fhinv2', public.create_invoice_from_quotation(%L)::text, true)$s$, v_x));
    v_inv := nullif(current_setting('w2.fhinv2', true), '')::uuid;
    perform rbac_test.w2_check('FH-INV1 RPC quotation (2 lines, discount) sent, accepted and invoiced; invoice = quotation = items',
      v_r = 'ok/ok/ok/ok' and v_inv is not null
      and (select i.currency = q.currency and i.subtotal = q.subtotal and i.discount_amount = q.discount and i.tax_amount = q.tax and i.grand_total = q.total
                  and i.payment_terms is not distinct from q.terms and i.notes is not distinct from q.notes
           from public.invoices i join public.sales_quotations q on q.id = i.quotation_id where i.id = v_inv)
      and (select sum(line_total) from public.invoice_items where invoice_id = v_inv) = (select subtotal from public.invoices where id = v_inv)
      and (select sum(line_total) from public.sales_quotation_items where quotation_id = v_x) = (select subtotal from public.sales_quotations where id = v_x)
      and (select count(*) from public.invoice_items where invoice_id = v_inv) = 2, v_r);
    perform rbac_test.claims('SA');
    foreach v_set in array array['terms = ''late''', 'currency = ''SGD''', 'subtotal = subtotal + 1, total = total + 1', 'discount = discount + 1, total = total - 1', 'notes = ''late'''] loop
      v_r := rbac_test.w2_pg(format('update public.sales_quotations set %s where id = %L', v_set, v_x));
      if v_r not like 'err:P0001:%immutable%' then v_bad := v_bad || (v_set || '=' || v_r); end if;
    end loop;
    perform rbac_test.w2_check('FH-INV2 (ACC5/ACC6/INV1 closed) maintenance terms/currency/subtotal/discount/notes edits of the invoiced accepted quotation refused',
      cardinality(v_bad) = 0, array_to_string(v_bad, ' ; '));
    v_bad := '{}';
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
    perform rbac_test.w2_check('FH-INV3 every quotation-derived invoice in the fixture matches its quotation (currency, subtotal, discount, tax, total) and its items add up',
      not exists (
        select 1 from public.invoices i join public.sales_quotations q on q.id = i.quotation_id
        where i.currency <> q.currency or i.subtotal <> q.subtotal or i.discount_amount <> q.discount or i.tax_amount <> q.tax or i.grand_total <> q.total
           or round(coalesce((select sum(ii.line_total) from public.invoice_items ii where ii.invoice_id = i.id), 0), 2) <> round(i.subtotal, 2)
           or round(coalesce((select sum(qi.line_total) from public.sales_quotation_items qi where qi.quotation_id = q.id), 0), 2) <> round(q.subtotal, 2)),
      (select count(*)::text from public.invoices where quotation_id is not null) || ' invoices');

    -- FH-W1 (Website D91-1 iii): the W1 application (93cd46a3) write sequences run as SS against the W2 database. Each
    -- sequence stops at its first error, as the W1 code returns on it. The header write is first in every W1 sequence,
    -- so nothing is written.
    v_x := rbac_test.w2_quote('draft', 100); v_y := rbac_test.w2_quote('sent', 100);
    select count(*) into v_qn from public.sales_quotations; select count(*) into v_in from public.sales_quotation_items;
    select count(*) into v_an from public.sales_activity;
    v_on := (select string_agg(id::text || stage, ',' order by id) from public.sales_opportunities);
    v_k := 0;
    foreach v_set in array array[
        -- createQuotation: header insert, items insert, opportunity stage
        format($s$insert into public.sales_quotations (opportunity_id, status, subtotal, discount, tax, total, created_by) values (%L, 'draft', 10, 0, 0, 10, 'aaaaaaaa-0000-4000-8000-000000000003')$s$, v_opp),
        -- updateQuotation: header update, then item delete and insert
        format($s$update public.sales_quotations set subtotal = 5, total = 5, notes = 'W1', updated_at = now() where id = %L$s$, v_x),
        -- markQuotationSent: header status update
        format($s$update public.sales_quotations set status = 'sent', sent_at = now(), updated_at = now() where id = %L$s$, v_x),
        -- createQuotationRevision: revision header insert, items, then source supersede
        format($s$insert into public.sales_quotations (opportunity_id, quotation_no, revision_no, parent_quotation_id, status, created_by) select opportunity_id, quotation_no, revision_no + 1, id, 'draft', 'aaaaaaaa-0000-4000-8000-000000000003' from public.sales_quotations where id = %L$s$, v_y),
        format($s$update public.sales_quotations set status = 'superseded', superseded_at = now(), updated_at = now() where id = %L$s$, v_y)] loop
      v_r := rbac_test.w2_as('SS', v_set);
      if v_r like 'err:42501:quotation_direct_write_forbidden%' then v_k := v_k + 1; else v_bad := v_bad || v_r; end if;
    end loop;
    perform rbac_test.w2_check('FH-W1 every W1 first write (create, update, send, revision insert, supersede) fails 42501; no quotation, item, activity or opportunity change',
      v_k = 5 and cardinality(v_bad) = 0 and (select count(*) from public.sales_quotations) = v_qn and (select count(*) from public.sales_quotation_items) = v_in
      and (select count(*) from public.sales_activity) = v_an and (select string_agg(id::text || stage, ',' order by id) from public.sales_opportunities) = v_on
      and rbac_test.w2_status(v_x) = 'draft' and rbac_test.w2_status(v_y) = 'sent', v_k || ' ' || array_to_string(v_bad, ' ; '));
  end;

  ---------------------------------------------------------------------------------------------------------------
  -- 15. Nine-persona matrix (design section 9). Every cell runs on its own fresh object.
  create temporary table w2_matrix (persona text, cap text, expected text, got text) on commit drop;
  for v_cnt in select * from (values
      -- persona, view, create, accept_valid, accept_expired, cancel_draft, cancel_issued, mark_lead_test
      ('SA', 'Y', 'Y', 'Y', 'N', 'Y', 'Y', 'Y'),
      ('AD', 'Y', 'Y', 'Y', 'N', 'Y', 'Y', 'N'),
      ('LF', 'Y', 'N', 'N', 'N', 'Y', 'N', 'N'),
      ('SS', 'Y', 'Y', 'Y', 'N', 'N', 'N', 'N'),
      ('VO', 'Y', 'N', 'N', 'N', 'N', 'N', 'N'),
      ('FS', 'Y', 'N', 'N', 'N', 'Y', 'N', 'N'),
      ('FA', 'Y', 'N', 'N', 'N', 'Y', 'Y', 'N'),
      ('RD', '-', 'N', 'N', 'N', 'N', 'N', 'N'),
      ('TR', 'N', 'N', 'N', 'N', 'N', 'N', 'N'),
      ('AN', 'N', 'N', 'N', 'N', 'N', 'N', 'N')) as m(p, cv, cc, ca, ce, cd, ci, cl) loop
    v_q := rbac_test.w2_quote('sent', 100);
    v_r := rbac_test.w2_as(v_cnt.p, format($s$do $v$ begin if (select count(*) from public.sales_quotations where id = %L) = 0 then raise exception 'not_visible'; end if; end $v$$s$, v_q));
    insert into w2_matrix values (v_cnt.p, 'view', v_cnt.cv, case when v_r = 'ok' then 'Y' else 'N' end);
    v_d := rbac_test.w2_quote('draft');
    v_r := rbac_test.w2_as(v_cnt.p, format($s$select public.create_quotation_with_items(%L, '{}'::jsonb, %L::jsonb, gen_random_uuid())$s$,
      (select opportunity_id from public.sales_quotations where id = v_d), rbac_test.w2_items_json(10)));
    insert into w2_matrix values (v_cnt.p, 'create', v_cnt.cc, case when v_r = 'ok' then 'Y' else 'N' end);
    v_r := rbac_test.w2_as(v_cnt.p, format('select public.accept_quotation(%L)', v_q));
    insert into w2_matrix values (v_cnt.p, 'accept_valid', v_cnt.ca, case when v_r = 'ok' then 'Y' else 'N' end);
    v_q := rbac_test.w2_quote('sent', 100, v_today - 1);
    v_r := rbac_test.w2_as(v_cnt.p, format('select public.accept_quotation(%L)', v_q));
    insert into w2_matrix values (v_cnt.p, 'accept_expired', v_cnt.ce, case when v_r = 'ok' then 'Y' else 'N' end);
    v_r := rbac_test.w2_as(v_cnt.p, format('select public.cancel_invoice(%L, %L)', rbac_test.w2_invoice(false), case when current_setting('stg.c2', true) = 'post' then 'W2 fixture cancel' end));
    insert into w2_matrix values (v_cnt.p, 'cancel_draft', v_cnt.cd, case when v_r = 'ok' then 'Y' else 'N' end);
    v_r := rbac_test.w2_as(v_cnt.p, format('select public.cancel_invoice(%L, %L)', rbac_test.w2_invoice(true), case when current_setting('stg.c2', true) = 'post' then 'W2 fixture cancel' end));
    insert into w2_matrix values (v_cnt.p, 'cancel_issued', v_cnt.ci, case when v_r = 'ok' then 'Y' else 'N' end);
    if v_cnt.p in ('LF', 'FS') then
      perform rbac_test.w2_expect('CX6 ' || v_cnt.p || ' (invoices=edit) issued cancel: cancel_issued_requires_admin', v_r, 'err:P0001:cancel_issued_requires_admin%');
    end if;
    v_r := rbac_test.w2_as(v_cnt.p, format('select public.mark_lead_test(%L, true)', (select id from rbac_test.ids where k = 'lead2')));
    insert into w2_matrix values (v_cnt.p, 'mark_lead_test', v_cnt.cl, case when v_r = 'ok' then 'Y' else 'N' end);
  end loop;
  for v_cnt in select * from w2_matrix order by persona, cap loop
    raise notice 'MATRIX|%|%|expected %|got %', v_cnt.persona, v_cnt.cap, v_cnt.expected, v_cnt.got;
  end loop;
  perform rbac_test.w2_check('MX nine-persona matrix matches design section 9 (DB)', not exists (
    select 1 from w2_matrix where expected <> '-' and expected <> got),
    (select string_agg(persona || '.' || cap || '=' || got, ', ') from w2_matrix where expected <> '-' and expected <> got));
end;
$w2$;
