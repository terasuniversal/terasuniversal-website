-- SF-UX02 Q1 M-Q1d (Owner D-Q1-3 (a) in GO-Q1-LOCAL; readiness v1.1 6e589aab §11 QC-1). One logical change: the Sales
-- Reports leads-created count (funnel.lead_count) and the qualification estimate (funnel.qualified_count) leave out
-- leads created through Finance quotation intake, so they measure marketing and Sales leads only. Nothing else in
-- get_sales_report_metrics changes: the lead CTE l, the qual CTE and every archive-exclusion, opportunity, quotation,
-- won, value, source, monthly and owner output are byte-for-byte the same (T-28 asserts every other key).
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
  c_old_1 constant text := E'      ''lead_count'', (select count(*) from l),\n';
  c_old_2 constant text := E'      ''qualified_count'', (select count(*) from qual),\n';
  v_new_1 text := E'      ''lead_count'', (select count(*) from l where ' || format(c_fi, 'l.id') || E'),\n';
  v_new_2 text := E'      ''qualified_count'', (select count(*) from qual where ' || format(c_fi, 'qual.id') || E'),\n';
  v_oid oid := to_regprocedure(c_sig);
  v_raw text; v_src text; v_new text; v_acl text; v_cfg text;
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
  v_new := replace(replace(v_src, c_old_1, v_new_1), c_old_2, v_new_2);

  if md5(v_src) <> c_pre_md5 then
    -- Already applied: the stored body is exactly the post-state built from the pinned pre-state.
    if (length(v_src) - length(replace(v_src, v_new_1, ''))) / length(v_new_1) = 1
       and (length(v_src) - length(replace(v_src, v_new_2, ''))) / length(v_new_2) = 1
       and md5(replace(replace(v_src, v_new_1, c_old_1), v_new_2, c_old_2)) = c_pre_md5 then
      raise notice 'q1d: already applied - nothing changed';
      return;
    end if;
    raise exception 'q1d_precondition_failed: % is not the reviewed Q0a pre-state - nothing changed', c_sig using errcode = 'P0001';
  end if;
  if (length(v_src) - length(replace(v_src, c_old_1, ''))) / length(c_old_1) <> 1
     or (length(v_src) - length(replace(v_src, c_old_2, ''))) / length(c_old_2) <> 1 then
    raise exception 'q1d_precondition_failed: each replaced line must occur exactly once - nothing changed' using errcode = 'P0001';
  end if;

  execute replace(pg_get_functiondef(v_oid), v_raw, v_new);

  if not (select p.prosrc = v_new and p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres'
                 and coalesce(p.proacl::text, '') = v_acl and coalesce(array_to_string(p.proconfig, ';'), '') = v_cfg
          from pg_proc p where p.oid = v_oid) then
    raise exception 'q1d_postcondition_failed: % changed beyond the two lines, or owner/definer/search_path/ACL changed', c_sig using errcode = 'P0001';
  end if;
end;
$q1d$;
