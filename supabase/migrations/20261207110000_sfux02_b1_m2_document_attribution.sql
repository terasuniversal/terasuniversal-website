-- SF-UX02 B1-M2: "Prepared by" attribution for quotations, invoices and receipts (D-B-12..D-B-17).
-- Approval: OWNER-CRM-SFUX02-B-DECISIONS-20261207 (GO-B1-LOCAL only). LOCAL FILE ONLY until a separate GO-B1-STAGING /
-- GO-B1-PROD; no staff grant, no existing row and no existing function is changed by this file. Ledger 196 -> 197.
-- Requires B1-M1 (checked below).
-- Adds:
--   * prepared_by_name_snapshot text (nullable) on sales_quotations, invoices, receipts. Existing rows stay null: no
--     backfill (D-B-15), so the 13 existing documents and the 2 open drafts render exactly as before.
--   * app.stamp_document_creator() + BEFORE INSERT trigger trg_stamp_document_creator on the 3 tables (D-B-16):
--     created_by := auth.uid() whenever there is a signed-in caller (a client-supplied value is ignored), and the
--     snapshot is always derived here from public.profiles.full_name of the final created_by (a client-supplied
--     snapshot is ignored); a blank name gives null (D-B-17). The name is frozen at creation (D-B-12); a revision is
--     attributed to the person who revised (D-B-13), because create_quotation_revision inserts with created_by = actor.
--   * app.guard_document_attribution() + BEFORE UPDATE trigger trg_guard_document_attribution on the 3 tables:
--     created_by and prepared_by_name_snapshot never change after insert, for every status including draft
--     (document_attribution_immutable, P0001).
-- Implementation note (D-IMPL-1, for Website review): one shared attribution guard is used instead of rebuilding
-- app.guard_quotation_lifecycle and app.enforce_invoice_financial_immutability; both stay byte-identical (checked before
-- and after). Quotation R7 already locks created_by and R8 locks every non-operational column after draft.
-- Rollback: docs/security/crm-rbac/20261207110000_sfux02_b1_m2_document_attribution.rollback.sql.

set local lock_timeout = '5s';

do $b1m2_pre$
declare
  r record;
  v_n int := 0;
begin
  -- B1-M1 must already be in place (ledger order 196 -> 197).
  if md5(replace((select prosrc from pg_proc where oid = to_regprocedure('public.create_invoice_from_quotation_unguarded(uuid)')), chr(13), '')) is distinct from '1d834d57131655aff545a4b8eda15229'
     or md5(replace((select prosrc from pg_proc where oid = to_regprocedure('public.create_quotation_revision(uuid,uuid)')), chr(13), '')) is distinct from 'f478524d364bc82211eb288de1ead7e3' then
    raise exception 'b1_m2_precondition_failed: B1-M1 is not in place - nothing changed' using errcode = 'P0001';
  end if;

  -- The two existing guards must be the reviewed definitions (N231 §4, N232 §2; reviewer expressions verbatim).
  for r in
    select n.nspname || '.' || p.proname as fn,
           md5(pg_get_functiondef(p.oid)) as d_md5,
           md5(replace(p.prosrc, chr(13), '')) as s_md5,
           p.prosecdef as sd,
           coalesce(array_to_string(p.proconfig, ';'), 'none') as cfg,
           left(md5(coalesce(array_to_string(p.proacl, ','), 'default')), 8) as acl,
           (length(p.prosrc) - length(replace(p.prosrc, 'app.can_module(', ''))) / length('app.can_module(') as gates,
           pg_get_userbyid(p.proowner) as owner
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname in ('enforce_invoice_financial_immutability', 'guard_quotation_lifecycle')
  loop
    v_n := v_n + 1;
    if r.fn = 'app.enforce_invoice_financial_immutability' then
      if r.d_md5 <> 'ea3ecd03a2e7c23719cfa04f2224daa7' or r.s_md5 <> '6e82f26ffb29a64fb249d30e32a276b6' or r.sd is not true
         or r.cfg <> 'search_path=public, app' or r.acl <> '341a58ca' or r.gates <> 0 or r.owner <> 'postgres' then
        raise exception 'b1_m2_precondition_failed: enforce_invoice_financial_immutability is not the reviewed definition - nothing changed' using errcode = 'P0001';
      end if;
    elsif r.fn = 'app.guard_quotation_lifecycle' then
      if r.d_md5 <> 'c01b4557414f7e80c974b862e31805bd' or r.s_md5 <> '6f65dd3a4094b46aa9d40b1b0e5a1e52' or r.sd is not false
         or r.cfg <> 'search_path=""' or r.acl <> '341a58ca' or r.gates <> 0 or r.owner <> 'postgres' then
        raise exception 'b1_m2_precondition_failed: guard_quotation_lifecycle is not the reviewed definition - nothing changed' using errcode = 'P0001';
      end if;
    end if;
  end loop;
  if v_n <> 2 then
    raise exception 'b1_m2_precondition_failed: expected 2 guard functions, found % - nothing changed', v_n using errcode = 'P0001';
  end if;

  -- New objects must not exist yet; the columns they rely on must.
  if exists (select 1 from information_schema.columns where table_schema = 'public'
               and table_name in ('sales_quotations', 'invoices', 'receipts') and column_name = 'prepared_by_name_snapshot')
     or (select count(*) from information_schema.columns where table_schema = 'public'
           and table_name in ('sales_quotations', 'invoices', 'receipts') and column_name = 'created_by' and data_type = 'uuid') <> 3
     or (select count(*) from information_schema.columns where table_schema = 'public'
           and table_name = 'profiles' and column_name = 'full_name' and data_type = 'text') <> 1
     or to_regprocedure('app.stamp_document_creator()') is not null
     or to_regprocedure('app.guard_document_attribution()') is not null
     or exists (select 1 from pg_trigger t where not t.tgisinternal
                  and t.tgname in ('trg_stamp_document_creator', 'trg_guard_document_attribution')) then
    raise exception 'b1_m2_precondition_failed: attribution objects already exist or required columns are missing - nothing changed' using errcode = 'P0001';
  end if;
end;
$b1m2_pre$;

alter table public.sales_quotations add column if not exists prepared_by_name_snapshot text;
alter table public.invoices add column if not exists prepared_by_name_snapshot text;
alter table public.receipts add column if not exists prepared_by_name_snapshot text;

comment on column public.sales_quotations.prepared_by_name_snapshot is 'SF-UX02 D-B-12: creator full name frozen at insert by app.stamp_document_creator; null = no "Prepared by" line.';
comment on column public.invoices.prepared_by_name_snapshot is 'SF-UX02 D-B-12: creator full name frozen at insert by app.stamp_document_creator; null = no "Prepared by" line.';
comment on column public.receipts.prepared_by_name_snapshot is 'SF-UX02 D-B-12: creator full name frozen at insert by app.stamp_document_creator; null = no "Prepared by" line.';

create function app.stamp_document_creator()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  -- D-B-16: a signed-in caller is always the creator; a value sent by the client is ignored.
  if v_uid is not null then
    new.created_by := v_uid;
  end if;
  -- D-B-12 / D-B-17: always derived here, never taken from the client; a blank name means no line.
  new.prepared_by_name_snapshot := null;
  if new.created_by is not null then
    new.prepared_by_name_snapshot := (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = new.created_by);
  end if;
  return new;
end;
$function$;

create function app.guard_document_attribution()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if new.created_by is distinct from old.created_by
     or new.prepared_by_name_snapshot is distinct from old.prepared_by_name_snapshot then
    raise exception 'document_attribution_immutable' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

alter function app.stamp_document_creator() owner to postgres;
alter function app.guard_document_attribution() owner to postgres;
revoke all on function app.stamp_document_creator() from public, anon, authenticated, service_role;
revoke all on function app.guard_document_attribution() from public, anon, authenticated, service_role;

create trigger trg_stamp_document_creator before insert on public.sales_quotations
  for each row execute function app.stamp_document_creator();
create trigger trg_stamp_document_creator before insert on public.invoices
  for each row execute function app.stamp_document_creator();
create trigger trg_stamp_document_creator before insert on public.receipts
  for each row execute function app.stamp_document_creator();

create trigger trg_guard_document_attribution before update on public.sales_quotations
  for each row execute function app.guard_document_attribution();
create trigger trg_guard_document_attribution before update on public.invoices
  for each row execute function app.guard_document_attribution();
create trigger trg_guard_document_attribution before update on public.receipts
  for each row execute function app.guard_document_attribution();

do $b1m2_post$
begin
  if (select count(*) from information_schema.columns where table_schema = 'public'
        and table_name in ('sales_quotations', 'invoices', 'receipts') and column_name = 'prepared_by_name_snapshot'
        and data_type = 'text' and is_nullable = 'YES' and column_default is null) <> 3 then
    raise exception 'b1_m2_postcondition_failed: snapshot columns' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app'
          and ((p.proname = 'stamp_document_creator' and p.prosecdef)
            or (p.proname = 'guard_document_attribution' and not p.prosecdef))
          and coalesce(array_to_string(p.proconfig, ';'), 'none') = 'search_path=""'
          and left(md5(coalesce(array_to_string(p.proacl, ','), 'default')), 8) = '341a58ca'
          and pg_get_userbyid(p.proowner) = 'postgres') <> 2 then
    raise exception 'b1_m2_postcondition_failed: new functions (security, config, owner or ACL)' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_trigger t
        where not t.tgisinternal and t.tgenabled = 'O'
          and t.tgrelid in ('public.sales_quotations'::regclass, 'public.invoices'::regclass, 'public.receipts'::regclass)
          and ((t.tgname = 'trg_stamp_document_creator' and t.tgfoid = 'app.stamp_document_creator()'::regprocedure
                and pg_get_triggerdef(t.oid) like '%BEFORE INSERT ON % FOR EACH ROW EXECUTE FUNCTION app.stamp_document_creator()')
            or (t.tgname = 'trg_guard_document_attribution' and t.tgfoid = 'app.guard_document_attribution()'::regprocedure
                and pg_get_triggerdef(t.oid) like '%BEFORE UPDATE ON % FOR EACH ROW EXECUTE FUNCTION app.guard_document_attribution()'))) <> 6 then
    raise exception 'b1_m2_postcondition_failed: triggers' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('app.enforce_invoice_financial_immutability()'::regprocedure)) <> 'ea3ecd03a2e7c23719cfa04f2224daa7'
     or md5(pg_get_functiondef('app.guard_quotation_lifecycle()'::regprocedure)) <> 'c01b4557414f7e80c974b862e31805bd' then
    raise exception 'b1_m2_postcondition_failed: an existing guard changed' using errcode = 'P0001';
  end if;
  -- D-B-15: no backfill.
  if exists (select 1 from public.sales_quotations where prepared_by_name_snapshot is not null)
     or exists (select 1 from public.invoices where prepared_by_name_snapshot is not null)
     or exists (select 1 from public.receipts where prepared_by_name_snapshot is not null) then
    raise exception 'b1_m2_postcondition_failed: unexpected snapshot values' using errcode = 'P0001';
  end if;
end;
$b1m2_post$;
