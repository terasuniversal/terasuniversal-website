-- Rollback of SF-UX02 Q1 M-Q1d (20261212120000_sfux02_q1d_report_intake_channel.sql). Restores the two report lines,
-- so get_sales_report_metrics is again exactly the pinned Q0a body (md5 afc40c08, line endings normalised). Owner,
-- SECURITY DEFINER, search_path and ACL are unchanged. Re-running after a completed rollback is a no-op.

set local lock_timeout = '5s';

do $q1d_rbk$
declare
  c_sig constant text := 'public.get_sales_report_metrics(timestamptz,timestamptz)';
  c_pre_md5 constant text := 'afc40c08ab03fbe85c1fa80a4a84f976';
  c_fi constant text := 'not exists (select 1 from public.sales_lead_metadata m join public.sales_internal_lead_sources s on s.id = m.source_id '
                        || 'where m.id = %s and m.lead_source = ''internal'' and s.intake_channel = ''finance_intake'')';
  c_old_1 constant text := E'      ''lead_count'', (select count(*) from l),\n';
  c_old_2 constant text := E'      ''qualified_count'', (select count(*) from qual),\n';
  v_new_1 text := E'      ''lead_count'', (select count(*) from l where ' || format(c_fi, 'l.id') || E'),\n';
  v_new_2 text := E'      ''qualified_count'', (select count(*) from qual where ' || format(c_fi, 'qual.id') || E'),\n';
  v_oid oid := to_regprocedure(c_sig);
  v_raw text; v_src text; v_old text; v_acl text;
begin
  if v_oid is null then
    raise exception 'q1d_rollback_refused: % does not exist', c_sig using errcode = 'P0001';
  end if;
  select p.prosrc, coalesce(p.proacl::text, '') into v_raw, v_acl from pg_proc p where p.oid = v_oid;
  v_src := replace(v_raw, chr(13), '');
  if md5(v_src) = c_pre_md5 then
    raise notice 'q1d rollback: already at the Q0a pre-state - nothing changed';
    return;
  end if;
  v_old := replace(replace(v_src, v_new_1, c_old_1), v_new_2, c_old_2);
  if md5(v_old) <> c_pre_md5
     or (length(v_src) - length(replace(v_src, v_new_1, ''))) / length(v_new_1) <> 1
     or (length(v_src) - length(replace(v_src, v_new_2, ''))) / length(v_new_2) <> 1 then
    raise exception 'q1d_rollback_refused: % is not the M-Q1d post-state', c_sig using errcode = 'P0001';
  end if;
  execute replace(pg_get_functiondef(v_oid), v_raw, v_old);
  if (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = v_oid) <> c_pre_md5
     or (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = v_oid) <> v_acl then
    raise exception 'q1d_rollback_postcondition_failed' using errcode = 'P0001';
  end if;
end;
$q1d_rbk$;