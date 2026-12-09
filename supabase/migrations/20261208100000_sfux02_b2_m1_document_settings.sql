-- SF-UX02 B2-M1: versioned Document Settings (D-B2-1..D-B2-4, D-B2-9).
-- Approval: OWNER-CRM-SFUX02-B2-DECISIONS-20261208 (GO-B2-LOCAL only). LOCAL FILE ONLY until a separate GO-B2-STAGING /
-- GO-B2-PROD. No existing table, row, function or grant is changed by this file.
-- Adds:
--   * public.document_settings_versions: append-only (UPDATE/DELETE/TRUNCATE rejected by trigger); the active version is
--     the highest version_no. Readable by an active Super Admin only (RLS); never written directly by any role: the only
--     write path is public.save_document_settings_version.
--   * integrity_salt is forced here to 32 random bytes on every insert (N314-1); it never leaves this table.
--   * app.audit_document_settings_version(): one MASKED audit_logs row per saved version (D-B2-4 amended, N314-4):
--     version, actor, time, fields changed and, per account, bank code, last four digits, digit count, flags and the QR
--     key, plus one salted sha256 over all accounts. No full account number and no salt is ever written to audit_logs.
--     app.audit_trigger is deliberately NOT attached to this table, and the RPC does not call log_event (N314-10).
--   * public.save_document_settings_version(...): Super Admin only; validates before insert (P0001
--     'invalid_document_settings', DETAIL = a field code only, never a value).
--   * public.get_document_defaults(): days and texts only (no bank field), for quotation/invoice staff; with no saved
--     version it returns the B1 constants byte for byte (AC-24).
-- Rollback: docs/security/crm-rbac/20261208100000_sfux02_b2_m1_document_settings.rollback.sql.

set local lock_timeout = '5s';

do $b2m1_pre$
begin
  if to_regclass('public.document_settings_versions') is not null
     or to_regprocedure('public.save_document_settings_version(integer,integer,text,integer,text,jsonb,boolean,text)') is not null
     or to_regprocedure('public.get_document_defaults()') is not null
     or to_regprocedure('app.document_settings_versions_before_insert()') is not null
     or to_regprocedure('app.reject_document_settings_mutation()') is not null
     or to_regprocedure('app.audit_document_settings_version()') is not null
     or to_regprocedure('app.document_settings_text_leaks_account(text,text[])') is not null then
    raise exception 'b2_m1_precondition_failed: document settings objects already exist - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('extensions.gen_random_bytes(integer)') is null
     or to_regprocedure('app.is_super_admin()') is null
     or to_regprocedure('app.can_module(text,text)') is null
     or to_regclass('public.audit_logs') is null
     or not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'audit_action' and e.enumlabel = 'create')
     or not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'audit_action' and e.enumlabel = 'update') then
    raise exception 'b2_m1_precondition_failed: a required extension, helper or audit label is missing - nothing changed' using errcode = 'P0001';
  end if;
  -- The generic audit trigger must not already be attached to a table of this name (N314-10).
  if exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
               where c.relname = 'document_settings_versions' and not t.tgisinternal) then
    raise exception 'b2_m1_precondition_failed: unexpected trigger - nothing changed' using errcode = 'P0001';
  end if;
end;
$b2m1_pre$;

create table if not exists public.document_settings_versions (
  id uuid primary key default gen_random_uuid(),
  version_no integer not null unique check (version_no >= 1),
  quotation_validity_days integer not null check (quotation_validity_days between 1 and 365),
  quotation_default_terms text not null check (char_length(btrim(quotation_default_terms)) between 1 and 3000),
  invoice_due_days integer not null check (invoice_due_days between 1 and 90),
  invoice_default_payment_terms text not null check (char_length(btrim(invoice_default_payment_terms)) between 1 and 3000),
  bank_accounts jsonb not null default '[]'::jsonb
    check (jsonb_typeof(bank_accounts) = 'array' and jsonb_array_length(bank_accounts) <= 2),
  owner_attested boolean not null default false,
  change_reason text not null check (char_length(btrim(change_reason)) between 5 and 500),
  integrity_salt bytea not null check (octet_length(integrity_salt) = 32),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists document_settings_versions_created_by_idx on public.document_settings_versions (created_by);

comment on table public.document_settings_versions is 'SF-UX02 B2: append-only Document Settings versions; the active version is max(version_no). Super Admin read only; written only by public.save_document_settings_version. Full account numbers live here and in issued invoice payment_block_snapshot only (D-B2-4).';

alter table public.document_settings_versions enable row level security;

revoke all on table public.document_settings_versions from public, anon, authenticated, service_role;
grant select on table public.document_settings_versions to authenticated;

create policy document_settings_versions_select on public.document_settings_versions
  for select to authenticated
  using ((select app.is_super_admin()));

-- N314-1: the salt is always server-generated; created_by is always the signed-in caller.
create function app.document_settings_versions_before_insert()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  new.integrity_salt := extensions.gen_random_bytes(32);
  new.created_by := auth.uid();
  new.created_at := now();
  return new;
end;
$function$;

create function app.reject_document_settings_mutation()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  raise exception 'document_settings_append_only' using errcode = 'P0001';
end;
$function$;

-- D-B2-4 (amended) / N314-4: the masked audit row. Canonical bytes = UTF-8 of jsonb_build_array(one fixed-key object
-- per account, in slot order)::text; the hash is sha256(salt || canonical bytes), hex.
create function app.audit_document_settings_version()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_prev public.document_settings_versions%rowtype;
  v_changed text[] := array[]::text[];
  v_banks jsonb;
  v_canonical jsonb;
  v_email text;
begin
  select * into v_prev from public.document_settings_versions s where s.version_no = new.version_no - 1;
  if v_prev.id is null then
    v_changed := array['quotation_validity_days', 'quotation_default_terms', 'invoice_due_days',
                       'invoice_default_payment_terms', 'bank_accounts', 'owner_attested'];
  else
    if new.quotation_validity_days is distinct from v_prev.quotation_validity_days then v_changed := v_changed || 'quotation_validity_days'; end if;
    if new.quotation_default_terms is distinct from v_prev.quotation_default_terms then v_changed := v_changed || 'quotation_default_terms'; end if;
    if new.invoice_due_days is distinct from v_prev.invoice_due_days then v_changed := v_changed || 'invoice_due_days'; end if;
    if new.invoice_default_payment_terms is distinct from v_prev.invoice_default_payment_terms then v_changed := v_changed || 'invoice_default_payment_terms'; end if;
    if new.bank_accounts is distinct from v_prev.bank_accounts then v_changed := v_changed || 'bank_accounts'; end if;
    if new.owner_attested is distinct from v_prev.owner_attested then v_changed := v_changed || 'owner_attested'; end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'bank_code', a.acct ->> 'bank_code',
           'last4', right(a.acct ->> 'account_number', 4),
           'digits_len', char_length(a.acct ->> 'account_number'),
           'show_on_payable', (a.acct ->> 'show_on_payable')::boolean,
           'qr_asset_key', a.acct ->> 'qr_asset_key',
           'qr_account_attested', (a.acct ->> 'qr_account_attested')::boolean) order by a.ord), '[]'::jsonb),
         coalesce(jsonb_agg(jsonb_build_object(
           'slot', a.ord,
           'bank_code', a.acct ->> 'bank_code',
           'bank_label', a.acct ->> 'bank_label',
           'account_holder', a.acct ->> 'account_holder',
           'account_number', a.acct ->> 'account_number',
           'show_on_payable', (a.acct ->> 'show_on_payable')::boolean,
           'qr_asset_key', a.acct ->> 'qr_asset_key',
           'qr_account_attested', (a.acct ->> 'qr_account_attested')::boolean) order by a.ord), '[]'::jsonb)
    into v_banks, v_canonical
  from jsonb_array_elements(new.bank_accounts) with ordinality as a(acct, ord);

  select p.email::text into v_email from public.profiles p where p.id = new.created_by;

  insert into public.audit_logs (actor_id, actor_email, action, entity_type, entity_id, summary, metadata)
  values (
    new.created_by, v_email,
    (case when v_prev.id is null then 'create' else 'update' end)::public.audit_action,
    'document_settings_versions', new.id::text,
    format('Document settings v%s saved', new.version_no),
    jsonb_build_object(
      'version_no', new.version_no,
      'fields_changed', to_jsonb(v_changed),
      'owner_attested', new.owner_attested,
      'bank_accounts', v_banks,
      'bank_integrity', encode(pg_catalog.sha256(new.integrity_salt || convert_to(v_canonical::text, 'UTF8')), 'hex')));
  return null;
end;
$function$;

-- N314-5: true when a free text holds an account number of this or the previous version. Digit groups may be split by
-- single spaces or hyphens ("5123 4567-8901"); the digits of each group are compared, so formatting does not hide it.
create function app.document_settings_text_leaks_account(p_text text, p_accounts text[])
 returns boolean
 language sql
 immutable
 set search_path to ''
as $function$
  select exists (
    select 1
    from regexp_matches(coalesce(p_text, ''), '[0-9](?:[ -]?[0-9])*', 'g') as m(grp)
    cross join unnest(coalesce(p_accounts, array[]::text[])) as acct(n)
    where acct.n is not null and char_length(acct.n) >= 8
      and position(acct.n in regexp_replace(m.grp[1], '[^0-9]', '', 'g')) > 0);
$function$;

create function public.save_document_settings_version(
  p_base_version integer,
  p_quotation_validity_days integer,
  p_quotation_default_terms text,
  p_invoice_due_days integer,
  p_invoice_default_payment_terms text,
  p_bank_accounts jsonb,
  p_owner_attested boolean,
  p_change_reason text)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_latest public.document_settings_versions%rowtype;
  v_latest_no integer;
  v_accounts jsonb := '[]'::jsonb;
  v_numbers text[] := array[]::text[];
  v_prev_numbers text[] := array[]::text[];
  v_codes text[] := array[]::text[];
  v_item jsonb;
  v_idx integer := 0;
  v_code text;
  v_label text;
  v_holder text;
  v_number text;
  v_prev_number text;
  v_prev_item jsonb;
  v_qr_attested boolean;
  v_qr_key text;
  v_new_no integer;
begin
  if auth.uid() is null or not app.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- One writer at a time; version_no is gap-free and the base-version check below is exact.
  lock table public.document_settings_versions in share row exclusive mode;
  select * into v_latest from public.document_settings_versions s order by s.version_no desc limit 1;
  v_latest_no := coalesce(v_latest.version_no, 0);
  if p_base_version is distinct from v_latest_no then
    raise exception 'stale_version' using errcode = 'P0001';
  end if;
  if v_latest.id is not null then
    select coalesce(array_agg(a ->> 'account_number'), array[]::text[]) into v_prev_numbers
    from jsonb_array_elements(v_latest.bank_accounts) a;
  end if;

  if p_quotation_validity_days is null or p_quotation_validity_days not between 1 and 365 then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'quotation_validity_days';
  end if;
  if p_invoice_due_days is null or p_invoice_due_days not between 1 and 90 then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'invoice_due_days';
  end if;
  if char_length(btrim(coalesce(p_quotation_default_terms, ''))) not between 1 and 3000 then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'quotation_default_terms';
  end if;
  if char_length(btrim(coalesce(p_invoice_default_payment_terms, ''))) not between 1 and 3000 then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'invoice_default_payment_terms';
  end if;
  if char_length(btrim(coalesce(p_change_reason, ''))) not between 5 and 500 then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'change_reason';
  end if;
  if btrim(p_change_reason) ~ '[0-9]{8,}' then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'change_reason';
  end if;
  if p_owner_attested is null then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'owner_attested';
  end if;
  if p_bank_accounts is null or jsonb_typeof(p_bank_accounts) <> 'array' or jsonb_array_length(p_bank_accounts) > 2 then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'bank_accounts';
  end if;
  if jsonb_array_length(p_bank_accounts) > 0 and p_owner_attested is not true then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'owner_attested';
  end if;

  for v_item in select a from jsonb_array_elements(p_bank_accounts) a loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'invalid_document_settings' using errcode = 'P0001', detail = format('bank_accounts.%s', v_idx);
    end if;
    v_code := v_item ->> 'bank_code';
    if v_code is null or v_code not in ('maybank', 'cimb') or v_code = any (v_codes) then
      raise exception 'invalid_document_settings' using errcode = 'P0001', detail = format('bank_accounts.%s.bank_code', v_idx);
    end if;
    v_codes := v_codes || v_code;
    v_label := btrim(coalesce(v_item ->> 'bank_label', ''));
    if char_length(v_label) not between 1 and 80 or v_label ~ '[0-9]{8,}' then
      raise exception 'invalid_document_settings' using errcode = 'P0001', detail = format('bank_accounts.%s.bank_label', v_idx);
    end if;
    v_holder := btrim(coalesce(v_item ->> 'account_holder', ''));
    if char_length(v_holder) not between 1 and 120 or v_holder ~ '[0-9]{8,}' then
      raise exception 'invalid_document_settings' using errcode = 'P0001', detail = format('bank_accounts.%s.account_holder', v_idx);
    end if;
    if jsonb_typeof(v_item -> 'show_on_payable') is distinct from 'boolean'
       or jsonb_typeof(v_item -> 'qr_account_attested') is distinct from 'boolean'
       or (v_item ? 'keep_current' and jsonb_typeof(v_item -> 'keep_current') <> 'boolean') then
      raise exception 'invalid_document_settings' using errcode = 'P0001', detail = format('bank_accounts.%s', v_idx);
    end if;

    -- The previous account of the same bank, if any.
    select a into v_prev_item from jsonb_array_elements(coalesce(v_latest.bank_accounts, '[]'::jsonb)) a
      where a ->> 'bank_code' = v_code limit 1;
    v_prev_number := v_prev_item ->> 'account_number';

    if coalesce((v_item ->> 'keep_current')::boolean, false) then
      -- N314-9: "keep current" copies the stored number server-side; the client never holds it.
      if v_prev_number is null then
        raise exception 'invalid_document_settings' using errcode = 'P0001', detail = format('bank_accounts.%s.account_number', v_idx);
      end if;
      v_number := v_prev_number;
    else
      v_number := v_item ->> 'account_number';
      if v_number is null or v_number !~ '^[0-9]{8,20}$' then
        raise exception 'invalid_document_settings' using errcode = 'P0001', detail = format('bank_accounts.%s.account_number', v_idx);
      end if;
    end if;
    v_numbers := v_numbers || v_number;

    -- D-B2-2: the QR belongs to the Maybank account only, and only when the Owner confirms it in this save. A changed
    -- Maybank number (or a first version) needs that confirmation again; the form clears the box when the number changes.
    v_qr_attested := (v_item ->> 'qr_account_attested')::boolean;
    if v_code <> 'maybank' then
      v_qr_attested := false;
    end if;
    v_qr_key := case when v_code = 'maybank' and v_qr_attested then 'maybank_duitnow_v1' else null end;

    v_accounts := v_accounts || jsonb_build_array(jsonb_build_object(
      'bank_code', v_code,
      'bank_label', v_label,
      'account_holder', v_holder,
      'account_number', v_number,
      'show_on_payable', (v_item ->> 'show_on_payable')::boolean,
      'qr_asset_key', v_qr_key,
      'qr_account_attested', v_qr_attested));
    v_idx := v_idx + 1;
  end loop;

  -- N314-5: other free texts may not carry an account number of this or the previous version.
  if app.document_settings_text_leaks_account(p_quotation_default_terms, v_numbers || v_prev_numbers) then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'quotation_default_terms';
  end if;
  if app.document_settings_text_leaks_account(p_invoice_default_payment_terms, v_numbers || v_prev_numbers) then
    raise exception 'invalid_document_settings' using errcode = 'P0001', detail = 'invoice_default_payment_terms';
  end if;

  v_new_no := v_latest_no + 1;
  -- integrity_salt, created_by and created_at are set by trg_document_settings_versions_before_insert.
  insert into public.document_settings_versions (
    version_no, quotation_validity_days, quotation_default_terms, invoice_due_days, invoice_default_payment_terms,
    bank_accounts, owner_attested, change_reason)
  values (
    v_new_no, p_quotation_validity_days, btrim(p_quotation_default_terms), p_invoice_due_days,
    btrim(p_invoice_default_payment_terms), v_accounts, p_owner_attested, btrim(p_change_reason));
  return v_new_no;
end;
$function$;

-- AC-24: with no saved version, the B1 constants (lib/sales/document-defaults.ts) byte for byte.
create function public.get_document_defaults()
 returns table (
   version_no integer,
   quotation_validity_days integer,
   quotation_default_terms text,
   invoice_due_days integer,
   invoice_default_payment_terms text)
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
begin
  if not (app.can_module('sales_quotations', 'view') or app.can_module('invoices', 'view') or app.is_super_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select s.version_no, s.quotation_validity_days, s.quotation_default_terms, s.invoice_due_days, s.invoice_default_payment_terms
    from public.document_settings_versions s
    order by s.version_no desc
    limit 1;
  if not found then
    return query select
      null::integer,
      30,
      E'TERMS & CONDITIONS:\n\n1. This quotation is valid for 30 days from the date of issue.\n2. Full payment must be made before the commencement of the training.\n3. Registration is confirmed only upon receipt of full payment.\n4. Teras Universal Sdn. Bhd. reserves the right to amend the training schedule if necessary due to unforeseen circumstances.'::text,
      7,
      'Payment must be made within 7 days from the invoice date or before the commencement of the training, whichever is earlier. Kindly state the Invoice Number as the payment reference. Registration will only be confirmed upon receipt of full payment. Thank you for choosing Teras Universal Sdn. Bhd.'::text;
  end if;
end;
$function$;

alter function app.document_settings_versions_before_insert() owner to postgres;
alter function app.reject_document_settings_mutation() owner to postgres;
alter function app.audit_document_settings_version() owner to postgres;
alter function app.document_settings_text_leaks_account(text, text[]) owner to postgres;
alter function public.save_document_settings_version(integer, integer, text, integer, text, jsonb, boolean, text) owner to postgres;
alter function public.get_document_defaults() owner to postgres;

revoke all on function app.document_settings_versions_before_insert() from public, anon, authenticated, service_role;
revoke all on function app.reject_document_settings_mutation() from public, anon, authenticated, service_role;
revoke all on function app.audit_document_settings_version() from public, anon, authenticated, service_role;
revoke all on function app.document_settings_text_leaks_account(text, text[]) from public, anon, authenticated, service_role;
revoke all on function public.save_document_settings_version(integer, integer, text, integer, text, jsonb, boolean, text) from public, anon, authenticated, service_role;
revoke all on function public.get_document_defaults() from public, anon, authenticated, service_role;
grant execute on function public.save_document_settings_version(integer, integer, text, integer, text, jsonb, boolean, text) to authenticated;
grant execute on function public.get_document_defaults() to authenticated;

create trigger trg_document_settings_versions_before_insert before insert on public.document_settings_versions
  for each row execute function app.document_settings_versions_before_insert();
create trigger trg_document_settings_versions_append_only before update or delete on public.document_settings_versions
  for each row execute function app.reject_document_settings_mutation();
create trigger trg_document_settings_versions_no_truncate before truncate on public.document_settings_versions
  for each statement execute function app.reject_document_settings_mutation();
create trigger trg_document_settings_versions_audit after insert on public.document_settings_versions
  for each row execute function app.audit_document_settings_version();

do $b2m1_post$
begin
  if (select relrowsecurity from pg_class where oid = 'public.document_settings_versions'::regclass) is not true
     or (select count(*) from pg_policy where polrelid = 'public.document_settings_versions'::regclass) <> 1 then
    raise exception 'b2_m1_postcondition_failed: RLS' using errcode = 'P0001';
  end if;
  if has_table_privilege('anon', 'public.document_settings_versions', 'select')
     or has_table_privilege('authenticated', 'public.document_settings_versions', 'insert')
     or has_table_privilege('authenticated', 'public.document_settings_versions', 'update')
     or has_table_privilege('authenticated', 'public.document_settings_versions', 'delete')
     or has_table_privilege('service_role', 'public.document_settings_versions', 'insert') then
    raise exception 'b2_m1_postcondition_failed: table grants' using errcode = 'P0001';
  end if;
  if has_function_privilege('anon', 'public.save_document_settings_version(integer,integer,text,integer,text,jsonb,boolean,text)', 'execute')
     or has_function_privilege('anon', 'public.get_document_defaults()', 'execute')
     or not has_function_privilege('authenticated', 'public.save_document_settings_version(integer,integer,text,integer,text,jsonb,boolean,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.get_document_defaults()', 'execute') then
    raise exception 'b2_m1_postcondition_failed: function grants' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where ((n.nspname = 'public' and p.proname in ('save_document_settings_version', 'get_document_defaults'))
            or (n.nspname = 'app' and p.proname in ('document_settings_versions_before_insert', 'audit_document_settings_version')))
          and p.prosecdef and coalesce(array_to_string(p.proconfig, ';'), 'none') = 'search_path=""'
          and pg_get_userbyid(p.proowner) = 'postgres') <> 4 then
    raise exception 'b2_m1_postcondition_failed: SECURITY DEFINER functions' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_trigger t where t.tgrelid = 'public.document_settings_versions'::regclass and not t.tgisinternal and t.tgenabled = 'O') <> 4
     or exists (select 1 from pg_trigger t where t.tgrelid = 'public.document_settings_versions'::regclass
                  and t.tgfoid = 'app.audit_trigger()'::regprocedure) then
    raise exception 'b2_m1_postcondition_failed: triggers' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.document_settings_versions) then
    raise exception 'b2_m1_postcondition_failed: table must start empty (D-B2-3)' using errcode = 'P0001';
  end if;
end;
$b2m1_post$;
