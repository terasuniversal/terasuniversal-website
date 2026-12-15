-- Rollback for M-D1b (20261215130000_sfux02_d1b_sponsorship_commitments). Reverse order: M-D1c must be rolled back first.
-- Fail-closed (CLAUDE.md section 11 rule 5): refuses while any commitment or link row exists, or any sales_activity row
-- uses the two D1 types. With data present: export + Owner sign-off first, never a forced drop.
-- Postcondition: sales_activity_type_check md5 is the Production pin 8a2998fc, all D1b objects absent.
set local lock_timeout = '5s';
do $d1b_rb$
declare v_def text; v_old text;
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoices'
             and column_name = 'sponsorship_snapshot') then
    raise exception 'd1b_rollback_refused: M-D1c still applied (roll back M-D1c first)' using errcode = 'P0001';
  end if;
  if to_regclass('public.invoice_operational_exemptions') is not null then
    raise exception 'd1b_rollback_refused: M-D1d still applied (roll back M-D1d first)' using errcode = 'P0001';
  end if;
  -- Nested IF, not AND: PL/pgSQL plans the EXISTS when the statement first runs, so the table check must come first
  -- (a re-run after a completed rollback, when the table is gone, is a no-op).
  if to_regclass('public.sponsorship_commitments') is not null then
    if exists (select 1 from public.sponsorship_commitments) then
      raise exception 'd1b_rollback_refused: sponsorship_commitments has rows' using errcode = 'P0001';
    end if;
  end if;
  if to_regclass('public.sponsorship_commitment_quotations') is not null then
    if exists (select 1 from public.sponsorship_commitment_quotations) then
      raise exception 'd1b_rollback_refused: sponsorship_commitment_quotations has rows' using errcode = 'P0001';
    end if;
  end if;
  if exists (select 1 from public.sales_activity a where a.type in ('sponsorship_linked', 'sponsorship_unlinked')) then
    raise exception 'd1b_rollback_refused: sales_activity uses the D1 types' using errcode = 'P0001';
  end if;

  drop function if exists public.create_sponsorship_commitment(jsonb);
  drop function if exists public.update_sponsorship_commitment(uuid, jsonb);
  drop function if exists public.link_commitment_to_quotation(uuid, uuid, numeric);
  drop function if exists public.unlink_commitment_from_quotation(uuid, uuid, text);
  drop function if exists public.close_sponsorship_commitment(uuid, text);
  drop function if exists public.cancel_sponsorship_commitment(uuid, text);
  drop function if exists public.list_sponsorship_commitments(jsonb);
  drop function if exists public.get_sponsorship_commitment_usage(uuid[], boolean);
  drop table if exists public.sponsorship_commitment_quotations;
  drop table if exists public.sponsorship_commitments;

  select pg_get_constraintdef(k.oid) into v_def from pg_constraint k
   where k.conrelid = 'public.sales_activity'::regclass and k.conname = 'sales_activity_type_check';
  if md5(v_def) = '74f21215883482b968cd5715944f0b8e' then
    v_old := replace(v_def, ', ''sponsorship_linked''::text, ''sponsorship_unlinked''::text])', '])');
    execute 'alter table public.sales_activity drop constraint sales_activity_type_check';
    execute 'alter table public.sales_activity add constraint sales_activity_type_check ' || v_old;
  end if;

  if (select md5(pg_get_constraintdef(k.oid)) from pg_constraint k
      where k.conrelid = 'public.sales_activity'::regclass and k.conname = 'sales_activity_type_check') <> '8a2998fce1a1692375a237ce8bfef052' then
    raise exception 'd1b_rollback_failed: sales_activity_type_check not restored to the Production pin' using errcode = 'P0001';
  end if;
  if to_regclass('public.sponsorship_commitments') is not null or to_regclass('public.sponsorship_commitment_quotations') is not null
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                and p.proname in ('create_sponsorship_commitment', 'update_sponsorship_commitment', 'link_commitment_to_quotation',
                                  'unlink_commitment_from_quotation', 'close_sponsorship_commitment', 'cancel_sponsorship_commitment',
                                  'list_sponsorship_commitments', 'get_sponsorship_commitment_usage')) then
    raise exception 'd1b_rollback_failed: D1b objects remain' using errcode = 'P0001';
  end if;
end
$d1b_rb$;