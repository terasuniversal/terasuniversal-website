-- supabase/migrations/20261203150000_sfft03b_b1a_audit_logs_select_initplan.sql
-- SF-FT03-B B1-a (PF-02): evaluate app.is_admin() once per statement (InitPlan) instead of per row in the
-- audit_logs SELECT policy. Semantics unchanged: the module clause is byte-identical and every function in the
-- chain depends only on auth.uid(). Three-way guard: original qual -> ALTER; already optimized -> no-op;
-- anything else -> reject. Rollback is NOT a migration (kept outside supabase/migrations/, Owner GO only).
do $$
declare
  v_qual text;
  c_pre  constant text := 'c966699ee313d9d3c84e42cf9530f7f7';
  c_wrap constant text := '( SELECT app.is_admin() AS is_admin)';
  c_mod  constant text := '( SELECT app.has_any_module_access(ARRAY[''audit''::text, ''automation''::text, ''backups''::text], ''view''::text) AS has_any_module_access)';
begin
  select qual into v_qual
    from pg_policies
   where schemaname = 'public' and tablename = 'audit_logs' and policyname = 'audit_staff_read';

  if v_qual is null then
    raise exception 'B1-a refused: audit_staff_read missing';
  elsif md5(v_qual) = c_pre then
    alter policy audit_staff_read on public.audit_logs
      using ((select app.is_admin())
         and (select app.has_any_module_access(array['audit'::text,'automation'::text,'backups'::text], 'view'::text)));
  elsif position(c_wrap in v_qual) > 0
        and position(c_mod in v_qual) > 0
        and replace(v_qual, c_wrap, '') not like '%app.is_admin()%' then
    raise notice 'B1-a already applied: no-op';
  else
    raise exception 'B1-a refused: unexpected audit_staff_read qual md5 %', md5(v_qual);
  end if;
end $$;
