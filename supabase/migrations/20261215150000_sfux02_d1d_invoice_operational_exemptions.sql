-- SF-UX02 D1 M-D1d: invoice_operational_exemptions ('attend_before_payment') + grant/revoke RPCs.
-- Approval: OWNER GO D1-G2 LOCAL (as-received 5cd8cbd4) - LOCAL FILE ONLY until a separate GO-Staging / GO-Prod.
-- Design: D1 v1.1 sections 2.5, 3, 4 (D-PD-5, D-PD-8) + v1.2.1 a5cbb886. Pins: D1-G1 baseline 75522259.
-- No money effect (Owner section 9): no FK to payments, not read by recompute_invoice_balance, never changes invoice
--   status or amounts (D1-T15 compares the invoice's financial columns before/after).
-- Read: editor+ and (sponsorships view or invoices view), so the invoice page can show the flag. Write: definer RPCs
--   only, gated admin + sponsorships edit. At most one active exemption per invoice (partial UNIQUE, final arbiter).
-- Lock order invoice -> commitment (same single order as M-D1b).
-- A referenced commitment must be linked to the invoice's quotation and not cancelled (data integrity; the design
--   leaves commitment_id optional).
-- Rollback: docs/security/crm-rbac/20261215150000_sfux02_d1d_invoice_operational_exemptions.rollback.sql.

set local lock_timeout = '5s';

do $d1d_pre$
begin
  if md5(pg_get_functiondef('app.can_module(text,text)'::regprocedure)) <> '50ea917fdb67c57330874adebe94af76'
     or md5(pg_get_functiondef('app.has_min_role(public.user_role)'::regprocedure)) <> 'dc81ade40723c900a3b4075cbd6089ce'
     or md5(pg_get_functiondef('app.has_any_module_access(text[],text)'::regprocedure)) <> 'aeb5eda440394d721522f04aa5f6e63b'
     or md5(pg_get_functiondef('app.audit_trigger()'::regprocedure)) <> '612994ef27717edb22b6c1874c15ec77'
     or md5(pg_get_functiondef('public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)'::regprocedure)) <> '940ba62720c4c97239a3e9d2e7c528ee' then
    raise exception 'd1d_precondition_failed: helper functions are not at the Production pin' using errcode = 'P0001';
  end if;
  if to_regclass('public.sponsorship_commitments') is null or to_regclass('public.sponsorship_commitment_quotations') is null then
    raise exception 'd1d_precondition_failed: M-D1b not applied' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.staff_module_catalog where module_key = 'invoices' and is_active) then
    raise exception 'd1d_precondition_failed: invoices catalog row' using errcode = 'P0001';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'invoices'
        and (column_name, data_type, is_nullable) in (('id', 'uuid', 'NO'), ('quotation_id', 'uuid', 'NO'), ('status', 'text', 'NO'))) <> 3 then
    raise exception 'd1d_precondition_failed: required columns' using errcode = 'P0001';
  end if;
  if exists (select 1 from (values
      ('public.grant_operational_exemption(uuid,text,text,uuid)', '176533af35e7ec9014e85829d4e5b00a'),
      ('public.revoke_operational_exemption(uuid,text)', '12d8138bd23460a3d5f12177d6a39a6c')) as s(sig, md5)
    where to_regprocedure(s.sig) is not null and md5(pg_get_functiondef(to_regprocedure(s.sig))) <> s.md5) then
    raise exception 'd1d_precondition_failed: a D1d function exists and is not the reviewed post-state' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname in ('grant_operational_exemption', 'revoke_operational_exemption')
               and p.oid::regprocedure::text not in ('grant_operational_exemption(uuid,text,text,uuid)', 'revoke_operational_exemption(uuid,text)')) then
    raise exception 'd1d_precondition_failed: unexpected overload' using errcode = 'P0001';
  end if;
end
$d1d_pre$;

create table if not exists public.invoice_operational_exemptions (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  exemption_kind text not null default 'attend_before_payment' check (exemption_kind = 'attend_before_payment'),
  reason text not null check (reason = btrim(reason) and char_length(reason) between 10 and 500),
  reference_no text not null check (reference_no = btrim(reference_no) and char_length(reference_no) between 1 and 100),
  commitment_id uuid references public.sponsorship_commitments(id) on delete restrict,
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text check (revoke_reason is null or (revoke_reason = btrim(revoke_reason) and char_length(revoke_reason) between 10 and 500)),
  constraint invoice_operational_exemptions_revoke_chk check ((revoked_at is null) = (revoke_reason is null))
);

create unique index if not exists uq_invoice_operational_exemptions_active
  on public.invoice_operational_exemptions (invoice_id) where revoked_at is null;
create index if not exists idx_invoice_operational_exemptions_invoice on public.invoice_operational_exemptions (invoice_id);
create index if not exists idx_invoice_operational_exemptions_commitment on public.invoice_operational_exemptions (commitment_id);

alter table public.invoice_operational_exemptions enable row level security;
revoke all on table public.invoice_operational_exemptions from public, anon, authenticated;
grant select on table public.invoice_operational_exemptions to authenticated;
drop policy if exists invoice_operational_exemptions_select on public.invoice_operational_exemptions;
create policy invoice_operational_exemptions_select on public.invoice_operational_exemptions
  for select to authenticated
  using (app.has_min_role('editor'::public.user_role) and app.has_any_module_access(array['sponsorships', 'invoices'], 'view'));

drop trigger if exists trg_invoice_operational_exemptions_audit on public.invoice_operational_exemptions;
create trigger trg_invoice_operational_exemptions_audit after insert or delete or update on public.invoice_operational_exemptions
  for each row execute function app.audit_trigger();

create or replace function public.grant_operational_exemption(p_invoice_id uuid, p_reason text, p_reference_no text, p_commitment_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_ref text := btrim(coalesce(p_reference_no, ''));
  v_inv record;
  v_c_status text;
  v_id uuid;
begin
  if v_actor is null or not coalesce(app.has_min_role('admin'::public.user_role), false)
     or not coalesce(app.can_module('sponsorships', 'edit'), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_invoice_id is null then raise exception 'invalid_input:invoice_id' using errcode = 'P0001'; end if;
  if char_length(v_reason) not between 10 and 500 then raise exception 'invalid_input:reason' using errcode = 'P0001'; end if;
  if char_length(v_ref) not between 1 and 100 then raise exception 'invalid_input:reference_no' using errcode = 'P0001'; end if;

  select i.id, i.status, i.quotation_id into v_inv from public.invoices i where i.id = p_invoice_id for update;
  if not found then raise exception 'invoice_not_found' using errcode = 'P0001'; end if;
  if v_inv.status not in ('issued', 'partially_paid') then raise exception 'invoice_not_eligible' using errcode = 'P0001'; end if;

  if p_commitment_id is not null then
    select c.status into v_c_status from public.sponsorship_commitments c where c.id = p_commitment_id for share;
    if not found or v_c_status = 'cancelled'
       or not exists (select 1 from public.sponsorship_commitment_quotations l
                      where l.commitment_id = p_commitment_id and l.quotation_id = v_inv.quotation_id) then
      raise exception 'invalid_input:commitment_id' using errcode = 'P0001';
    end if;
  end if;

  if exists (select 1 from public.invoice_operational_exemptions e where e.invoice_id = p_invoice_id and e.revoked_at is null) then
    raise exception 'exemption_already_active' using errcode = 'P0001';
  end if;
  begin
    insert into public.invoice_operational_exemptions (invoice_id, exemption_kind, reason, reference_no, commitment_id, granted_by)
    values (p_invoice_id, 'attend_before_payment', v_reason, v_ref, p_commitment_id, v_actor)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'exemption_already_active' using errcode = 'P0001';
  end;

  select pr.email into v_email from public.profiles pr where pr.id = v_actor;
  perform public.log_event_as_service(v_actor, v_email, 'create', 'invoice_operational_exemptions', v_id::text,
    'operational exemption granted', jsonb_build_object('invoice_id', p_invoice_id, 'commitment_id', p_commitment_id));
  return jsonb_build_object('id', v_id, 'invoice_id', p_invoice_id, 'status', 'active');
end;
$$;

create or replace function public.revoke_operational_exemption(p_exemption_id uuid, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_invoice uuid;
  v_revoked timestamptz;
begin
  if v_actor is null or not coalesce(app.has_min_role('admin'::public.user_role), false)
     or not coalesce(app.can_module('sponsorships', 'edit'), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_exemption_id is null then raise exception 'invalid_input:exemption_id' using errcode = 'P0001'; end if;
  if char_length(v_reason) not between 10 and 500 then raise exception 'invalid_input:reason' using errcode = 'P0001'; end if;

  select e.invoice_id into v_invoice from public.invoice_operational_exemptions e where e.id = p_exemption_id;
  if not found then raise exception 'exemption_not_found' using errcode = 'P0001'; end if;
  -- Lock order invoice -> exemption.
  perform 1 from public.invoices i where i.id = v_invoice for update;
  select e.revoked_at into v_revoked from public.invoice_operational_exemptions e where e.id = p_exemption_id for update;
  if v_revoked is not null then raise exception 'exemption_not_active' using errcode = 'P0001'; end if;

  update public.invoice_operational_exemptions e
     set revoked_by = v_actor, revoked_at = now(), revoke_reason = v_reason
   where e.id = p_exemption_id;

  select pr.email into v_email from public.profiles pr where pr.id = v_actor;
  perform public.log_event_as_service(v_actor, v_email, 'update', 'invoice_operational_exemptions', p_exemption_id::text,
    'operational exemption revoked', jsonb_build_object('invoice_id', v_invoice));
  return jsonb_build_object('id', p_exemption_id, 'status', 'revoked');
end;
$$;

do $d1d_acl$
declare v_sig text;
begin
  foreach v_sig in array array['public.grant_operational_exemption(uuid,text,text,uuid)', 'public.revoke_operational_exemption(uuid,text)'] loop
    execute format('alter function %s owner to postgres', v_sig);
    execute format('revoke all on function %s from public, anon, authenticated, service_role', v_sig);
    execute format('grant execute on function %s to authenticated', v_sig);
  end loop;
end
$d1d_acl$;

do $d1d_post$
declare v_bad text;
begin
  select string_agg(s.sig, ', ') into v_bad
  from (values
    ('public.grant_operational_exemption(uuid,text,text,uuid)', '176533af35e7ec9014e85829d4e5b00a'),
    ('public.revoke_operational_exemption(uuid,text)', '12d8138bd23460a3d5f12177d6a39a6c')) as s(sig, md5)
  left join pg_proc p on p.oid = to_regprocedure(s.sig)
  where p.oid is null or md5(pg_get_functiondef(p.oid)) <> s.md5 or not p.prosecdef
     or pg_get_userbyid(p.proowner) <> 'postgres' or p.proconfig is distinct from array['search_path=""']
     or has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute');
  if v_bad is not null then
    raise exception 'd1d_postcondition_failed: functions %', v_bad using errcode = 'P0001';
  end if;
  if has_table_privilege('authenticated', 'public.invoice_operational_exemptions', 'insert')
     or has_table_privilege('authenticated', 'public.invoice_operational_exemptions', 'update')
     or has_table_privilege('authenticated', 'public.invoice_operational_exemptions', 'delete')
     or has_table_privilege('anon', 'public.invoice_operational_exemptions', 'select')
     or not (select relrowsecurity from pg_class where oid = 'public.invoice_operational_exemptions'::regclass)
     or (select count(*) from pg_policies where schemaname = 'public' and tablename = 'invoice_operational_exemptions') <> 1
     or (select count(*) from pg_policies where schemaname = 'public' and tablename = 'invoice_operational_exemptions' and cmd <> 'SELECT') <> 0 then
    raise exception 'd1d_postcondition_failed: privileges/RLS' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_trigger where not tgisinternal and tgfoid = 'app.audit_trigger()'::regprocedure
        and tgrelid = 'public.invoice_operational_exemptions'::regclass) <> 1 then
    raise exception 'd1d_postcondition_failed: audit trigger' using errcode = 'P0001';
  end if;
end
$d1d_post$;
