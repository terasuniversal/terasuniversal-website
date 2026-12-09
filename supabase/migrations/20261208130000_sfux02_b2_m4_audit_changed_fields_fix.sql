-- SF-UX02 B2-M4: fix the changed-fields list in the document settings audit trigger (forward-only correction of B2-M1).
-- Approval: OWNER DECISION APPROVED LOCAL M4 REMEDIATION (8 Dec 2026), Website §329. LOCAL FILE ONLY until a separate
-- GO-GIT and a GO-B2-STAGING amendment / GO-B2-PROD.
-- Defect (Gate P PB-2, Staging 8 Dec 2026): in app.audit_document_settings_version() the six lines
--   v_changed := v_changed || '<field>'
-- append an untyped literal to a text[]; PostgreSQL resolves the literal as text[] and raises 22P02 (malformed array
-- literal). Every save of version 2 or later that changes any field therefore failed and rolled back. Version 1 was not
-- affected (it builds the list with array[...]).
-- Change: the same function body with '<field>'::text on those six lines. Nothing else changes: same signature,
-- SECURITY DEFINER, search_path '', owner postgres, no EXECUTE for public/anon/authenticated/service_role, same trigger.
-- B2-M1 is not edited (it is applied on Staging); environments apply M1 -> M2 -> M3 -> M4 in order.
-- Guarded: runs only when the function holds exactly the B2-M1 body (prosrc md5 07c58244b88fc91f73e59a585c3b8c3c);
-- re-running after M4 is a no-op; any other body = STOP, nothing changed.
-- Rollback: docs/security/crm-rbac/20261208130000_sfux02_b2_m4_audit_changed_fields_fix.rollback.sql.

set local lock_timeout = '5s';

do $b2m4_pre$
begin
  if to_regprocedure('app.audit_document_settings_version()') is null
     or to_regclass('public.document_settings_versions') is null then
    raise exception 'b2_m4_precondition_failed: B2-M1 is not applied - nothing changed' using errcode = 'P0001';
  end if;
  if md5(replace((select prosrc from pg_proc where oid = 'app.audit_document_settings_version()'::regprocedure), chr(13), ''))
       not in ('07c58244b88fc91f73e59a585c3b8c3c', 'ebfac967f28f9581a5e1e232a09c9c51') then
    raise exception 'b2_m4_precondition_failed: unexpected audit function body - nothing changed' using errcode = 'P0001';
  end if;
end;
$b2m4_pre$;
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
    if new.quotation_validity_days is distinct from v_prev.quotation_validity_days then v_changed := v_changed || 'quotation_validity_days'::text; end if;
    if new.quotation_default_terms is distinct from v_prev.quotation_default_terms then v_changed := v_changed || 'quotation_default_terms'::text; end if;
    if new.invoice_due_days is distinct from v_prev.invoice_due_days then v_changed := v_changed || 'invoice_due_days'::text; end if;
    if new.invoice_default_payment_terms is distinct from v_prev.invoice_default_payment_terms then v_changed := v_changed || 'invoice_default_payment_terms'::text; end if;
    if new.bank_accounts is distinct from v_prev.bank_accounts then v_changed := v_changed || 'bank_accounts'::text; end if;
    if new.owner_attested is distinct from v_prev.owner_attested then v_changed := v_changed || 'owner_attested'::text; end if;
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

do $b2m4_post$
begin
  if md5(replace((select prosrc from pg_proc where oid = 'app.audit_document_settings_version()'::regprocedure), chr(13), ''))
       <> 'ebfac967f28f9581a5e1e232a09c9c51' then
    raise exception 'b2_m4_postcondition_failed: body' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_proc p
        where p.oid = 'app.audit_document_settings_version()'::regprocedure
          and p.prosecdef and coalesce(array_to_string(p.proconfig, ';'), 'none') = 'search_path=""'
          and pg_get_userbyid(p.proowner) = 'postgres') <> 1 then
    raise exception 'b2_m4_postcondition_failed: SECURITY DEFINER settings' using errcode = 'P0001';
  end if;
  if has_function_privilege('anon', 'app.audit_document_settings_version()', 'execute')
     or has_function_privilege('authenticated', 'app.audit_document_settings_version()', 'execute')
     or has_function_privilege('service_role', 'app.audit_document_settings_version()', 'execute')
     or coalesce((select bool_or(a.grantee = 0) from pg_proc p, aclexplode(p.proacl) a
                  where p.oid = 'app.audit_document_settings_version()'::regprocedure and a.privilege_type = 'EXECUTE'), true) then
    raise exception 'b2_m4_postcondition_failed: function grants' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_trigger t where t.tgrelid = 'public.document_settings_versions'::regclass and not t.tgisinternal
        and t.tgname = 'trg_document_settings_versions_audit' and t.tgenabled = 'O'
        and t.tgfoid = 'app.audit_document_settings_version()'::regprocedure) <> 1 then
    raise exception 'b2_m4_postcondition_failed: audit trigger' using errcode = 'P0001';
  end if;
end;
$b2m4_post$;