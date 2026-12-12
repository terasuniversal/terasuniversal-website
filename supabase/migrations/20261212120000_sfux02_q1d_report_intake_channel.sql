-- SF-UX02 Q1 M-Q1d v2 (Owner D-Q1-3 (a) in GO-Q1-LOCAL, widened by D-Q1-4 (b) in GO-Q1-PR after Website N643-2). One
-- logical change: every lead count in Sales Reports leaves out leads created through Finance quotation intake, so the
-- report measures marketing and Sales leads only and its lead counts follow one rule. Five lines change:
--   funnel.lead_count and funnel.qualified_count (v1), monthly_trend[].leads, lead_sources[].total (only the 'internal'
--   entry can differ, because intake leads are internal leads) and owner_rows[].leads (v2).
-- Nothing else in get_sales_report_metrics changes: the lead CTE l, the qual CTE, every archive-exclusion CTE and every
-- qualified, opportunity, quotation, won, lost, value, follow-up and task output are byte-for-byte the same (T-28 asserts
-- every other key).
-- M-05 pattern: the pre-state body (Q0a, line endings normalised) is pinned, each replaced line must occur exactly once,
-- owner/SECURITY DEFINER/search_path/ACL are preserved, the stored body is verified. Re-running is a no-op.
-- Rollback: docs/security/crm-rbac/20261212120000_sfux02_q1d_report_intake_channel.rollback.sql

set local lock_timeout = '5s';

do $q1d$
declare
  c_sig constant text := 'public.get_sales_report_metrics(timestamptz,timestamptz)';
  c_pre_md5 constant text := 'afc40c08ab03fbe85c1fa80a4a84f976';
  c_fi constant text := 'not exists (select 1 from public.sales_lead_metadata m join public.sales_internal_lead_sources s on s.id = m.source_id '
                        || 'where m.id = %s and m.lead_source = ''internal'' and s.intake_channel = ''finance_intake'')';
  c_old constant text[] := array[
    E'      ''lead_count'', (select count(*) from l),\n',
    E'      ''qualified_count'', (select count(*) from qual),\n',
    E'               ''total'', (select count(*) from l where l.lead_source = src.source),\n',
    E'               ''leads'', (select count(*) from l where to_char((l.created_at at time zone ''UTC'') + interval ''8 hours'', ''YYYY-MM'') = months.month),\n',
    E'           (select count(*) from awl where awl.assigned_to = s.id) as leads,\n'];
  v_new text[] := array[
    E'      ''lead_count'', (select count(*) from l where ' || format(c_fi, 'l.id') || E'),\n',
    E'      ''qualified_count'', (select count(*) from qual where ' || format(c_fi, 'qual.id') || E'),\n',
    E'               ''total'', (select count(*) from l where l.lead_source = src.source and ' || format(c_fi, 'l.id') || E'),\n',
    E'               ''leads'', (select count(*) from l where to_char((l.created_at at time zone ''UTC'') + interval ''8 hours'', ''YYYY-MM'') = months.month and ' || format(c_fi, 'l.id') || E'),\n',
    E'           (select count(*) from awl where awl.assigned_to = s.id and ' || format(c_fi, 'awl.id') || E') as leads,\n'];
  v_oid oid := to_regprocedure(c_sig);
  v_raw text; v_src text; v_body text; v_back text; v_ok boolean; v_acl text; v_cfg text;
begin
  if v_oid is null then
    raise exception 'q1d_precondition_failed: % does not exist - nothing changed', c_sig using errcode = 'P0001';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public'
                 and table_name = 'sales_internal_lead_sources' and column_name = 'intake_channel') then
    raise exception 'q1d_precondition_failed: M-Q1a intake_channel missing - nothing changed' using errcode = 'P0001';
  end if;
  select p.prosrc, coalesce(p.proacl::text, ''), coalesce(array_to_string(p.proconfig, ';'), '')
    into v_raw, v_acl, v_cfg from pg_proc p where p.oid = v_oid;
  v_src := replace(v_raw, chr(13), '');

  if md5(v_src) <> c_pre_md5 then
    -- Already applied: the stored body is exactly the post-state built from the pinned pre-state.
    v_back := v_src; v_ok := true;
    for i in 1 .. array_length(c_old, 1) loop
      if (length(v_src) - length(replace(v_src, v_new[i], ''))) / length(v_new[i]) <> 1 then
        v_ok := false;
      end if;
      v_back := replace(v_back, v_new[i], c_old[i]);
    end loop;
    if v_ok and md5(v_back) = c_pre_md5 then
      raise notice 'q1d: already applied - nothing changed';
      return;
    end if;
    raise exception 'q1d_precondition_failed: % is not the reviewed Q0a pre-state - nothing changed', c_sig using errcode = 'P0001';
  end if;

  v_body := v_src;
  for i in 1 .. array_length(c_old, 1) loop
    if (length(v_src) - length(replace(v_src, c_old[i], ''))) / length(c_old[i]) <> 1 then
      raise exception 'q1d_precondition_failed: each replaced line must occur exactly once - nothing changed' using errcode = 'P0001';
    end if;
    v_body := replace(v_body, c_old[i], v_new[i]);
  end loop;

  execute replace(pg_get_functiondef(v_oid), v_raw, v_body);

  if not (select p.prosrc = v_body and p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres'
                 and coalesce(p.proacl::text, '') = v_acl and coalesce(array_to_string(p.proconfig, ';'), '') = v_cfg
          from pg_proc p where p.oid = v_oid) then
    raise exception 'q1d_postcondition_failed: % changed beyond the five lines, or owner/definer/search_path/ACL changed', c_sig using errcode = 'P0001';
  end if;
end;
$q1d$;
