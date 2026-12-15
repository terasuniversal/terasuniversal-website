-- SF-UX02 D1 M-D1b: sponsorship commitments (LO / PO / HRD_GRANT), QT links, Sales activity types, RPCs.
-- Approval: OWNER GO D1-G2 LOCAL (as-received 5cd8cbd4) - LOCAL FILE ONLY until a separate GO-Staging / GO-Prod.
-- Design: D1 v1.1 sections 2.1, 2.2, 3, 4, 5, 8 + v1.2.1 a5cbb886 A-1 (lock order and draft re-check), A-2 (activity
--   types), A-3 (no company creation), A-4 (usage RPC, D1-R). Production pins: D1-G1 baseline 75522259.
-- Principles: a commitment never changes amount_paid, balance_due, invoice status or Collected. Writes only through
--   the SECURITY DEFINER RPCs below (no INSERT/UPDATE/DELETE policy, no table write privilege).
-- Lock order (single, D1 v1.1 section 8 / A-1): invoice -> quotation -> commitment.
--   link/unlink: invoice FOR UPDATE (if any), quotation FOR UPDATE, commitment FOR SHARE, then re-check invoice draft.
--   If no invoice existed at the first lookup but one exists after the quotation lock, link/unlink refuse with
--   'invoice_created_concurrently' (E-4): nothing is written and the caller retries.
--   cancel: commitment FOR UPDATE (serialises with link, D1-T21).
-- Release 1 boundary: invoice_payments.sponsorship_commitment_id is Release 2 (D1-pay). Until then the usage RPC
--   reports payments as not available ('no_payer_data'), never 0, and cancel has no payment check.
-- Preconditions use function md5 and constraint md5 only (G2-0 C-1/C-2): no policy text, ACL literal or whole-table
--   column md5 is pinned. Anything else = STOP.
-- Rollback: docs/security/crm-rbac/20261215130000_sfux02_d1b_sponsorship_commitments.rollback.sql.

set local lock_timeout = '5s';

do $d1b_pre$
declare v_chk text;
begin
  if md5(pg_get_functiondef('app.can_module(text,text)'::regprocedure)) <> '50ea917fdb67c57330874adebe94af76' then
    raise exception 'd1b_precondition_failed: app.can_module' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.has_min_role(public.user_role)'::regprocedure)) <> 'dc81ade40723c900a3b4075cbd6089ce' then
    raise exception 'd1b_precondition_failed: app.has_min_role' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.has_any_module_access(text[],text)'::regprocedure)) <> 'aeb5eda440394d721522f04aa5f6e63b' then
    raise exception 'd1b_precondition_failed: app.has_any_module_access' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.audit_trigger()'::regprocedure)) <> '612994ef27717edb22b6c1874c15ec77' then
    raise exception 'd1b_precondition_failed: app.audit_trigger' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)'::regprocedure)) <> '940ba62720c4c97239a3e9d2e7c528ee' then
    raise exception 'd1b_precondition_failed: log_event_as_service' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.staff_module_catalog where module_key = 'sponsorships' and is_active) then
    raise exception 'd1b_precondition_failed: M-D1a not applied' using errcode = 'P0001';
  end if;
  select md5(pg_get_constraintdef(k.oid)) into v_chk from pg_constraint k
   where k.conrelid = 'public.sales_activity'::regclass and k.conname = 'sales_activity_type_check';
  if v_chk is null or v_chk not in ('8a2998fce1a1692375a237ce8bfef052', '74f21215883482b968cd5715944f0b8e') then
    raise exception 'd1b_precondition_failed: sales_activity_type_check is not the reviewed state' using errcode = 'P0001';
  end if;
  -- Required columns by name, type and nullability (C-1).
  if (select count(*) from information_schema.columns where table_schema = 'public'
        and ((table_name = 'sales_quotations' and (column_name, data_type, is_nullable) in
               (('status', 'text', 'NO'), ('is_test', 'boolean', 'NO'), ('opportunity_id', 'uuid', 'NO'),
                ('void_and_revise_invoice_id', 'uuid', 'YES'), ('parent_quotation_id', 'uuid', 'YES')))
          or (table_name = 'invoices' and (column_name, data_type, is_nullable) in
               (('quotation_id', 'uuid', 'NO'), ('status', 'text', 'NO'), ('payment_block_snapshot', 'jsonb', 'YES')))
          or (table_name = 'sales_opportunities' and (column_name, data_type) in (('lead_metadata_id', 'uuid')))
          or (table_name = 'sales_activity' and (column_name, data_type, is_nullable) in
               (('lead_metadata_id', 'uuid', 'NO'), ('quotation_id', 'uuid', 'YES'), ('opportunity_id', 'uuid', 'YES'),
                ('type', 'text', 'NO'), ('metadata', 'jsonb', 'NO'))))) <> 14 then
    raise exception 'd1b_precondition_failed: required columns' using errcode = 'P0001';
  end if;
  -- Each D1b function is absent or already the reviewed post-state (re-run = no-op); no foreign overloads.
  if exists (select 1 from (values
      ('public.create_sponsorship_commitment(jsonb)', '08751321149db93bca520a8622eecc98'),
      ('public.update_sponsorship_commitment(uuid,jsonb)', 'e045d72038d4ab78a29581338ac5d027'),
      ('public.link_commitment_to_quotation(uuid,uuid,numeric)', '950fa3253a2a2993ba88bf5e85de56e1'),
      ('public.unlink_commitment_from_quotation(uuid,uuid,text)', '1e63e1a6363238067af8ddd4cc5102c9'),
      ('public.close_sponsorship_commitment(uuid,text)', 'c4e87570c673f79abc6e229bf2e1231e'),
      ('public.cancel_sponsorship_commitment(uuid,text)', '271bfb4f764f1a672a948a6f23154541'),
      ('public.list_sponsorship_commitments(jsonb)', 'e8d60fcc644c41dd08e06249b68c5549'),
      ('public.get_sponsorship_commitment_usage(uuid[],boolean)', '437727179fb879667a58bad5589163fe')) as s(sig, md5)
    where to_regprocedure(s.sig) is not null and md5(pg_get_functiondef(to_regprocedure(s.sig))) <> s.md5) then
    raise exception 'd1b_precondition_failed: a D1b function exists and is not the reviewed post-state' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public'
               and p.proname in ('create_sponsorship_commitment', 'update_sponsorship_commitment', 'link_commitment_to_quotation',
                                 'unlink_commitment_from_quotation', 'close_sponsorship_commitment', 'cancel_sponsorship_commitment',
                                 'list_sponsorship_commitments', 'get_sponsorship_commitment_usage')
               and p.oid::regprocedure::text not in (
                 'create_sponsorship_commitment(jsonb)', 'update_sponsorship_commitment(uuid,jsonb)',
                 'link_commitment_to_quotation(uuid,uuid,numeric)', 'unlink_commitment_from_quotation(uuid,uuid,text)',
                 'close_sponsorship_commitment(uuid,text)', 'cancel_sponsorship_commitment(uuid,text)',
                 'list_sponsorship_commitments(jsonb)', 'get_sponsorship_commitment_usage(uuid[],boolean)')) then
    raise exception 'd1b_precondition_failed: unexpected overload' using errcode = 'P0001';
  end if;
end
$d1b_pre$;

-- 1. Tables ------------------------------------------------------------------------------------------------------
create table if not exists public.sponsorship_commitments (
  id uuid primary key default gen_random_uuid(),
  commitment_type text not null check (commitment_type in ('LO', 'PO', 'HRD_GRANT')),
  po_kind text check (po_kind in ('purchase_order', 'local_order')),
  sponsor_kind text not null check (sponsor_kind in ('customer', 'employer', 'third_party', 'government', 'hrd_corp')),
  sponsor_company_id uuid references public.companies(id) on delete set null,
  sponsor_name text not null check (sponsor_name = btrim(sponsor_name) and char_length(sponsor_name) between 2 and 200),
  sponsor_registration_no text check (sponsor_registration_no is null
    or (sponsor_registration_no = btrim(sponsor_registration_no) and char_length(sponsor_registration_no) between 1 and 50)),
  reference_no text not null check (reference_no = btrim(reference_no) and char_length(reference_no) between 1 and 100),
  reference_norm text generated always as (upper(regexp_replace(reference_no, '[^A-Za-z0-9]', '', 'g'))) stored,
  sponsor_name_norm text generated always as (upper(regexp_replace(sponsor_name, '[^A-Za-z0-9]', '', 'g'))) stored,
  issued_date date,
  valid_until date,
  amount_limit numeric(12,2) check (amount_limit is null or amount_limit >= 0),
  currency text not null default 'MYR' check (currency = 'MYR'),
  status text not null default 'active' check (status in ('active', 'closed', 'cancelled')),
  notes text check (notes is null or char_length(notes) <= 2000),
  cancellation_reason text check (cancellation_reason is null or char_length(btrim(cancellation_reason)) between 10 and 500),
  cancelled_by uuid references public.profiles(id) on delete set null,
  cancelled_at timestamptz,
  is_test boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint sponsorship_commitments_po_kind_chk check ((commitment_type = 'PO') = (po_kind is not null)),
  constraint sponsorship_commitments_dates_chk check (valid_until is null or issued_date is null or valid_until >= issued_date),
  constraint sponsorship_commitments_cancel_chk check ((status = 'cancelled') = (cancellation_reason is not null and cancelled_at is not null))
);

create table if not exists public.sponsorship_commitment_quotations (
  commitment_id uuid not null references public.sponsorship_commitments(id) on delete restrict,
  quotation_id uuid not null references public.sales_quotations(id) on delete restrict,
  expected_amount numeric(12,2) check (expected_amount is null or expected_amount >= 0),
  linked_by uuid references public.profiles(id) on delete set null,
  linked_at timestamptz not null default now(),
  primary key (commitment_id, quotation_id)
);

-- Every FK used in a filter is indexed (CLAUDE.md section 13).
create unique index if not exists uq_sponsorship_commitments_dedupe
  on public.sponsorship_commitments (commitment_type, sponsor_name_norm, reference_norm) where status <> 'cancelled';
create index if not exists idx_sponsorship_commitments_company on public.sponsorship_commitments (sponsor_company_id);
create index if not exists idx_sponsorship_commitments_status on public.sponsorship_commitments (status) where not is_test;
create index if not exists idx_sponsorship_commitment_quotations_quotation on public.sponsorship_commitment_quotations (quotation_id);
create index if not exists idx_sponsorship_commitments_cancelled_by on public.sponsorship_commitments (cancelled_by);

-- 2. RLS: read = editor+ and sponsorships view (D1 v1.1 section 4; same shape as invoices_select). Read RPCs use the same
--    predicate so table and RPC reads agree. Writes: no policy, definer RPCs gated by app.can_module(...,'edit').
alter table public.sponsorship_commitments enable row level security;
alter table public.sponsorship_commitment_quotations enable row level security;
revoke all on table public.sponsorship_commitments, public.sponsorship_commitment_quotations from public, anon, authenticated;
grant select on table public.sponsorship_commitments, public.sponsorship_commitment_quotations to authenticated;

drop policy if exists sponsorship_commitments_select on public.sponsorship_commitments;
create policy sponsorship_commitments_select on public.sponsorship_commitments
  for select to authenticated using (app.has_min_role('editor'::public.user_role) and app.has_any_module_access(array['sponsorships'], 'view'));
drop policy if exists sponsorship_commitment_quotations_select on public.sponsorship_commitment_quotations;
create policy sponsorship_commitment_quotations_select on public.sponsorship_commitment_quotations
  for select to authenticated using (app.has_min_role('editor'::public.user_role) and app.has_any_module_access(array['sponsorships'], 'view'));

-- 3. Audit triggers (CLAUDE.md section 11 rule 7) ------------------------------------------------------------------
drop trigger if exists trg_sponsorship_commitments_audit on public.sponsorship_commitments;
create trigger trg_sponsorship_commitments_audit after insert or delete or update on public.sponsorship_commitments
  for each row execute function app.audit_trigger();
drop trigger if exists trg_sponsorship_commitment_quotations_audit on public.sponsorship_commitment_quotations;
create trigger trg_sponsorship_commitment_quotations_audit after insert or delete or update on public.sponsorship_commitment_quotations
  for each row execute function app.audit_trigger();

-- 4. Sales activity types (A-2): add two types, guarded on the pinned definition -----------------------------------
do $d1b_chk$
declare v_def text; v_new text;
begin
  select pg_get_constraintdef(k.oid) into v_def from pg_constraint k
   where k.conrelid = 'public.sales_activity'::regclass and k.conname = 'sales_activity_type_check';
  if md5(v_def) = '8a2998fce1a1692375a237ce8bfef052' then
    v_new := replace(v_def, '''contact_details_updated''::text])',
                     '''contact_details_updated''::text, ''sponsorship_linked''::text, ''sponsorship_unlinked''::text])');
    if v_new = v_def then
      raise exception 'd1b_activity_check_rewrite_failed' using errcode = 'P0001';
    end if;
    execute 'alter table public.sales_activity drop constraint sales_activity_type_check';
    execute 'alter table public.sales_activity add constraint sales_activity_type_check ' || v_new;
  end if;
end
$d1b_chk$;

-- 5. RPCs ---------------------------------------------------------------------------------------------------------
-- Error convention (Q0/Q1): gate first 42501 'forbidden' -> P0001 'invalid_input:<field>' -> P0001 state code.

create or replace function public.create_sponsorship_commitment(p jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
  v_key text;
  v_type text; v_po_kind text; v_kind text; v_company uuid; v_name text; v_reg text; v_ref text;
  v_issued date; v_valid date; v_limit numeric; v_notes text; v_test boolean;
  v_id uuid;
begin
  if v_actor is null or not coalesce(app.can_module('sponsorships', 'edit'), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'invalid_input:payload' using errcode = 'P0001';
  end if;
  for v_key in select jsonb_object_keys(p) loop
    if v_key not in ('commitment_type', 'po_kind', 'sponsor_kind', 'sponsor_company_id', 'sponsor_name',
                     'sponsor_registration_no', 'reference_no', 'issued_date', 'valid_until', 'amount_limit', 'notes', 'is_test') then
      raise exception 'invalid_input:%', v_key using errcode = 'P0001';
    end if;
  end loop;

  v_type := p ->> 'commitment_type';
  if v_type is null or v_type not in ('LO', 'PO', 'HRD_GRANT') then raise exception 'invalid_input:commitment_type' using errcode = 'P0001'; end if;
  v_po_kind := nullif(btrim(p ->> 'po_kind'), '');
  if (v_type = 'PO') <> (v_po_kind is not null) or (v_po_kind is not null and v_po_kind not in ('purchase_order', 'local_order')) then
    raise exception 'invalid_input:po_kind' using errcode = 'P0001';
  end if;
  v_kind := p ->> 'sponsor_kind';
  if v_kind is null or v_kind not in ('customer', 'employer', 'third_party', 'government', 'hrd_corp') then
    raise exception 'invalid_input:sponsor_kind' using errcode = 'P0001';
  end if;
  v_name := btrim(coalesce(p ->> 'sponsor_name', ''));
  if char_length(v_name) not between 2 and 200 then raise exception 'invalid_input:sponsor_name' using errcode = 'P0001'; end if;
  v_reg := nullif(btrim(coalesce(p ->> 'sponsor_registration_no', '')), '');
  if v_reg is not null and char_length(v_reg) > 50 then raise exception 'invalid_input:sponsor_registration_no' using errcode = 'P0001'; end if;
  v_ref := btrim(coalesce(p ->> 'reference_no', ''));
  if char_length(v_ref) not between 1 and 100 then raise exception 'invalid_input:reference_no' using errcode = 'P0001'; end if;
  begin
    v_company := nullif(p ->> 'sponsor_company_id', '')::uuid;
    v_issued := nullif(p ->> 'issued_date', '')::date;
    v_valid := nullif(p ->> 'valid_until', '')::date;
    v_limit := nullif(p ->> 'amount_limit', '')::numeric;
    v_test := coalesce((p ->> 'is_test')::boolean, false);
  exception when others then
    raise exception 'invalid_input:format' using errcode = 'P0001';
  end;
  if v_valid is not null and v_issued is not null and v_valid < v_issued then raise exception 'invalid_input:valid_until' using errcode = 'P0001'; end if;
  if v_limit is not null and (v_limit < 0 or v_limit >= 10000000000 or v_limit <> round(v_limit, 2)) then
    raise exception 'invalid_input:amount_limit' using errcode = 'P0001';
  end if;
  v_notes := nullif(btrim(coalesce(p ->> 'notes', '')), '');
  if v_notes is not null and char_length(v_notes) > 2000 then raise exception 'invalid_input:notes' using errcode = 'P0001'; end if;
  -- A-3: an existing, live company only; D1 never creates companies.
  if v_company is not null and not exists (select 1 from public.companies c where c.id = v_company and c.deleted_at is null) then
    raise exception 'invalid_input:sponsor_company_id' using errcode = 'P0001';
  end if;

  begin
    insert into public.sponsorship_commitments (commitment_type, po_kind, sponsor_kind, sponsor_company_id, sponsor_name,
      sponsor_registration_no, reference_no, issued_date, valid_until, amount_limit, notes, is_test, created_by, updated_by)
    values (v_type, v_po_kind, v_kind, v_company, v_name, v_reg, v_ref, v_issued, v_valid, v_limit, v_notes, v_test, v_actor, v_actor)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'duplicate_commitment' using errcode = 'P0001';
  end;

  select pr.email into v_email from public.profiles pr where pr.id = v_actor;
  perform public.log_event_as_service(v_actor, v_email, 'create', 'sponsorship_commitments', v_id::text,
    'sponsorship commitment created', jsonb_build_object('commitment_type', v_type));
  return jsonb_build_object('id', v_id, 'status', 'active');
end;
$$;

create or replace function public.update_sponsorship_commitment(p_id uuid, p jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
  v_key text;
  v_c record;
  v_frozen boolean;
  v_valid date; v_limit numeric; v_company uuid; v_issued date;
begin
  if v_actor is null or not coalesce(app.can_module('sponsorships', 'edit'), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null or p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'invalid_input:payload' using errcode = 'P0001';
  end if;
  for v_key in select jsonb_object_keys(p) loop
    if v_key not in ('commitment_type', 'po_kind', 'sponsor_kind', 'sponsor_company_id', 'sponsor_name',
                     'sponsor_registration_no', 'reference_no', 'issued_date', 'valid_until', 'amount_limit', 'notes') then
      raise exception 'invalid_input:%', v_key using errcode = 'P0001';
    end if;
  end loop;

  -- Explicit column list into a record: fields bind by name, never by column ordinal (G2-0 C-3).
  select c.status, c.commitment_type, c.po_kind, c.sponsor_kind, c.sponsor_company_id, c.sponsor_name,
         c.sponsor_registration_no, c.reference_no, c.issued_date, c.valid_until, c.amount_limit, c.notes
    into v_c
    from public.sponsorship_commitments c where c.id = p_id for update;
  if not found then raise exception 'commitment_not_found' using errcode = 'P0001'; end if;
  if v_c.status <> 'active' then raise exception 'commitment_not_active' using errcode = 'P0001'; end if;

  -- Frozen once any invoice of a linked quotation has left draft. Status, not payment_block_snapshot, because
  -- invoices issued before B2 have no snapshot; a cancelled draft also freezes (conservative).
  select exists (select 1 from public.sponsorship_commitment_quotations l
                 join public.invoices i on i.quotation_id = l.quotation_id
                 where l.commitment_id = p_id and i.status <> 'draft') into v_frozen;
  if v_frozen and exists (select 1 from jsonb_object_keys(p) k where k not in ('notes', 'valid_until')) then
    raise exception 'commitment_frozen' using errcode = 'P0001';
  end if;

  if p ? 'commitment_type' then v_c.commitment_type := p ->> 'commitment_type'; end if;
  if p ? 'po_kind' then v_c.po_kind := nullif(btrim(coalesce(p ->> 'po_kind', '')), ''); end if;
  if p ? 'sponsor_kind' then v_c.sponsor_kind := p ->> 'sponsor_kind'; end if;
  if p ? 'sponsor_name' then v_c.sponsor_name := btrim(coalesce(p ->> 'sponsor_name', '')); end if;
  if p ? 'sponsor_registration_no' then v_c.sponsor_registration_no := nullif(btrim(coalesce(p ->> 'sponsor_registration_no', '')), ''); end if;
  if p ? 'reference_no' then v_c.reference_no := btrim(coalesce(p ->> 'reference_no', '')); end if;
  if p ? 'notes' then v_c.notes := nullif(btrim(coalesce(p ->> 'notes', '')), ''); end if;
  begin
    if p ? 'sponsor_company_id' then v_c.sponsor_company_id := nullif(p ->> 'sponsor_company_id', '')::uuid; end if;
    if p ? 'issued_date' then v_c.issued_date := nullif(p ->> 'issued_date', '')::date; end if;
    if p ? 'valid_until' then v_c.valid_until := nullif(p ->> 'valid_until', '')::date; end if;
    if p ? 'amount_limit' then v_c.amount_limit := nullif(p ->> 'amount_limit', '')::numeric; end if;
  exception when others then
    raise exception 'invalid_input:format' using errcode = 'P0001';
  end;

  if v_c.commitment_type is null or v_c.commitment_type not in ('LO', 'PO', 'HRD_GRANT') then raise exception 'invalid_input:commitment_type' using errcode = 'P0001'; end if;
  if (v_c.commitment_type = 'PO') <> (v_c.po_kind is not null) or (v_c.po_kind is not null and v_c.po_kind not in ('purchase_order', 'local_order')) then
    raise exception 'invalid_input:po_kind' using errcode = 'P0001';
  end if;
  if v_c.sponsor_kind is null or v_c.sponsor_kind not in ('customer', 'employer', 'third_party', 'government', 'hrd_corp') then
    raise exception 'invalid_input:sponsor_kind' using errcode = 'P0001';
  end if;
  if char_length(v_c.sponsor_name) not between 2 and 200 then raise exception 'invalid_input:sponsor_name' using errcode = 'P0001'; end if;
  if v_c.sponsor_registration_no is not null and char_length(v_c.sponsor_registration_no) > 50 then raise exception 'invalid_input:sponsor_registration_no' using errcode = 'P0001'; end if;
  if char_length(v_c.reference_no) not between 1 and 100 then raise exception 'invalid_input:reference_no' using errcode = 'P0001'; end if;
  if v_c.valid_until is not null and v_c.issued_date is not null and v_c.valid_until < v_c.issued_date then raise exception 'invalid_input:valid_until' using errcode = 'P0001'; end if;
  if v_c.amount_limit is not null and (v_c.amount_limit < 0 or v_c.amount_limit >= 10000000000 or v_c.amount_limit <> round(v_c.amount_limit, 2)) then
    raise exception 'invalid_input:amount_limit' using errcode = 'P0001';
  end if;
  if v_c.notes is not null and char_length(v_c.notes) > 2000 then raise exception 'invalid_input:notes' using errcode = 'P0001'; end if;
  if p ? 'sponsor_company_id' and v_c.sponsor_company_id is not null
     and not exists (select 1 from public.companies c where c.id = v_c.sponsor_company_id and c.deleted_at is null) then
    raise exception 'invalid_input:sponsor_company_id' using errcode = 'P0001';
  end if;

  begin
    update public.sponsorship_commitments c
       set commitment_type = v_c.commitment_type, po_kind = v_c.po_kind, sponsor_kind = v_c.sponsor_kind,
           sponsor_company_id = v_c.sponsor_company_id, sponsor_name = v_c.sponsor_name,
           sponsor_registration_no = v_c.sponsor_registration_no, reference_no = v_c.reference_no,
           issued_date = v_c.issued_date, valid_until = v_c.valid_until, amount_limit = v_c.amount_limit,
           notes = v_c.notes, updated_by = v_actor, updated_at = now()
     where c.id = p_id;
  exception when unique_violation then
    raise exception 'duplicate_commitment' using errcode = 'P0001';
  end;

  select pr.email into v_email from public.profiles pr where pr.id = v_actor;
  perform public.log_event_as_service(v_actor, v_email, 'update', 'sponsorship_commitments', p_id::text,
    'sponsorship commitment updated', jsonb_build_object('op', 'update', 'frozen', v_frozen));
  return jsonb_build_object('id', p_id, 'status', 'active', 'frozen', v_frozen);
end;
$$;

create or replace function public.link_commitment_to_quotation(p_commitment_id uuid, p_quotation_id uuid, p_expected_amount numeric default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
  v_inv_id uuid;
  v_inv_status text;
  v_q record;
  v_c record;
  v_lead uuid;
begin
  if v_actor is null or not coalesce(app.can_module('sponsorships', 'edit'), false)
     or not coalesce(app.can_module('sales_quotations', 'view'), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_commitment_id is null or p_quotation_id is null then
    raise exception 'invalid_input:id' using errcode = 'P0001';
  end if;
  if p_expected_amount is not null and (p_expected_amount < 0 or p_expected_amount >= 10000000000 or p_expected_amount <> round(p_expected_amount, 2)) then
    raise exception 'invalid_input:expected_amount' using errcode = 'P0001';
  end if;

  -- Lock order invoice -> quotation -> commitment (A-1).
  select i.id into v_inv_id from public.invoices i where i.quotation_id = p_quotation_id for update;
  select q.id, q.status, q.is_test, q.opportunity_id into v_q from public.sales_quotations q where q.id = p_quotation_id for update;
  if not found then raise exception 'quotation_not_found' using errcode = 'P0001'; end if;
  -- E-4 (Website section 1019): an invoice created after the first lookup was never locked here. Refuse instead of
  -- locking it after the quotation (that order could deadlock), so Issue can never freeze around this change.
  if v_inv_id is null and exists (select 1 from public.invoices i where i.quotation_id = p_quotation_id) then
    raise exception 'invoice_created_concurrently' using errcode = 'P0001';
  end if;
  select c.id, c.status, c.is_test into v_c from public.sponsorship_commitments c where c.id = p_commitment_id for share;
  if not found then raise exception 'commitment_not_found' using errcode = 'P0001'; end if;

  -- Re-check after the locks: an invoice may have been created or issued meanwhile.
  select i.status into v_inv_status from public.invoices i where i.quotation_id = p_quotation_id;
  if v_inv_status is not null and v_inv_status <> 'draft' then
    raise exception 'invoice_already_issued' using errcode = 'P0001';
  end if;
  if v_q.status not in ('draft', 'sent', 'accepted') then raise exception 'quotation_not_linkable' using errcode = 'P0001'; end if;
  if v_c.status <> 'active' then raise exception 'commitment_not_active' using errcode = 'P0001'; end if;
  if v_c.is_test <> v_q.is_test then raise exception 'commitment_test_mismatch' using errcode = 'P0001'; end if;
  if exists (select 1 from public.sponsorship_commitment_quotations l
             where l.commitment_id = p_commitment_id and l.quotation_id = p_quotation_id) then
    raise exception 'already_linked' using errcode = 'P0001';
  end if;

  insert into public.sponsorship_commitment_quotations (commitment_id, quotation_id, expected_amount, linked_by)
  values (p_commitment_id, p_quotation_id, p_expected_amount, v_actor);

  select o.lead_metadata_id into v_lead from public.sales_opportunities o where o.id = v_q.opportunity_id;
  if v_lead is not null then
    -- Minimum data: no amount and no sponsor name in the timeline (A-2).
    insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id, metadata)
    values (v_lead, v_q.opportunity_id, p_quotation_id, 'sponsorship_linked', 'Sponsorship reference linked', v_actor,
            jsonb_build_object('commitment_id', p_commitment_id));
  end if;

  select pr.email into v_email from public.profiles pr where pr.id = v_actor;
  perform public.log_event_as_service(v_actor, v_email, 'update', 'sponsorship_commitments', p_commitment_id::text,
    'sponsorship commitment linked', jsonb_build_object('op', 'link', 'quotation_id', p_quotation_id));
  return jsonb_build_object('status', 'linked', 'commitment_id', p_commitment_id, 'quotation_id', p_quotation_id);
end;
$$;

create or replace function public.unlink_commitment_from_quotation(p_commitment_id uuid, p_quotation_id uuid, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
  v_inv_id uuid;
  v_inv_status text;
  v_q record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_release boolean;
  v_lead uuid;
begin
  if v_actor is null or not coalesce(app.can_module('sponsorships', 'edit'), false)
     or not coalesce(app.can_module('sales_quotations', 'view'), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_commitment_id is null or p_quotation_id is null then
    raise exception 'invalid_input:id' using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) not between 10 and 500 then
    raise exception 'invalid_input:reason' using errcode = 'P0001';
  end if;

  select i.id into v_inv_id from public.invoices i where i.quotation_id = p_quotation_id for update;
  select q.id, q.status, q.opportunity_id, q.void_and_revise_invoice_id into v_q
    from public.sales_quotations q where q.id = p_quotation_id for update;
  if not found then raise exception 'quotation_not_found' using errcode = 'P0001'; end if;
  -- E-4 (Website section 1019): an invoice created after the first lookup was never locked here. Refuse instead of
  -- locking it after the quotation (that order could deadlock), so Issue can never freeze around this change.
  if v_inv_id is null and exists (select 1 from public.invoices i where i.quotation_id = p_quotation_id) then
    raise exception 'invoice_created_concurrently' using errcode = 'P0001';
  end if;
  perform 1 from public.sponsorship_commitments c where c.id = p_commitment_id for share;
  if not found then raise exception 'commitment_not_found' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.sponsorship_commitment_quotations l
                 where l.commitment_id = p_commitment_id and l.quotation_id = p_quotation_id) then
    raise exception 'not_linked' using errcode = 'P0001';
  end if;

  -- C537-3: a quotation cancelled by void & revise may release its links, with a reason, even though its invoice
  -- was issued. Otherwise the invoice must still be draft (re-checked after the locks).
  v_release := v_q.void_and_revise_invoice_id is not null;
  if v_release then
    if v_reason is null then raise exception 'invalid_input:reason' using errcode = 'P0001'; end if;
  else
    select i.status into v_inv_status from public.invoices i where i.quotation_id = p_quotation_id;
    if v_inv_status is not null and v_inv_status <> 'draft' then
      raise exception 'invoice_already_issued' using errcode = 'P0001';
    end if;
  end if;

  delete from public.sponsorship_commitment_quotations l
   where l.commitment_id = p_commitment_id and l.quotation_id = p_quotation_id;

  select o.lead_metadata_id into v_lead from public.sales_opportunities o where o.id = v_q.opportunity_id;
  if v_lead is not null then
    insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id, metadata)
    values (v_lead, v_q.opportunity_id, p_quotation_id, 'sponsorship_unlinked', 'Sponsorship reference unlinked', v_actor,
            jsonb_build_object('commitment_id', p_commitment_id, 'release_after_void_and_revise', v_release));
  end if;

  select pr.email into v_email from public.profiles pr where pr.id = v_actor;
  perform public.log_event_as_service(v_actor, v_email, 'update', 'sponsorship_commitments', p_commitment_id::text,
    'sponsorship commitment unlinked', jsonb_build_object('op', 'unlink', 'quotation_id', p_quotation_id,
      'release_after_void_and_revise', v_release, 'reason_given', v_reason is not null));
  return jsonb_build_object('status', 'unlinked', 'commitment_id', p_commitment_id, 'quotation_id', p_quotation_id);
end;
$$;

create or replace function public.close_sponsorship_commitment(p_id uuid, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
  v_status text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_actor is null or not coalesce(app.can_module('sponsorships', 'edit'), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null then raise exception 'invalid_input:id' using errcode = 'P0001'; end if;
  if v_reason is not null and char_length(v_reason) > 500 then raise exception 'invalid_input:reason' using errcode = 'P0001'; end if;
  select c.status into v_status from public.sponsorship_commitments c where c.id = p_id for update;
  if not found then raise exception 'commitment_not_found' using errcode = 'P0001'; end if;
  if v_status <> 'active' then raise exception 'commitment_not_active' using errcode = 'P0001'; end if;
  update public.sponsorship_commitments c set status = 'closed', updated_by = v_actor, updated_at = now() where c.id = p_id;
  select pr.email into v_email from public.profiles pr where pr.id = v_actor;
  perform public.log_event_as_service(v_actor, v_email, 'update', 'sponsorship_commitments', p_id::text,
    'sponsorship commitment closed', jsonb_build_object('op', 'close', 'reason_given', v_reason is not null));
  return jsonb_build_object('id', p_id, 'status', 'closed');
end;
$$;

create or replace function public.cancel_sponsorship_commitment(p_id uuid, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
  v_status text;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  -- D-PD-8: admin and sponsorships edit.
  if v_actor is null or not coalesce(app.has_min_role('admin'::public.user_role), false)
     or not coalesce(app.can_module('sponsorships', 'edit'), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null then raise exception 'invalid_input:id' using errcode = 'P0001'; end if;
  if char_length(v_reason) not between 10 and 500 then raise exception 'invalid_input:reason' using errcode = 'P0001'; end if;
  select c.status into v_status from public.sponsorship_commitments c where c.id = p_id for update;
  if not found then raise exception 'commitment_not_found' using errcode = 'P0001'; end if;
  if v_status not in ('active', 'closed') then raise exception 'commitment_not_cancellable' using errcode = 'P0001'; end if;
  -- Release 2 (D1-pay) adds the commitment_has_payments check here. Existing invoice snapshots never change.
  update public.sponsorship_commitments c
     set status = 'cancelled', cancellation_reason = v_reason, cancelled_by = v_actor, cancelled_at = now(),
         updated_by = v_actor, updated_at = now()
   where c.id = p_id;
  select pr.email into v_email from public.profiles pr where pr.id = v_actor;
  perform public.log_event_as_service(v_actor, v_email, 'update', 'sponsorship_commitments', p_id::text,
    'sponsorship commitment cancelled', jsonb_build_object('op', 'cancel'));
  return jsonb_build_object('id', p_id, 'status', 'cancelled');
end;
$$;

create or replace function public.list_sponsorship_commitments(p_filter jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_f jsonb := coalesce(p_filter, '{}'::jsonb);
  v_search text;
  v_status text := nullif(v_f ->> 'status', '');
  v_type text := nullif(v_f ->> 'commitment_type', '');
  v_quotation uuid;
  v_include_test boolean;
  v_limit int;
  v_offset int;
  v_items jsonb;
  v_total bigint;
begin
  if auth.uid() is null or not (coalesce(app.has_min_role('editor'::public.user_role), false)
                               and coalesce(app.has_any_module_access(array['sponsorships'], 'view'), false)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(v_f) <> 'object' then raise exception 'invalid_input:filter' using errcode = 'P0001'; end if;
  begin
    v_quotation := nullif(v_f ->> 'quotation_id', '')::uuid;
    v_include_test := coalesce((v_f ->> 'include_test')::boolean, false);
    v_limit := least(greatest(coalesce((v_f ->> 'limit')::int, 50), 1), 100);
    v_offset := greatest(coalesce((v_f ->> 'offset')::int, 0), 0);
  exception when others then
    raise exception 'invalid_input:filter' using errcode = 'P0001';
  end;
  if v_status is not null and v_status not in ('active', 'closed', 'cancelled') then raise exception 'invalid_input:status' using errcode = 'P0001'; end if;
  if v_type is not null and v_type not in ('LO', 'PO', 'HRD_GRANT') then raise exception 'invalid_input:commitment_type' using errcode = 'P0001'; end if;
  -- Same sanitising as the existing pickers: PostgREST/LIKE structural characters become spaces.
  v_search := nullif(btrim(regexp_replace(left(coalesce(v_f ->> 'search', ''), 100), '[%_,()\\]', ' ', 'g')), '');

  with base as (
    select c.* from public.sponsorship_commitments c
    where (v_include_test or not c.is_test)
      and (v_status is null or c.status = v_status)
      and (v_type is null or c.commitment_type = v_type)
      and (v_quotation is null or exists (select 1 from public.sponsorship_commitment_quotations l
                                          where l.commitment_id = c.id and l.quotation_id = v_quotation))
      and (v_search is null or c.sponsor_name ilike '%' || v_search || '%' or c.reference_no ilike '%' || v_search || '%')
  )
  select (select count(*) from base),
         coalesce((select jsonb_agg(to_jsonb(x) - 'reference_norm' - 'sponsor_name_norm' order by x.created_at desc, x.id)
                   from (select b.*,
                                (select l.expected_amount from public.sponsorship_commitment_quotations l
                                 where v_quotation is not null and l.commitment_id = b.id and l.quotation_id = v_quotation) as link_expected_amount
                         from base b order by b.created_at desc, b.id limit v_limit offset v_offset) x), '[]'::jsonb)
    into v_total, v_items;
  return jsonb_build_object('total', v_total, 'items', v_items);
end;
$$;

-- A-4 / D1-R: read-only usage, computed at read time; never blocks a write.
create or replace function public.get_sponsorship_commitment_usage(p_commitment_ids uuid[], p_include_test boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not (coalesce(app.has_min_role('editor'::public.user_role), false)
                               and coalesce(app.has_any_module_access(array['sponsorships'], 'view'), false)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_commitment_ids is null or cardinality(p_commitment_ids) = 0 or cardinality(p_commitment_ids) > 200 then
    raise exception 'invalid_input:commitment_ids' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'commitment_id', c.id,
             'amount_limit', c.amount_limit,
             'expected_total', (select sum(l.expected_amount) from public.sponsorship_commitment_quotations l
                                join public.sales_quotations q on q.id = l.quotation_id
                                where l.commitment_id = c.id and q.status <> 'cancelled'),
             'linked_quotations', (select count(*) from public.sponsorship_commitment_quotations l
                                   join public.sales_quotations q on q.id = l.quotation_id
                                   where l.commitment_id = c.id and q.status <> 'cancelled'),
             -- Release 1: payer data does not exist yet (D1-pay adds invoice_payments.sponsorship_commitment_id).
             'payments_total', null,
             'payments_status', 'no_payer_data') order by c.id)
    from public.sponsorship_commitments c
    where c.id = any (p_commitment_ids) and (p_include_test or not c.is_test)), '[]'::jsonb);
end;
$$;

do $d1b_acl$
declare v_sig text;
begin
  foreach v_sig in array array[
    'public.create_sponsorship_commitment(jsonb)', 'public.update_sponsorship_commitment(uuid,jsonb)',
    'public.link_commitment_to_quotation(uuid,uuid,numeric)', 'public.unlink_commitment_from_quotation(uuid,uuid,text)',
    'public.close_sponsorship_commitment(uuid,text)', 'public.cancel_sponsorship_commitment(uuid,text)',
    'public.list_sponsorship_commitments(jsonb)', 'public.get_sponsorship_commitment_usage(uuid[],boolean)'] loop
    execute format('alter function %s owner to postgres', v_sig);
    execute format('revoke all on function %s from public, anon, authenticated, service_role', v_sig);
    execute format('grant execute on function %s to authenticated', v_sig);
  end loop;
end
$d1b_acl$;

do $d1b_post$
declare v_bad text;
begin
  select string_agg(s.sig, ', ') into v_bad
  from (values
    ('public.create_sponsorship_commitment(jsonb)', '08751321149db93bca520a8622eecc98'),
    ('public.update_sponsorship_commitment(uuid,jsonb)', 'e045d72038d4ab78a29581338ac5d027'),
    ('public.link_commitment_to_quotation(uuid,uuid,numeric)', '950fa3253a2a2993ba88bf5e85de56e1'),
    ('public.unlink_commitment_from_quotation(uuid,uuid,text)', '1e63e1a6363238067af8ddd4cc5102c9'),
    ('public.close_sponsorship_commitment(uuid,text)', 'c4e87570c673f79abc6e229bf2e1231e'),
    ('public.cancel_sponsorship_commitment(uuid,text)', '271bfb4f764f1a672a948a6f23154541'),
    ('public.list_sponsorship_commitments(jsonb)', 'e8d60fcc644c41dd08e06249b68c5549'),
    ('public.get_sponsorship_commitment_usage(uuid[],boolean)', '437727179fb879667a58bad5589163fe')) as s(sig, md5)
  left join pg_proc p on p.oid = to_regprocedure(s.sig)
  where p.oid is null or md5(pg_get_functiondef(p.oid)) <> s.md5 or not p.prosecdef
     or pg_get_userbyid(p.proowner) <> 'postgres' or p.proconfig is distinct from array['search_path=""']
     or has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute');
  if v_bad is not null then
    raise exception 'd1b_postcondition_failed: functions %', v_bad using errcode = 'P0001';
  end if;
  if (select md5(pg_get_constraintdef(k.oid)) from pg_constraint k
      where k.conrelid = 'public.sales_activity'::regclass and k.conname = 'sales_activity_type_check') <> '74f21215883482b968cd5715944f0b8e' then
    raise exception 'd1b_postcondition_failed: sales_activity_type_check' using errcode = 'P0001';
  end if;
  if has_table_privilege('authenticated', 'public.sponsorship_commitments', 'insert')
     or has_table_privilege('authenticated', 'public.sponsorship_commitments', 'update')
     or has_table_privilege('authenticated', 'public.sponsorship_commitments', 'delete')
     or has_table_privilege('authenticated', 'public.sponsorship_commitment_quotations', 'insert')
     or has_table_privilege('authenticated', 'public.sponsorship_commitment_quotations', 'update')
     or has_table_privilege('authenticated', 'public.sponsorship_commitment_quotations', 'delete')
     or has_table_privilege('anon', 'public.sponsorship_commitments', 'select')
     or has_table_privilege('anon', 'public.sponsorship_commitment_quotations', 'select') then
    raise exception 'd1b_postcondition_failed: table privileges' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public'
        and tablename in ('sponsorship_commitments', 'sponsorship_commitment_quotations')) <> 2
     or (select count(*) from pg_policies where schemaname = 'public'
        and tablename in ('sponsorship_commitments', 'sponsorship_commitment_quotations') and cmd <> 'SELECT') <> 0
     or not (select relrowsecurity from pg_class where oid = 'public.sponsorship_commitments'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.sponsorship_commitment_quotations'::regclass) then
    raise exception 'd1b_postcondition_failed: RLS' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_trigger where not tgisinternal and tgfoid = 'app.audit_trigger()'::regprocedure
        and tgrelid in ('public.sponsorship_commitments'::regclass, 'public.sponsorship_commitment_quotations'::regclass)) <> 2 then
    raise exception 'd1b_postcondition_failed: audit triggers' using errcode = 'P0001';
  end if;
end
$d1b_post$;
