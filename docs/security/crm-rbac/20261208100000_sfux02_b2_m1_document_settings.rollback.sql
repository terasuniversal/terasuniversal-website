-- Rollback of 20261208100000_sfux02_b2_m1_document_settings (SF-UX02 B2-M1).
-- Removes the two staff-callable RPCs (save_document_settings_version, get_document_defaults) and the free-text helper.
-- Run as ONE transaction as postgres, AFTER the application rollback and the B2-M3 and B2-M2 rollbacks.
-- Deliberately KEPT (no DROP TABLE, CLAUDE.md §11 rule 5): public.document_settings_versions with its rows, RLS policy,
-- and ALL FOUR of its triggers - trg_document_settings_versions_before_insert, trg_document_settings_versions_append_only,
-- trg_document_settings_versions_no_truncate and trg_document_settings_versions_audit - and their functions. The table
-- stays append-only, Super Admin read-only, and with no write path left (only the removed RPC could insert).
-- The masked audit rows already in audit_logs are not touched. The FK columns added by B2-M2 keep referencing this table.
set local lock_timeout = '5s';

do $b2m1_rb$
begin
  if to_regprocedure('public.save_document_settings_version(integer,integer,text,integer,text,jsonb,boolean,text)') is null
     or to_regprocedure('public.get_document_defaults()') is null
     or to_regprocedure('app.document_settings_text_leaks_account(text,text[])') is null then
    raise exception 'b2_m1_rollback_refused: the B2-M1 RPCs are not all in place - nothing changed' using errcode = 'P0001';
  end if;
  -- B2-M2 rolled back = its two trigger functions carry the freeze-only bodies (C316-1); the triggers stay attached.
  if md5(replace((select prosrc from pg_proc where oid = to_regprocedure('app.snapshot_invoice_issue()')), chr(13), '')) is distinct from 'f1cd802840090b0e380f9c99a274fefa'
     or md5(replace((select prosrc from pg_proc where oid = to_regprocedure('app.stamp_quotation_settings_version()')), chr(13), '')) is distinct from '105220722b1d9cc8c4a4332d07fc5c3a'
     or md5(replace((select prosrc from pg_proc where oid = to_regprocedure('public.create_quotation_revision(uuid,uuid)')), chr(13), '')) is distinct from 'f478524d364bc82211eb288de1ead7e3' then
    raise exception 'b2_m1_rollback_refused: roll back B2-M3 and B2-M2 first - nothing changed' using errcode = 'P0001';
  end if;
end;
$b2m1_rb$;

drop function public.save_document_settings_version(integer, integer, text, integer, text, jsonb, boolean, text);
drop function public.get_document_defaults();
drop function app.document_settings_text_leaks_account(text, text[]);

do $b2m1_rb_post$
begin
  if to_regprocedure('public.save_document_settings_version(integer,integer,text,integer,text,jsonb,boolean,text)') is not null
     or to_regprocedure('public.get_document_defaults()') is not null
     or (select count(*) from pg_trigger t where t.tgrelid = 'public.document_settings_versions'::regclass
           and not t.tgisinternal and t.tgenabled = 'O'
           and t.tgname in ('trg_document_settings_versions_before_insert', 'trg_document_settings_versions_append_only',
                            'trg_document_settings_versions_no_truncate', 'trg_document_settings_versions_audit')) <> 4
     or (select relrowsecurity from pg_class where oid = 'public.document_settings_versions'::regclass) is not true then
    raise exception 'b2_m1_rollback_postcondition_failed' using errcode = 'P0001';
  end if;
end;
$b2m1_rb_post$;
