-- Rollback for M-D1c (20261215140000_sfux02_d1c_invoice_sponsorship_snapshot). Run as ONE transaction (the migration
-- runner / psql -1): the refusal block aborts everything. Reverse order: M-D1d must be rolled back first.
-- Fail-closed: refuses while any invoice holds a sponsorship snapshot other than {"v":0} (frozen document data; export +
-- Owner sign-off first).
-- Restores app.snapshot_invoice_issue() byte-for-byte to the B2 m2 definition (postcondition: Production pin 4b35a452).
set local lock_timeout = '5s';

do $d1c_rb_pre$
begin
  if to_regclass('public.invoice_operational_exemptions') is not null then
    raise exception 'd1c_rollback_refused: M-D1d still applied (roll back M-D1d first)' using errcode = 'P0001';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoices'
             and column_name = 'sponsorship_snapshot') then
    if exists (select 1 from public.invoices i
               where i.sponsorship_snapshot is not null and i.sponsorship_snapshot <> '{"v": 0}'::jsonb) then
      raise exception 'd1c_rollback_refused: invoices hold sponsorship snapshots' using errcode = 'P0001';
    end if;
  end if;
end
$d1c_rb_pre$;

-- Original definition (B2 m2, Production pin 4b35a452), restored before the column it no longer references is dropped.
CREATE OR REPLACE FUNCTION app.snapshot_invoice_issue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid;
  v_version public.document_settings_versions%rowtype;
  v_accounts jsonb := '[]'::jsonb;
begin
  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' then
      raise exception 'invoice_must_start_as_draft' using errcode = 'P0001';
    end if;
    new.document_settings_version_id := null;
    new.payment_block_snapshot := null;
    new.issued_by := null;
    new.issued_by_name_snapshot := null;
    return new;
  end if;

  if old.status = 'draft' and new.status in ('issued', 'partially_paid', 'paid') then
    v_uid := auth.uid();
    new.issued_by := v_uid;
    new.issued_by_name_snapshot := null;
    if v_uid is not null then
      new.issued_by_name_snapshot := (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = v_uid);
    end if;
    select * into v_version from public.document_settings_versions s order by s.version_no desc limit 1;
    new.document_settings_version_id := v_version.id;
    if v_version.id is not null and v_version.owner_attested then
      select coalesce(jsonb_agg(jsonb_build_object(
               'bank_code', a.acct ->> 'bank_code',
               'bank_label', a.acct ->> 'bank_label',
               'account_holder', a.acct ->> 'account_holder',
               'account_number', a.acct ->> 'account_number',
               'qr', case when a.acct ->> 'qr_asset_key' = 'maybank_duitnow_v1' and (a.acct ->> 'qr_account_attested')::boolean
                          then jsonb_build_object(
                                 'key', 'maybank_duitnow_v1',
                                 'path', '/documents/payment/teras-universal-duitnow-qr-code.png',
                                 'sha256', '5c569f0e74f81d9df7babc93bb52c24242cb4f216e6182686dfdfc028cb54ac2')
                          else null end) order by a.ord), '[]'::jsonb)
        into v_accounts
      from jsonb_array_elements(v_version.bank_accounts) with ordinality as a(acct, ord)
      where (a.acct ->> 'show_on_payable')::boolean;
    end if;
    if jsonb_array_length(v_accounts) > 0 then
      new.payment_block_snapshot := jsonb_build_object('v', 1, 'version_no', v_version.version_no, 'accounts', v_accounts);
    else
      new.payment_block_snapshot := '{"v": 0}'::jsonb;
    end if;
    return new;
  end if;

  if new.document_settings_version_id is distinct from old.document_settings_version_id
     or new.payment_block_snapshot is distinct from old.payment_block_snapshot
     or new.issued_by is distinct from old.issued_by
     or new.issued_by_name_snapshot is distinct from old.issued_by_name_snapshot then
    raise exception 'invoice_issue_snapshot_immutable' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

alter table public.invoices drop constraint if exists invoices_sponsorship_snapshot_shape;
alter table public.invoices drop column if exists sponsorship_snapshot;

do $d1c_rb_post$
begin
  if md5(pg_get_functiondef('app.snapshot_invoice_issue()'::regprocedure)) <> '4b35a4526786ac994382432a59364aea' then
    raise exception 'd1c_rollback_failed: snapshot_invoice_issue not restored to the Production pin' using errcode = 'P0001';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'invoices' and column_name = 'sponsorship_snapshot') then
    raise exception 'd1c_rollback_failed: column remains' using errcode = 'P0001';
  end if;
end
$d1c_rb_post$;
