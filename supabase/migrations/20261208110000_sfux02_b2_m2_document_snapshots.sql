-- SF-UX02 B2-M2: settings version and payment-block snapshots on quotations and invoices (D-B2-2..D-B2-5, AC-27).
-- Approval: OWNER-CRM-SFUX02-B2-DECISIONS-20261208 (GO-B2-LOCAL only). LOCAL FILE ONLY until a separate GO-B2-STAGING /
-- GO-B2-PROD. Requires B2-M1. No existing function, trigger, row or grant is changed; existing rows keep null in every
-- new column (no backfill), so every pre-B2 document renders exactly as before (v0).
-- Adds:
--   * sales_quotations.document_settings_version_id: stamped at insert from the active version (a client value is
--     ignored), never changed afterwards. Revisions get the version active when they are created (D-B2-9).
--   * invoices.document_settings_version_id, payment_block_snapshot, issued_by, issued_by_name_snapshot: always null on
--     insert; computed together, once, on the draft -> issued/partially_paid/paid transition by whichever path makes it
--     (issue_invoice_unguarded, or a direct UPDATE allowed by invoices_update); any later change is rejected.
--     payment_block_snapshot = {"v":1, version_no, accounts[]} when the active version is Owner-attested and has at least
--     one show_on_payable account; otherwise {"v":0} (N313-3: v0 is {"v":0} for B2-issued invoices and null for pre-B2
--     invoices; the app renders both as the existing v0 block). issued_by = auth.uid(); the name is profiles.full_name,
--     blank -> null (D-B2-5; invoices only).
--   * N313-1: the only live INSERT into invoices (create_invoice_from_quotation_unguarded) inserts a draft, and invoices
--     has no INSERT policy; an insert in any other status is rejected here, so no invoice can skip the snapshot.
--   * N313-2: no live path moves an invoice back to draft (checked on Staging 2026-12-08); if one ever did, the snapshot
--     columns could not be rewritten because any change outside the issue transition raises.
-- Implementation note: new trigger functions only (named trg_zz_* so they run after every existing BEFORE trigger);
-- enforce_invoice_financial_immutability, guard_quotation_lifecycle, stamp_document_creator, guard_document_attribution
-- and audit_trigger stay byte-identical (checked before and after).
-- Rollback: docs/security/crm-rbac/20261208110000_sfux02_b2_m2_document_snapshots.rollback.sql.

set local lock_timeout = '5s';

do $b2m2_pre$
begin
  if to_regclass('public.document_settings_versions') is null
     or to_regprocedure('public.save_document_settings_version(integer,integer,text,integer,text,jsonb,boolean,text)') is null then
    raise exception 'b2_m2_precondition_failed: B2-M1 is not in place - nothing changed' using errcode = 'P0001';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public'
               and ((table_name = 'invoices' and column_name in ('document_settings_version_id', 'payment_block_snapshot', 'issued_by', 'issued_by_name_snapshot'))
                 or (table_name = 'sales_quotations' and column_name = 'document_settings_version_id')))
     or to_regprocedure('app.stamp_quotation_settings_version()') is not null
     or to_regprocedure('app.snapshot_invoice_issue()') is not null
     or exists (select 1 from pg_trigger t where not t.tgisinternal
                  and t.tgname in ('trg_zz_invoice_issue_snapshot', 'trg_zz_quotation_settings_version')) then
    raise exception 'b2_m2_precondition_failed: snapshot objects already exist - nothing changed' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.enforce_invoice_financial_immutability()'::regprocedure)) <> 'ea3ecd03a2e7c23719cfa04f2224daa7'
     or md5(pg_get_functiondef('app.guard_quotation_lifecycle()'::regprocedure)) <> 'c01b4557414f7e80c974b862e31805bd'
     or md5(pg_get_functiondef('app.stamp_document_creator()'::regprocedure)) <> '9b42bfcc697d3999593d4208cc9a9968'
     or md5(pg_get_functiondef('app.guard_document_attribution()'::regprocedure)) <> 'd57e6033d615b17087a9a9768e6b0506'
     or md5(pg_get_functiondef('public.issue_invoice_unguarded(uuid)'::regprocedure)) <> 'f8d6981168bb4c73da71e9c2329f0dea' then
    raise exception 'b2_m2_precondition_failed: an existing guard is not the reviewed definition - nothing changed' using errcode = 'P0001';
  end if;
  -- N313-1 / N313-2 as of this migration: one INSERT path, no way back to draft other than the draft branch of cancel.
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'app') and p.prosrc ~* 'insert\s+into\s+(public\.)?invoices\y') <> 1 then
    raise exception 'b2_m2_precondition_failed: unexpected INSERT path into invoices - nothing changed' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_policy where polrelid = 'public.invoices'::regclass and polcmd in ('a', '*')) then
    raise exception 'b2_m2_precondition_failed: invoices has an INSERT policy - nothing changed' using errcode = 'P0001';
  end if;
end;
$b2m2_pre$;

alter table public.sales_quotations add column if not exists document_settings_version_id uuid
  references public.document_settings_versions(id);
alter table public.invoices add column if not exists document_settings_version_id uuid
  references public.document_settings_versions(id);
alter table public.invoices add column if not exists payment_block_snapshot jsonb;
alter table public.invoices add column if not exists issued_by uuid references public.profiles(id);
alter table public.invoices add column if not exists issued_by_name_snapshot text;

create index if not exists sales_quotations_document_settings_version_id_idx on public.sales_quotations (document_settings_version_id);
create index if not exists invoices_document_settings_version_id_idx on public.invoices (document_settings_version_id);
create index if not exists invoices_issued_by_idx on public.invoices (issued_by);

comment on column public.sales_quotations.document_settings_version_id is 'SF-UX02 B2: Document Settings version active at insert (app.stamp_quotation_settings_version); null = before B2 or no version saved.';
comment on column public.invoices.document_settings_version_id is 'SF-UX02 B2: Document Settings version active when the invoice was issued; null = not issued, pre-B2, or no version saved.';
comment on column public.invoices.payment_block_snapshot is 'SF-UX02 B2: payment block frozen at issue ({"v":1,...} or {"v":0}); null = not issued or pre-B2 (renders v0). Holds full account numbers: readable by invoices_select (D-B2-4, Owner-accepted).';
comment on column public.invoices.issued_by is 'SF-UX02 D-B2-5: auth.uid() at issue; null when issued without a signed-in caller.';
comment on column public.invoices.issued_by_name_snapshot is 'SF-UX02 D-B2-5: profiles.full_name of issued_by frozen at issue; blank -> null.';

create function app.stamp_quotation_settings_version()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if tg_op = 'INSERT' then
    new.document_settings_version_id := (select s.id from public.document_settings_versions s order by s.version_no desc limit 1);
    return new;
  end if;
  if new.document_settings_version_id is distinct from old.document_settings_version_id then
    raise exception 'document_settings_version_immutable' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

create function app.snapshot_invoice_issue()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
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

alter function app.stamp_quotation_settings_version() owner to postgres;
alter function app.snapshot_invoice_issue() owner to postgres;
revoke all on function app.stamp_quotation_settings_version() from public, anon, authenticated, service_role;
revoke all on function app.snapshot_invoice_issue() from public, anon, authenticated, service_role;

create trigger trg_zz_quotation_settings_version before insert or update on public.sales_quotations
  for each row execute function app.stamp_quotation_settings_version();
create trigger trg_zz_invoice_issue_snapshot before insert or update on public.invoices
  for each row execute function app.snapshot_invoice_issue();

do $b2m2_post$
begin
  if (select count(*) from information_schema.columns where table_schema = 'public' and is_nullable = 'YES' and column_default is null
        and ((table_name = 'invoices' and column_name in ('document_settings_version_id', 'payment_block_snapshot', 'issued_by', 'issued_by_name_snapshot'))
          or (table_name = 'sales_quotations' and column_name = 'document_settings_version_id'))) <> 5 then
    raise exception 'b2_m2_postcondition_failed: columns' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname in ('stamp_quotation_settings_version', 'snapshot_invoice_issue')
          and p.prosecdef and coalesce(array_to_string(p.proconfig, ';'), 'none') = 'search_path=""'
          and left(md5(coalesce(array_to_string(p.proacl, ','), 'default')), 8) = '341a58ca'
          and pg_get_userbyid(p.proowner) = 'postgres') <> 2 then
    raise exception 'b2_m2_postcondition_failed: new functions (security, config, owner or ACL)' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_trigger t where not t.tgisinternal and t.tgenabled = 'O'
        and ((t.tgname = 'trg_zz_invoice_issue_snapshot' and t.tgrelid = 'public.invoices'::regclass)
          or (t.tgname = 'trg_zz_quotation_settings_version' and t.tgrelid = 'public.sales_quotations'::regclass))) <> 2 then
    raise exception 'b2_m2_postcondition_failed: triggers' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.enforce_invoice_financial_immutability()'::regprocedure)) <> 'ea3ecd03a2e7c23719cfa04f2224daa7'
     or md5(pg_get_functiondef('app.guard_quotation_lifecycle()'::regprocedure)) <> 'c01b4557414f7e80c974b862e31805bd'
     or md5(pg_get_functiondef('app.stamp_document_creator()'::regprocedure)) <> '9b42bfcc697d3999593d4208cc9a9968'
     or md5(pg_get_functiondef('app.guard_document_attribution()'::regprocedure)) <> 'd57e6033d615b17087a9a9768e6b0506'
     or md5(pg_get_functiondef('public.issue_invoice_unguarded(uuid)'::regprocedure)) <> 'f8d6981168bb4c73da71e9c2329f0dea' then
    raise exception 'b2_m2_postcondition_failed: an existing guard changed' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.invoices where document_settings_version_id is not null or payment_block_snapshot is not null
               or issued_by is not null or issued_by_name_snapshot is not null)
     or exists (select 1 from public.sales_quotations where document_settings_version_id is not null) then
    raise exception 'b2_m2_postcondition_failed: unexpected backfill' using errcode = 'P0001';
  end if;
end;
$b2m2_post$;
