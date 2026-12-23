-- SF-UX02 D1 (Release 1) local regression: personas, helpers and synthetic data. OWNER GO D1-G2 LOCAL (5cd8cbd4).
-- Local Docker fixture only (--network none). Runs inside a transaction the caller rolls back (conc.sh commits it in
-- its own throwaway container). Every name and e-mail is synthetic (*.invalid). Pattern: sfux02_onb1/10_seed.sql and
-- sfux02_c0/10_c0_suite.sql. In RED (D1 absent) grants for the 'sponsorships' module are skipped (no catalog row) and
-- every D1 call returns an error string instead of aborting, so the suite reports one CHECK line per case.
\set ON_ERROR_STOP on
create schema d1t;

create table d1t.persona (code text primary key, uid uuid, role public.user_role, active boolean, ac boolean, modules jsonb, note text);
insert into d1t.persona values
 ('SA', 'd1000000-0000-4000-8000-000000000001', 'super_admin', true, false, '{}', 'Super Admin (setup)'),
 ('SE', 'd1000000-0000-4000-8000-000000000002', 'editor', true, true, '{"sales":"view","sales_leads":"edit","sales_opportunities":"edit","sales_quotations":"edit","sponsorships":"edit"}', 'Sales preset + sponsorships edit'),
 ('FE', 'd1000000-0000-4000-8000-000000000003', 'editor', true, true, '{"invoices":"edit","sales_quotations":"view","sales_reports":"view","sponsorships":"edit"}', 'Finance preset + sponsorships edit'),
 ('FN', 'd1000000-0000-4000-8000-000000000004', 'editor', true, true, '{"invoices":"edit","sales_quotations":"view","sales_reports":"view"}', 'Finance preset, no sponsorships grant (no backfill)'),
 ('SV', 'd1000000-0000-4000-8000-000000000005', 'editor', true, true, '{"sponsorships":"view","sales_quotations":"view"}', 'Sponsorships view only'),
 ('SP', 'd1000000-0000-4000-8000-000000000006', 'editor', true, true, '{"sponsorships":"edit"}', 'Sponsorships edit without sales_quotations view'),
 ('IV', 'd1000000-0000-4000-8000-000000000007', 'editor', true, true, '{"invoices":"view"}', 'Invoices view only'),
 ('AD', 'd1000000-0000-4000-8000-000000000008', 'admin', true, true, '{"sponsorships":"edit","sales_quotations":"view","invoices":"edit"}', 'Admin + sponsorships edit'),
 ('AN', 'd1000000-0000-4000-8000-000000000009', 'admin', true, true, '{"invoices":"edit","sales_quotations":"view"}', 'Admin without sponsorships grant'),
 ('TR', 'd1000000-0000-4000-8000-000000000010', 'trainer', true, true, '{"sponsorships":"edit"}', 'Trainer with a sponsorships grant'),
 ('IN', 'd1000000-0000-4000-8000-000000000011', 'editor', false, true, '{"sponsorships":"edit","sales_quotations":"view"}', 'Inactive editor with grants'),
 ('NA', 'd1000000-0000-4000-8000-000000000012', 'editor', true, false, '{}', 'Legacy editor, access control disabled, no grants');

insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@d1.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'D1 ' || code) from d1t.persona;
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = x.active, access_control_enabled = x.ac, full_name = 'D1 ' || x.code
from d1t.persona x where x.uid = p.id;
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from d1t.persona x, jsonb_each(x.modules) m
where exists (select 1 from public.staff_module_catalog c where c.module_key = m.key);

create function d1t.claims(p_code text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select uid from d1t.persona where code = p_code), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', (select uid::text from d1t.persona where code = p_code), true),
         set_config('request.jwt.claim.role', 'authenticated', true);
$$;
create function d1t.unclaim() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
$$;

-- Runs p_sql as persona p_code (role authenticated; 'ANON' = role anon; 'PG' = postgres with SA claims, trusted path).
-- p_keep = false always undoes the effect. Returns 'rows:<n>', 'val:<first column>' (p_val) or 'err:<sqlstate>:<msg>'.
create function d1t.as_(p_code text, p_sql text, p_val boolean, p_keep boolean) returns text language plpgsql as $$
declare v_n int; v_out text; v_v text;
begin
  begin
    if p_code = 'ANON' then
      set local role anon;
    elsif p_code = 'PG' then
      perform d1t.claims('SA');
    else
      perform d1t.claims(p_code);
      set local role authenticated;
    end if;
    if p_val then
      execute p_sql into v_v;
      v_out := 'val:' || coalesce(v_v, '<null>');
    else
      execute p_sql;
      get diagnostics v_n = row_count;
      v_out := 'rows:' || v_n;
    end if;
    reset role;
    perform d1t.unclaim();
    if not p_keep then raise exception 'd1_undo'; end if;
  exception when others then
    reset role;
    perform d1t.unclaim();
    if sqlerrm = 'd1_undo' then return v_out; end if;
    return 'err:' || sqlstate || ':' || left(sqlerrm, 70);
  end;
  return v_out;
end $$;
create function d1t.try(p_code text, p_sql text) returns text language sql as $$ select d1t.as_(p_code, p_sql, false, false) $$;
create function d1t.val(p_code text, p_sql text) returns text language sql as $$ select d1t.as_(p_code, p_sql, true, false) $$;
create function d1t.keep(p_code text, p_sql text) returns text language sql as $$ select d1t.as_(p_code, p_sql, true, true) $$;
-- A read as postgres that never aborts the suite (D1 objects may be absent in RED).
create function d1t.q(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  return coalesce(v, '<null>');
exception when others then
  return 'err:' || sqlstate || ':' || left(sqlerrm, 70);
end $$;
create function d1t.uid(p_r text) returns uuid language plpgsql immutable as $$
begin
  if p_r like 'val:%' then return substr(p_r, 5)::uuid; end if;
  return null;
exception when others then return null;
end $$;

create function d1t.check(p_label text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
begin
  raise notice '%', case when coalesce(p_ok, false) then 'CHECK PASS ' else 'CHECK FAIL ' end || p_label
    || case when coalesce(p_detail, '') <> '' then ' (' || p_detail || ')' else '' end;
end $$;

create table d1t.ids (k text primary key, id uuid);
create function d1t.id(p_k text) returns uuid language sql stable as $$ select id from d1t.ids where k = p_k $$;
create function d1t.put(p_k text, p_id uuid) returns uuid language sql as $$
  insert into d1t.ids values (p_k, p_id) on conflict (k) do update set id = excluded.id returning id $$;
create function d1t.items() returns text language sql immutable as $$ select '[{"description":"D1 course","quantity":1,"unit":"pax","unit_price":1000}]' $$;

-- A deal through the real RPCs as SA: opportunity + one quotation (sent; accepted if p_accept; invoiced if p_invoice).
create function d1t.deal(p_accept boolean, p_invoice boolean) returns jsonb language plpgsql as $$
declare v_lead uuid; v_opp uuid; v_q uuid; v_inv uuid; v_tag text := left(replace(gen_random_uuid()::text, '-', ''), 8);
begin
  perform d1t.claims('SA');
  v_lead := public.create_internal_sales_lead('D1 ' || v_tag, 'd1' || v_tag || '@d1.invalid', null, 'D1 Sdn Bhd', 'WAH', null, null, null, null);
  v_opp := public.convert_lead_to_opportunity(v_lead, 'D1 Opp ' || v_tag, current_date + 30, 1000);
  v_q := public.create_quotation_with_items(v_opp, '{"valid_until":"2099-12-31"}'::jsonb, d1t.items()::jsonb, gen_random_uuid());
  perform public.mark_quotation_sent(v_q);
  if p_accept then perform public.accept_quotation(v_q); end if;
  if p_invoice then v_inv := public.create_invoice_from_quotation(v_q); end if;
  perform d1t.unclaim();
  return jsonb_build_object('opp', v_opp, 'q', v_q, 'inv', v_inv);
end $$;

-- D1 RPC wrappers. p_keep = true leaves the effect in the surrounding (rolled-back) transaction.
create function d1t.mkc(p_code text, p jsonb, p_keep boolean default true) returns text language sql as $$
  select d1t.as_(p_code, format('select (public.create_sponsorship_commitment(%L::jsonb)) ->> ''id''', p::text), true, p_keep) $$;
create function d1t.lnk(p_code text, p_c uuid, p_q uuid, p_exp numeric default null, p_keep boolean default true) returns text language sql as $$
  select d1t.as_(p_code, format('select (public.link_commitment_to_quotation(%L::uuid, %L::uuid, %L::numeric)) ->> ''status''', p_c, p_q, p_exp), true, p_keep) $$;
create function d1t.unl(p_code text, p_c uuid, p_q uuid, p_reason text default null, p_keep boolean default true) returns text language sql as $$
  select d1t.as_(p_code, format('select (public.unlink_commitment_from_quotation(%L::uuid, %L::uuid, %L)) ->> ''status''', p_c, p_q, p_reason), true, p_keep) $$;
create function d1t.upd(p_code text, p_c uuid, p jsonb, p_keep boolean default true) returns text language sql as $$
  select d1t.as_(p_code, format('select (public.update_sponsorship_commitment(%L::uuid, %L::jsonb)) ->> ''frozen''', p_c, p::text), true, p_keep) $$;
create function d1t.cls(p_code text, p_c uuid, p_keep boolean default true) returns text language sql as $$
  select d1t.as_(p_code, format('select (public.close_sponsorship_commitment(%L::uuid, null)) ->> ''status''', p_c), true, p_keep) $$;
create function d1t.cnc(p_code text, p_c uuid, p_reason text default 'Sponsor withdrew the order', p_keep boolean default true) returns text language sql as $$
  select d1t.as_(p_code, format('select (public.cancel_sponsorship_commitment(%L::uuid, %L)) ->> ''status''', p_c, p_reason), true, p_keep) $$;
create function d1t.grant_(p_code text, p_inv uuid, p_reason text, p_ref text, p_c uuid default null, p_keep boolean default true) returns text language sql as $$
  select d1t.as_(p_code, format('select (public.grant_operational_exemption(%L::uuid, %L, %L, %L::uuid)) ->> ''id''', p_inv, p_reason, p_ref, p_c), true, p_keep) $$;
create function d1t.revoke_(p_code text, p_ex uuid, p_reason text, p_keep boolean default true) returns text language sql as $$
  select d1t.as_(p_code, format('select (public.revoke_operational_exemption(%L::uuid, %L)) ->> ''status''', p_ex, p_reason), true, p_keep) $$;
create function d1t.issue(p_inv uuid) returns text language sql as $$
  select d1t.as_('SA', format('select public.issue_invoice(%L::uuid)', p_inv), false, true) $$;
create function d1t.snap(p_inv uuid) returns text language sql as $$
  select d1t.q(format('select sponsorship_snapshot::text from public.invoices where id = %L', p_inv)) $$;
create function d1t.snap_refs(p_inv uuid) returns text language sql as $$
  select d1t.q(format($f$select string_agg((e ->> 'type') || '/' || (e ->> 'reference_no'), ',' order by o)
                       from public.invoices i, jsonb_array_elements(i.sponsorship_snapshot -> 'commitments') with ordinality as t(e, o)
                       where i.id = %L$f$, p_inv)) $$;
create function d1t.inv_status(p_inv uuid) returns text language sql stable as $$ select status from public.invoices where id = p_inv $$;
-- Financial columns of one invoice (D1-T15) and of the whole ledger (D1-T16).
create function d1t.fin(p_inv uuid) returns text language sql stable as $$
  select md5(grand_total::text || '|' || amount_paid::text || '|' || balance_due::text || '|' || status) from public.invoices where id = p_inv $$;
create function d1t.kpi() returns text language sql stable as $$
  select md5(coalesce((select string_agg(id::text || '|' || grand_total || '|' || amount_paid || '|' || balance_due || '|' || status, E'\n' order by id)
                       from public.invoices), '') || '#'
             || coalesce((select string_agg(id::text || '|' || amount || '|' || status, E'\n' order by id) from public.invoice_payments), '')) $$;
-- I-1 (pre-D3 baseline): for every billable invoice, balance_due = grand_total - successful payments (ToyyibPay at the
-- verified amount, as app.recompute_invoice_balance counts them). Returns the number of violating invoices.
create function d1t.i1_violations() returns int language sql stable as $$
  select count(*)::int from public.invoices i
  where i.status in ('issued', 'partially_paid', 'paid')
    and i.balance_due <> i.grand_total - coalesce((select sum(case when p.payment_provider = 'toyyibpay' then p.verified_amount else p.amount end)
                                                   from public.invoice_payments p where p.invoice_id = i.id and p.status = 'successful'), 0) $$;
create function d1t.pay(p_inv uuid, p_amount numeric) returns text language sql as $$
  select d1t.as_('PG', format('select public.record_manual_payment(%L::uuid, ''bank_transfer'', null, %s, current_date, %L, null, gen_random_uuid())',
                              p_inv, p_amount, 'D1-' || left(gen_random_uuid()::text, 8)), false, true) $$;
create function d1t.acts(p_q uuid, p_type text) returns int language sql stable as $$
  select count(*)::int from public.sales_activity where quotation_id = p_q and type = p_type $$;
