-- Rollback of 20261208110000_sfux02_b2_m2_document_snapshots (SF-UX02 B2-M2): FREEZE-ONLY (Website §316, C316-1).
-- Run as ONE transaction as postgres, AFTER the B2-M3 rollback and BEFORE the B2-M1 rollback.
-- Prefer the APPLICATION rollback alone first: a pre-B2 app never reads the new columns and M2 is harmless to it.
--
-- What this does: replaces the bodies of app.stamp_quotation_settings_version() and app.snapshot_invoice_issue() with
-- freeze-only bodies, and KEEPS both triggers (trg_zz_quotation_settings_version, trg_zz_invoice_issue_snapshot) attached.
--   * INSERT forces the B2 columns to null (no settings lookup, no auth.uid(), no snapshot computation).
--   * Any change to invoices.document_settings_version_id / payment_block_snapshot / issued_by / issued_by_name_snapshot,
--     or to sales_quotations.document_settings_version_id, raises - for every role and every status.
--   * Invoices issued while frozen keep null columns and render the existing v0 block. Snapshots frozen before the
--     rollback stay byte-identical.
-- Why not DROP the triggers: app.enforce_invoice_financial_immutability guards an explicit column list that does not
-- include the B2 columns. Without these triggers an invoices_update holder could PATCH payment_block_snapshot on an issued
-- invoice, and a B2 app would print that account number (payment-redirection risk). Protective triggers are never dropped
-- (N313-5 principle).
-- A DROPPING variant (drop both trg_zz triggers and both functions) is NOT provided here. It may only ever run AFTER the
-- application has been rolled back to a pre-B2 deployment on that environment, and only with its own Owner GO.
-- Re-enabling B2 after this rollback needs a separately reviewed restore (CREATE OR REPLACE of the two M2 bodies); the M2
-- forward file refuses to run because its objects exist.
-- The five columns and their indexes are deliberately KEPT (CLAUDE.md §11 rule 5; no DROP COLUMN).
-- enforce_invoice_financial_immutability, guard_quotation_lifecycle, stamp_document_creator, guard_document_attribution
-- and issue_invoice_unguarded were never changed by M2 and are re-checked unchanged below.
set local lock_timeout = '5s';

do $b2m2_rb$
begin
  if md5(replace((select prosrc from pg_proc where oid = to_regprocedure('app.stamp_quotation_settings_version()')), chr(13), '')) is distinct from '111f1bc029dca22fde693f09717bd3d5'
     or md5(replace((select prosrc from pg_proc where oid = to_regprocedure('app.snapshot_invoice_issue()')), chr(13), '')) is distinct from 'fe419b51f784340dc82eec0caa084023'
     or (select count(*) from pg_trigger t where not t.tgisinternal
           and ((t.tgname = 'trg_zz_invoice_issue_snapshot' and t.tgrelid = 'public.invoices'::regclass)
             or (t.tgname = 'trg_zz_quotation_settings_version' and t.tgrelid = 'public.sales_quotations'::regclass))) <> 2 then
    raise exception 'b2_m2_rollback_refused: the B2-M2 objects are not all in place as applied - nothing changed' using errcode = 'P0001';
  end if;
  if md5(replace((select prosrc from pg_proc where oid = to_regprocedure('public.create_invoice_from_quotation_unguarded(uuid)')), chr(13), '')) is distinct from '1d834d57131655aff545a4b8eda15229'
     or md5(replace((select prosrc from pg_proc where oid = to_regprocedure('public.create_quotation_revision(uuid,uuid)')), chr(13), '')) is distinct from 'f478524d364bc82211eb288de1ead7e3' then
    raise exception 'b2_m2_rollback_refused: roll back B2-M3 first - nothing changed' using errcode = 'P0001';
  end if;
end;
$b2m2_rb$;

create or replace function app.stamp_quotation_settings_version()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  -- B2-M2 rollback (freeze-only): no settings lookup; the column stays null on new rows and never changes.
  if tg_op = 'INSERT' then
    new.document_settings_version_id := null;
    return new;
  end if;
  if new.document_settings_version_id is distinct from old.document_settings_version_id then
    raise exception 'document_settings_version_immutable' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

create or replace function app.snapshot_invoice_issue()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  -- B2-M2 rollback (freeze-only): no snapshot computation; frozen values never change, new rows start null.
  if tg_op = 'INSERT' then
    new.document_settings_version_id := null;
    new.payment_block_snapshot := null;
    new.issued_by := null;
    new.issued_by_name_snapshot := null;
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

do $b2m2_rb_post$
begin
  if md5(replace((select prosrc from pg_proc where oid = 'app.stamp_quotation_settings_version()'::regprocedure), chr(13), '')) <> '105220722b1d9cc8c4a4332d07fc5c3a'
     or md5(replace((select prosrc from pg_proc where oid = 'app.snapshot_invoice_issue()'::regprocedure), chr(13), '')) <> 'f1cd802840090b0e380f9c99a274fefa' then
    raise exception 'b2_m2_rollback_postcondition_failed: freeze bodies' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname in ('stamp_quotation_settings_version', 'snapshot_invoice_issue')
          and p.prosecdef and coalesce(array_to_string(p.proconfig, ';'), 'none') = 'search_path=""'
          and left(md5(coalesce(array_to_string(p.proacl, ','), 'default')), 8) = '341a58ca'
          and pg_get_userbyid(p.proowner) = 'postgres'
          and p.prosrc not like '%document_settings_versions%' and p.prosrc not like '%auth.uid%') <> 2 then
    raise exception 'b2_m2_rollback_postcondition_failed: freeze functions (security, config, owner, ACL or body)' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_trigger t where not t.tgisinternal and t.tgenabled = 'O'
        and ((t.tgname = 'trg_zz_invoice_issue_snapshot' and t.tgrelid = 'public.invoices'::regclass)
          or (t.tgname = 'trg_zz_quotation_settings_version' and t.tgrelid = 'public.sales_quotations'::regclass))) <> 2 then
    raise exception 'b2_m2_rollback_postcondition_failed: both protective triggers must stay attached and enabled' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.enforce_invoice_financial_immutability()'::regprocedure)) <> 'ea3ecd03a2e7c23719cfa04f2224daa7'
     or md5(pg_get_functiondef('app.guard_quotation_lifecycle()'::regprocedure)) <> 'c01b4557414f7e80c974b862e31805bd'
     or md5(pg_get_functiondef('app.stamp_document_creator()'::regprocedure)) <> '9b42bfcc697d3999593d4208cc9a9968'
     or md5(pg_get_functiondef('app.guard_document_attribution()'::regprocedure)) <> 'd57e6033d615b17087a9a9768e6b0506'
     or md5(pg_get_functiondef('public.issue_invoice_unguarded(uuid)'::regprocedure)) <> 'f8d6981168bb4c73da71e9c2329f0dea' then
    raise exception 'b2_m2_rollback_postcondition_failed: an existing guard changed' using errcode = 'P0001';
  end if;
end;
$b2m2_rb_post$;

-- NOT part of this rollback (separate backup + explicit Owner sign-off only): dropping the five columns or their indexes,
-- or dropping the two trg_zz triggers (only after a pre-B2 application rollback on that environment).
