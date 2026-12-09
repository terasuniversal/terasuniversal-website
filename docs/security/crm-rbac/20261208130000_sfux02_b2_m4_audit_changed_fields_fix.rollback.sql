-- Rollback of SF-UX02 B2-M4: restore the B2-M1 body of app.audit_document_settings_version() (the 22P02 defect returns).
-- Use only as part of the reviewed rollback order M4 -> M3 -> M2 freeze-only -> M1, always first. The B2-M1 rollback
-- KEEPS the settings table, its four triggers and their functions (this one included), so without this step a full
-- rollback would leave the M4 body behind and the function fingerprint would not return to the post-M3 reference.
-- Restoring the M1 body brings the 22P02 defect back, which is harmless after the M1 rollback (no write path is left).
-- Guarded: runs only when the function holds the B2-M4 body (prosrc md5 ebfac967f28f9581a5e1e232a09c9c51); re-running
-- after it is a no-op; any other body = STOP, nothing changed. Same owner, SECURITY DEFINER, search_path and grants.

set local lock_timeout = '5s';

do $b2m4_rb_pre$
begin
  if to_regprocedure('app.audit_document_settings_version()') is null then
    raise exception 'b2_m4_rollback_precondition_failed: function absent - nothing changed' using errcode = 'P0001';
  end if;
  if md5(replace((select prosrc from pg_proc where oid = 'app.audit_document_settings_version()'::regprocedure), chr(13), ''))
       not in ('ebfac967f28f9581a5e1e232a09c9c51', '07c58244b88fc91f73e59a585c3b8c3c') then
    raise exception 'b2_m4_rollback_precondition_failed: unexpected audit function body - nothing changed' using errcode = 'P0001';
  end if;
end;
$b2m4_rb_pre$;
create or replace function app.audit_document_settings_version()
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

alter function app.audit_document_settings_version() owner to postgres;
revoke all on function app.audit_document_settings_version() from public, anon, authenticated, service_role;

do $b2m4_rb_post$
begin
  if md5(replace((select prosrc from pg_proc where oid = 'app.audit_document_settings_version()'::regprocedure), chr(13), ''))
       <> '07c58244b88fc91f73e59a585c3b8c3c'
     or (select count(*) from pg_proc p where p.oid = 'app.audit_document_settings_version()'::regprocedure
           and p.prosecdef and coalesce(array_to_string(p.proconfig, ';'), 'none') = 'search_path=""'
           and pg_get_userbyid(p.proowner) = 'postgres') <> 1
     or has_function_privilege('authenticated', 'app.audit_document_settings_version()', 'execute') then
    raise exception 'b2_m4_rollback_postcondition_failed' using errcode = 'P0001';
  end if;
end;
$b2m4_rb_post$;